// The committed page bundle is what page/ builds to, and it leaves the Studio's modules to the Studio.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildJs, EXTERNAL } from '../scripts/build-page.ts';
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
    expect(css).toContain('.line-clamp-4');
    expect(css).toContain('.bg-bg-card');
    expect(css).not.toContain('@layer base');
    expect(css).not.toMatch(/^\s*(html|body|button|a|h1|h2|p)\s*[,{]/m);
  });
});
