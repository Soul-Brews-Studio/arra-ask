// The loader contract: this plugin goes through arra's REAL loader (src/plugins/unified-loader.ts) and the catalog reader
// (src/catalog/installed.ts, what `installPlugin` runs on a fresh clone). Run with ARRA_DIR=<arra checkout>.
import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arra, manifest, stage } from './helpers.ts';

async function load(edit?: (dir: string) => void) {
  const { loadUnifiedPlugins } = await arra('plugins/unified-loader.ts');
  const warnings: string[] = [];
  const { base, dir } = stage(edit);
  const runtime = await loadUnifiedPlugins({ dirs: [base], warn: (m: string) => warnings.push(m), timeoutMs: 2000 });
  return { runtime, warnings, dir };
}
const change = (edit: (m: any) => void) => (dir: string) => {
  const file = join(dir, 'plugin.json');
  const m = JSON.parse(readFileSync(file, 'utf8'));
  edit(m);
  writeFileSync(file, JSON.stringify(m));
};

describe('the loader accepts the plugin', () => {
  test('one plugin, no warnings, status ok, and every surface of plugin.json is registered', async () => {
    const { runtime, warnings } = await load();
    expect(warnings).toEqual([]);
    expect(runtime.pluginCount).toBe(1);
    expect(runtime.pluginStatuses()).toEqual([{ name: 'ask', status: 'ok' }]);
    expect(runtime.mcpTools.map((t: any) => t.name)).toEqual(['oracle_ask']);
    expect(runtime.routes.length).toBe(1);
    expect(runtime.menu.map((m: any) => m.path)).toEqual(['/ask']);
  });

  test('the catalog reader (the check installPlugin runs) keeps the page, the menu, the settings and what it provides', async () => {
    const { readInstalled } = await arra('catalog/installed.ts');
    const { dir } = stage();
    const found = readInstalled(dir);
    expect(found).not.toBeNull();
    expect(found.def.name).toBe('ask');
    expect(found.def.pages).toEqual(manifest.pages);
    expect(found.def.menu).toEqual(manifest.menu);
    expect(Object.keys(found.def.config)).toEqual(['llm', 'llmUrl']);
    expect([...found.def.provides].sort()).toEqual(['api', 'mcp', 'menu', 'page']);
  });

  test('both surfaces carry the 60 s timeout an LLM call needs (core\'s default is 5 s)', async () => {
    const { runtime } = await load();
    expect(runtime.mcpTools[0].timeoutMs).toBe(60000);
    expect(JSON.parse(readFileSync(join(stage().dir, 'plugin.json'), 'utf8')).apiRoutes[0].timeoutMs).toBe(60000);
  });
});

describe('what the loader refuses (so a break would show here)', () => {
  test('a handler name that index.ts does not export is { ok:false, handler not found }, not a silent default', async () => {
    const { runtime } = await load(change((m) => { m.mcpTools[0].handler = 'askTypo'; }));
    expect(await runtime.callMcpTool('oracle_ask', { question: 'x' })).toMatchObject({ ok: false, error: expect.stringContaining('handler not found') });
  });

  test('a host need the SDK does not have degrades the plugin with the name in the message', async () => {
    const { runtime } = await load(change((m) => { m.host.needs.push('documents.teleport'); }));
    expect(runtime.pluginStatuses()[0]).toMatchObject({ name: 'ask', status: 'degraded', error: expect.stringContaining('documents.teleport') });
  });

  test('an sdk range this server does not satisfy degrades it too', async () => {
    const { runtime } = await load(change((m) => { m.sdk = '^9.0.0'; }));
    expect(runtime.pluginStatuses()[0]).toMatchObject({ status: 'degraded', error: expect.stringContaining('^9.0.0') });
  });

  test('a setting of the wrong type skips the plugin with a warning', async () => {
    const { runtime, warnings } = await load(change((m) => { m.config = { llm: 'yes' }; }));
    expect(runtime.pluginCount).toBe(0);
    expect(warnings.join('\n')).toContain('llm');
  });
});
