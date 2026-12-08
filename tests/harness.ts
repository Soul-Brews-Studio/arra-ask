// A real arra app around ask, for the golden record and its replay: createApp (the whole middleware chain), the fetch
// wrappers the server puts around it (api/v1 rewrite, tenant) and the MCP server's tool call, over a database seeded by
// tests/seed.ts. `plugin: false` is core with its own ask (what scripts/record-golden.ts records, from a core that still
// has it); `plugin: true` is core with the ask extension off and this folder loaded through the real loader.
// The LLM is a stub server on 127.0.0.1: no test reaches a real model.
import { join } from 'node:path';
import { arra, stage, tmpDir } from './helpers.ts';
import { seed } from './seed.ts';
import type { RouteStep, ToolStep } from './scenario.ts';

export type Seen = { status: number; headers: Record<string, string>; body: string };
const KEPT_HEADERS = ['location', 'content-type', 'x-oracle-tenant', 'cache-control', 'x-content-type-options', 'x-frame-options', 'referrer-policy'];
const ALL_ON = { search: true, knowledge: true, session: true, forum: true, oracle: true, trace: true, standalone: true };
/** `generatedAt` is the wall clock and `correlationId` the request id of an error: masked on both sides. */
export const mask = (text: string): string => text
  .replace(/"generatedAt":(\s*)"[^"]*"/g, '"generatedAt":$1"<masked>"')
  .replace(/"correlationId":\s*"[^"]*"/g, '"correlationId":"<masked>"');

type Prompt = { instruction: string; question: string; sources: { id: string }[] };
/** The model the ask routes call: one answer per marker in the question, so a test picks the case by its text. */
export function stubLlm() {
  const calls: Prompt[] = [];
  const server = Bun.serve({
    port: 0, hostname: '127.0.0.1',
    async fetch(request) {
      const prompt = await request.json() as Prompt;
      calls.push(prompt);
      if (prompt.question.includes('llm-fail')) return new Response('model down', { status: 500 });
      if (prompt.question.includes('llm-garbage')) return new Response('I cannot say.');
      const ids = prompt.sources.map((s) => s.id).join(',');
      const answer = { answer: `Per the notes [1] and [2], not [99]. sources=${ids} instruction=${prompt.instruction.length}`, citations: [1, 2, 99], noEvidence: false };
      if (prompt.question.includes('llm-fenced')) return new Response(`\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``);
      if (prompt.question.includes('llm-noevidence')) return Response.json({ answer: 'nothing here', citations: [], noEvidence: true });
      return Response.json(answer);
    },
  });
  return { url: `http://127.0.0.1:${server.port}/ask`, calls, stop: () => server.stop(true) };
}

export async function boot({ plugin }: { plugin: boolean }) {
  const data = tmpDir('arra-ask-golden-');
  const llm = stubLlm();
  Object.assign(process.env, { ORACLE_DATA_DIR: data, ORACLE_DB_PATH: join(data, 'oracle.db'), ORACLE_EMBEDDER: 'none', ORACLE_ASK_LLM: '1', ORACLE_ASK_LLM_URL: llm.url });
  for (const name of ['ARRA_API_TOKEN', 'ARRA_API_KEY', 'ORACLE_TENANT_ID', 'ORACLE_TENANT', 'ORACLE_TENANT_TOKENS', 'ORACLE_TENANT_API_KEYS', 'ORACLE_HTTP_URL']) delete process.env[name];
  // a core that still has its own ask: switch it off so the plugin answers; one that no longer has it ignores the name
  if (plugin) process.env.ORACLE_DISABLE_EXTENSION = 'ask'; else delete process.env.ORACLE_DISABLE_EXTENSION;
  process.chdir(data);
  const dbModule = await arra('db/index.ts');
  dbModule.resetDefaultDatabaseForTests(process.env.ORACLE_DB_PATH);
  seed(dbModule.sqlite, 'default');
  seed(dbModule.sqlite, 'ask-golden');
  const { createApp } = await arra('server.ts');
  const { createUnifiedRuntimeRef } = await arra('plugins/runtime-routes.ts');
  const { wrapFetchChain } = await arra('middleware/chain.ts');
  const { loadUnifiedPlugins } = await arra('plugins/unified-loader.ts');
  const { OracleMCPServer } = await arra('mcp/server.ts');
  const { runWithTenant } = await arra('middleware/tenant.ts');
  const { headerTenant, stripMcpTenantArgs, tenantIdFromMcpArgs } = await arra('mcp/tenant.ts');
  const warnings: string[] = [];
  const runtime = await loadUnifiedPlugins({ dirs: plugin ? [stage().base] : [], warn: (m: string) => warnings.push(m), db: { sqlite: dbModule.sqlite, migrate: true } });
  await runtime.init();
  const app = createApp({ unifiedPlugins: runtime, runtimeRef: createUnifiedRuntimeRef(runtime), dataDir: data, vectorUrl: '' });
  const serve = wrapFetchChain((request: Request) => app.fetch(request));
  let server: any;

  async function withEnv<T>(env: Record<string, string> | undefined, fn: () => Promise<T>): Promise<T> {
    const saved = Object.fromEntries(Object.keys(env ?? {}).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env ?? {});
    try { return await fn(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  }

  async function route(step: RouteStep): Promise<Seen> {
    const raw = step.raw ?? (step.body === undefined ? undefined : JSON.stringify(step.body));
    const res = await withEnv(step.env, () => serve(new Request(`http://local${step.path}`, { method: step.method, redirect: 'manual',
      headers: { ...(raw === undefined ? {} : { 'content-type': 'application/json' }), ...(step.headers ?? {}) }, body: raw })));
    const headers: Record<string, string> = {};
    for (const name of KEPT_HEADERS) { const value = res.headers.get(name); if (value !== null) headers[name] = value; }
    return { status: res.status, headers, body: mask(await res.text()) };
  }

  /** The tool call as src/mcp/server.ts makes it: core's own tool the way that server calls it, the plugin's through the server. */
  async function tool(step: ToolStep): Promise<unknown> {
    return withEnv(step.env, async () => {
      let out: any;
      if (plugin) {
        server ??= new OracleMCPServer({ toolGroups: ALL_ON, unifiedRuntime: runtime, installSignalHandlers: false });
        const call = server.server._requestHandlers.get('tools/call');
        out = await call({ method: 'tools/call', params: { name: step.tool, arguments: step.args ?? undefined } }, { requestInfo: { headers: step.headers ?? {} } });
      } else {
        const given = step.args && typeof step.args === 'object' ? step.args as Record<string, unknown> : {};
        const { mcpTools } = await arra('tools/mcp-manifest.ts');
        const handler = mcpTools.find((t: any) => t.name === step.tool).handler;
        try {
          const tenantId = tenantIdFromMcpArgs(given, headerTenant(step.headers));
          out = await runWithTenant(tenantId, () => handler(stripMcpTenantArgs(given), {}));
        } catch (error) {
          out = { content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
        }
      }
      return { ...out, content: out.content.map((part: { text: string }) => ({ ...part, text: mask(part.text) })) };
    });
  }

  return { route, tool, runtime, warnings, llm, stop: async () => { await server?.cleanup?.(); await runtime.stop(); dbModule.closeDb(); llm.stop(); } };
}

export async function run<T, S>(steps: S[], each: (step: S) => Promise<T>): Promise<{ step: S; seen: T }[]> {
  const done: { step: S; seen: T }[] = [];
  for (const step of steps) done.push({ step, seen: await each(step) });
  return done;
}
