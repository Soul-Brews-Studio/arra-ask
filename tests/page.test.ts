// The committed page bundle is what page/ builds to, and it leaves the Studio's modules to the Studio.
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildJs, EXTERNAL, PREFIX } from '../scripts/build-page.ts';
import { root } from './helpers.ts';

const committed = await Bun.file(join(root, 'ask.page.mjs')).text();

describe('ask.page.mjs', () => {
  test('is what `bun scripts/build-page.ts` builds from page/ (run it after a change to page/)', async () => {
    expect(committed).toBe(await buildJs());
  });

  test('imports react, the router and the shared UI from the Studio and bundles none of them', () => {
    const imported = [...committed.matchAll(/from"([^"]+)"/g)].map((m) => m[1]);
    expect([...new Set(imported)].sort()).toEqual([...EXTERNAL].filter((name) => name !== 'react-dom/client').sort());
    expect(committed).not.toContain('react.production'); // no second React
  });

  test('default export is { name: "ask", Page }, the shape the Studio mounts', async () => {
    expect(committed).toMatch(/name:"ask",Page:/);
  });
});

describe('ask.page.css', () => {
  test('holds the utilities the page uses and no reset (it adds rules to the Studio, it does not restyle it)', async () => {
    const css = await Bun.file(join(root, 'ask.page.css')).text();
    expect(css).toContain('.ask\\:line-clamp-4');
    expect(css).toContain('.ask\\:bg-bg-card');
    expect(css).not.toContain('@layer base');
    expect(css).not.toMatch(/^\s*(html|body|button|a|h1|h2|p)\s*[,{]/m);
  });

  // Regression: an unprefixed `.flex` here, linked after the Studio's CSS, beat the Studio's `lg:hidden` on its header's phone
  // cluster, so /ask drew a second "live" pill and a "Menu" button over the header (and `.hidden`, `.grid`, ... did the same elsewhere).
  test('defines no class that is not prefixed, so it cannot override the Studio\'s own utilities', async () => {
    const css = await Bun.file(join(root, 'ask.page.css')).text();
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const classes = [...rules.matchAll(/\.((?:\\.|[\w-])+)(?=[\s,{:.>+~[)]|$)/gm)].map((m) => m[1]!).filter((name) => /^[a-z]/i.test(name));
    expect(classes.length).toBeGreaterThan(20);
    expect(classes.filter((name) => !name.startsWith(`${PREFIX}\\:`))).toEqual([]);
    expect(css).not.toMatch(/\.(flex|hidden|grid|block|inline-flex|lg\\:hidden)\s*\{/);
  });

  test('every utility in page/ carries the prefix (an unprefixed one would be silently unstyled)', () => {
    const bare: string[] = [];
    for (const file of readdirSync(join(root, 'page')).filter((f) => f.endsWith('.tsx'))) {
      const src = readFileSync(join(root, 'page', file), 'utf8');
      for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const text = (m[1] ?? m[2] ?? '').replace(/\$\{[^}]*\}/g, ' ');
        for (const token of text.split(/\s+/).filter(Boolean)) if (!token.startsWith(`${PREFIX}:`)) bare.push(`${file}: ${token}`);
      }
    }
    expect(bare).toEqual([]);
  });
});
