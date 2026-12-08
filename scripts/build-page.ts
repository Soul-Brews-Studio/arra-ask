// Builds the Ask page into ask.page.mjs and ask.page.css (both committed: an install clones the repo and runs no build).
//   ARRA_DIR=<arra checkout with node_modules> bun scripts/build-page.ts
// The script leaves react, react-router-dom and @arra/ui to the Studio (its import map lends them, docs/design/plugin-sdk.md),
// so the page runs on the Studio's one React. The CSS is Tailwind's utilities for the classes under page/ only, with the
// Studio's @theme tokens (frontend/src/index.css at 43983c53) and no preflight, so it adds rules and resets nothing.
// Every utility carries the `ask:` prefix (`ask:flex`, `ask:sm:flex-row`) and so do the theme variables (`--ask-spacing`). The Studio
// has its own `.flex`, `.lg\:hidden` ...; an unprefixed `.flex` in this sheet, linked after the Studio's, overrode the Studio's
// `lg:hidden` on the header's phone cluster and drew a second "live" pill and a "Menu" button over the header on /ask.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ARRA_DIR, root } from '../tests/helpers.ts';

/** The utility prefix: every class this page's CSS defines starts with it, so the sheet can never restyle the Studio's own elements. */
export const PREFIX = 'ask';
export const EXTERNAL = ['react', 'react-dom/client', 'react/jsx-runtime', 'react-router-dom', '@arra/ui'];
const TOKENS = `
  --color-bg-primary: #0a0a0f; --color-bg-secondary: #0f0f1a; --color-bg-card: #0f0f14;
  --color-border: rgba(255, 255, 255, 0.08); --color-border-subtle: rgba(255, 255, 255, 0.04); --color-border-hover: rgba(255, 255, 255, 0.12);
  --color-accent: #64b5f6; --color-accent-hover: #42a5f5; --color-success: #4ade80; --color-warning: #fbbf24;
  --color-text-primary: #e0e0e0; --color-text-secondary: #a8a8a8; --color-text-muted: #8c8c8c;`;

export async function buildJs(): Promise<string> {
  const built = await Bun.build({ entrypoints: [join(root, 'page', 'entry.tsx')], target: 'browser', format: 'esm', external: EXTERNAL, minify: true, jsx: { runtime: 'automatic', development: false } });
  if (!built.success) throw new Error(built.logs.map(String).join('\n'));
  return built.outputs[0].text();
}

export async function buildCss(): Promise<string> {
  const arraRequire = createRequire(join(ARRA_DIR, 'package.json'));
  const { compile } = arraRequire('@tailwindcss/node');
  const { Scanner } = arraRequire('@tailwindcss/oxide');
  const input = `@import "tailwindcss/theme.css" layer(theme) prefix(${PREFIX});\n@theme {${TOKENS}\n}\n@import "tailwindcss/utilities.css" layer(utilities) prefix(${PREFIX});\n`;
  const compiler = await compile(input, { base: ARRA_DIR, onDependency: () => {} });
  const candidates = new Scanner({ sources: [{ base: join(root, 'page'), pattern: '**/*.tsx', negated: false }] }).scan();
  return compiler.build(candidates);
}

if (import.meta.main) {
  writeFileSync(join(root, 'ask.page.mjs'), await buildJs());
  writeFileSync(join(root, 'ask.page.css'), await buildCss());
  console.log('built ask.page.mjs and ask.page.css');
}
