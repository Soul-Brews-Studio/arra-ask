// The rules every plugin repo keeps: files within 250 lines, no HTML injection, no import of arra's own source, and a
// manifest that names only files that exist and handlers that index.ts exports.
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { manifest, root } from './helpers.ts';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.name === 'node_modules' || e.name.startsWith('.') && e.name !== '.github' ? [] : e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]);
const all = files(root).filter((f) => !f.includes('/tests/golden/') && !/\/(dist|web\/dist)\//.test(f));
const text = (f: string) => readFileSync(f, 'utf8');
const source = all.filter((f) => /\.(ts|tsx|mjs)$/.test(f));

describe('files stay within 250 lines', () => {
  test.each(all.filter((f) => /\.(mjs|ts|tsx|md|json|ya?ml)$|justfile$/.test(f)).map((f) => [f.slice(root.length + 1), f]))('%s', (_n, f) => {
    expect(text(f as string).split('\n').length).toBeLessThanOrEqual(250);
  });
});

describe('no HTML injection, no core imports', () => {
  test('no page code writes markup: no innerHTML, outerHTML, insertAdjacentHTML, document.write, DOMParser, eval', () => {
    const pages = source.filter((f) => /\/page\/|\.mjs$/.test(f));
    expect(pages.length).toBeGreaterThan(1);
    for (const f of pages) expect(text(f).replace(/\/\/.*$/gm, '')).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|\beval\(|new Function|dangerouslySetInnerHTML/);
  });

  test('no file imports arra\'s source (@/..., @tools/..., ../arra-oracle-v3): a plugin never links into core', () => {
    for (const f of source.filter((x) => !x.includes('/tests/') && !x.includes('/scripts/'))) {
      expect(text(f).replace(/\/\/.*$/gm, '')).not.toMatch(/from\s+['"](@\/|@tools\/|@tests\/|[./]*\/?arra-oracle-v3)/);
    }
  });
});

describe('plugin.json matches the files', () => {
  test('entry, the page bundle and its stylesheet exist', () => {
    for (const f of [manifest.entry, ...manifest.pages.flatMap((p: any) => [p.bundle, p.css])]) expect(existsSync(join(root, f))).toBe(true);
  });

  test('every handler the manifest names is a named function export of the entry, and the entry has no default export', async () => {
    const mod = await import(join(root, manifest.entry));
    const handlers = [...manifest.apiRoutes.map((r: any) => r.handler), ...manifest.mcpTools.map((t: any) => t.handler)];
    expect(handlers.sort()).toEqual(['ask', 'askTool']);
    for (const h of handlers) expect(typeof mod[h]).toBe('function');
    expect('default' in mod).toBe(false);
  });

  test('`provides` is left to be derived, and `host.needs` names only what the code uses', () => {
    expect('provides' in manifest).toBe(false);
    expect(manifest.host.needs).toEqual(['documents.retrieve', 'llm', 'tenant']);
    expect(manifest.host.write).toBeUndefined(); // ask writes nothing and owns no table
  });
});
