// A real arra server, with the plugin and without it, against the golden record:
//   ARRA_DIR=<arra checkout> bun scripts/e2e-diff.ts [with|without] [port]     (default: with, 47861)
// The server runs from ARRA_DIR with a temp HOME and data dir (never the live database), the plugin copied into the temp
// HOME's ~/.arra/plugins the way `just install` does, and a stub model on 127.0.0.1. `with`: every golden request that
// needs no environment change answers the recorded status and body. `without`: the old URL answers the moved hint (404),
// never a crash, and the tool is not listed. Exit 0 when nothing differs.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ARRA_DIR, root } from '../tests/helpers.ts';
import { mask, stubLlm } from '../tests/harness.ts';
import { ROUTE_STEPS } from '../tests/scenario.ts';

const mode = process.argv[2] === 'without' ? 'without' : 'with';
const port = Number(process.argv[3] ?? 47861);
const base = `http://127.0.0.1:${port}`;
const home = mkdtempSync(join(tmpdir(), 'arra-ask-e2e-'));
const data = join(home, 'data');
mkdirSync(data, { recursive: true });
if (mode === 'with') {
  const dest = join(home, '.arra', 'plugins', 'ask');
  mkdirSync(dest, { recursive: true });
  Bun.spawnSync(['rsync', '-a', '--exclude', '.git', '--exclude', 'tests', '--exclude', 'scripts', '--exclude', 'page', '--exclude', '.github', `${root}/`, `${dest}/`]);
}
const llm = stubLlm();
const env: Record<string, string> = {
  ...process.env as Record<string, string>, HOME: home, ORACLE_DATA_DIR: data, ORACLE_DB_PATH: join(data, 'oracle.db'), ORACLE_PORT: String(port),
  ORACLE_EMBEDDER: 'none', ORACLE_FILE_WATCHER: '0', ARRA_PLUGIN_HOT_RELOAD: '0', ORACLE_ASK_LLM: '1', ORACLE_ASK_LLM_URL: llm.url, ARRA_DIR,
};
for (const name of ['MAW_PLUGINS_DIR', 'ARRA_PLUGIN_DIRS', 'ARRA_API_TOKEN', 'ARRA_API_KEY', 'ORACLE_HTTP_URL', 'ORACLE_TENANT_ID']) delete env[name];
const seeded = Bun.spawnSync(['bun', join(root, 'scripts', 'seed-db.ts')], { env, cwd: data });
if (seeded.exitCode !== 0) { console.error(seeded.stderr.toString()); process.exit(2); }

const server = Bun.spawn(['bun', join(ARRA_DIR, 'src', 'server.ts')], { env, cwd: data, stdout: 'ignore', stderr: 'ignore' });
const stop = () => { server.kill(); llm.stop(); rmSync(home, { recursive: true, force: true }); };
process.on('exit', stop);
for (let i = 0; i < 120; i += 1) {
  if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
  if (i === 119) { console.error('server did not come up'); process.exit(2); }
  await Bun.sleep(250);
}

const golden = (await Bun.file(join(root, 'tests', 'golden', 'routes.json')).json()).entries as { step: { name: string }; seen: { status: number; body: string } }[];
let checked = 0;
const bad: string[] = [];
const ask = (step: (typeof ROUTE_STEPS)[number]) => fetch(`${base}${step.path}`, {
  method: step.method, redirect: 'manual', headers: { ...(step.raw !== undefined || step.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(step.headers ?? {}) },
  body: step.raw ?? (step.body === undefined ? undefined : JSON.stringify(step.body)),
});

if (mode === 'with') {
  for (const [i, step] of ROUTE_STEPS.entries()) {
    if (step.env) continue; // needs a different environment than the server was started with
    const res = await ask(step);
    const body = mask(await res.text());
    const want = golden[i].seen;
    checked += 1;
    // the three differences the host's chain leaves (README): the non-JSON body's text, and headers (not compared here)
    const wantBody = step.name === 'body is not JSON' ? 'Bad Request' : want.body;
    if (res.status !== want.status || body !== wantBody) bad.push(`${step.name}: ${res.status} ${body.slice(0, 120)}`);
  }
  const tools = await (await fetch(`${base}/api/v1/mcp/tools`)).json() as { tools: { name: string; source: string; group: string }[] };
  const tool = tools.tools.find((t) => t.name === 'oracle_ask');
  if (tool?.source !== 'plugin' || tool.group !== 'search') bad.push(`oracle_ask in /api/mcp/tools: ${JSON.stringify(tool)}`);
  const nav = await (await fetch(`${base}/api/menu/nav`)).json() as { sections?: { key: string; tabs: { label: string; path: string }[] }[] };
  const search = nav.sections?.find((s) => s.key === 'search');
  if (!search?.tabs.some((t) => t.path === '/ask' && t.label === 'Ask')) bad.push(`no Ask tab in the search section: ${JSON.stringify(search?.tabs.map((t) => t.path))}`);
  for (const file of ['ask.page.mjs', 'ask.page.css']) {
    const res = await fetch(`${base}/api/plugins/ask/ui/${file}`);
    const text = await res.text(); if (res.status !== 200 || text.length < 1000) bad.push(`ui file ${file}: ${res.status} ${text.slice(0, 160)}`);
  }
  const catalog = await (await fetch(`${base}/api/plugins/catalog`)).json() as { name: string; source: string; enabled: boolean }[] | { plugins: { name: string; source: string; enabled: boolean }[] };
  const entry = (Array.isArray(catalog) ? catalog : catalog.plugins).find((p) => p.name === 'ask');
  if (!entry?.enabled || !String(entry.source).includes('installed')) bad.push(`catalog entry: ${JSON.stringify(entry)}`);
  // the real stdio MCP server (src/index.ts) loads the plugin from the same folder and answers oracle_ask like core's tool did
  const recorded = JSON.parse(readFileSync(join(root, 'tests', 'golden', 'tools.json'), 'utf8')).entries as { step: { name: string; args: unknown }; seen: unknown }[];
  const mcp = Bun.spawn(['bun', join(ARRA_DIR, 'src', 'index.ts')], { env: { ...env, ORACLE_HTTP_URL: base }, cwd: data, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' });
  const lines = (async function* () {
    let buffer = '';
    for await (const chunk of mcp.stdout) {
      buffer += new TextDecoder().decode(chunk);
      let at: number;
      while ((at = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (line.trim()) yield JSON.parse(line); }
    }
  })();
  const next = lines[Symbol.asyncIterator]();
  let id = 0;
  const rpc = async (method: string, params: unknown) => {
    id += 1;
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    mcp.stdin.flush();
    for (let step = await next.next(); !step.done; step = await next.next()) if (step.value.id === id) return step.value.result ?? step.value.error;
  };
  await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const listed = await rpc('tools/list', {}) as { tools: { name: string }[] };
  if (!listed.tools?.some((t) => t.name === 'oracle_ask')) bad.push('oracle_ask is not in the stdio server\'s tools/list');
  for (const name of ['basic', 'no evidence', 'empty question is an error', 'llm through the stub']) {
    const entry = recorded.find((e) => e.step.name === name)!;
    const result = await rpc('tools/call', { name: 'oracle_ask', arguments: entry.step.args }) as { content: { text: string }[]; isError?: boolean };
    checked += 1;
    const got = { ...result, content: result.content.map((part) => ({ ...part, text: mask(part.text) })) };
    if (JSON.stringify(got) !== JSON.stringify(entry.seen)) bad.push(`oracle_ask over stdio MCP, ${name}: ${JSON.stringify(got).slice(0, 160)}`);
  }
  mcp.kill();
} else {
  for (const step of ROUTE_STEPS.filter((s) => s.method === 'POST' && s.path === '/api/v1/ask').slice(0, 3)) {
    const res = await ask(step);
    const json = await res.json().catch(() => null) as { error?: string; plugin?: string; repo?: string } | null;
    checked += 1;
    if (res.status !== 404 || json?.error !== 'moved to plugin' || json.plugin !== 'ask' || json.repo !== 'Soul-Brews-Studio/arra-ask') bad.push(`${step.name}: ${res.status} ${JSON.stringify(json)}`);
  }
  const listed = await (await fetch(`${base}/api/v1/mcp/tools`)).json() as { tools?: { name: string }[] };
  if (!listed.tools) bad.push(`/api/mcp/tools answered ${JSON.stringify(listed).slice(0, 160)}`);
  else if (listed.tools.some((t) => t.name === 'oracle_ask')) bad.push('oracle_ask is listed without the plugin');
  const nav = await (await fetch(`${base}/api/menu/nav`)).json() as { sections?: { key: string; tabs: { path: string }[] }[] };
  if (nav.sections?.some((s) => s.tabs.some((t) => t.path === '/ask'))) bad.push('an Ask tab is drawn without the plugin');
}
console.log(`${mode}: ${checked} requests checked, ${bad.length} differ`);
for (const line of bad) console.log(`  DIFF ${line}`);
server.kill();
await server.exited; // the port is free for the next run before this one ends
process.exit(bad.length ? 1 : 0);
