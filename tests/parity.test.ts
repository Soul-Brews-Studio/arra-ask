// The replay: every request and tool call of tests/scenario.ts goes through a real arra app (createApp, the fetch chain, the
// MCP server) with core's own ask switched off and this plugin loaded by the real loader. The answers must equal the golden
// record made from core's ask (scripts/record-golden.ts): the same status, the same bytes, the same headers.
// Three differences remain, all in the host's chain and none in the plugin (README, Notes), and each is pinned below:
//  - a 422 also carries cache-control and referrer-policy (core's validation error leaves them off; the route guard adds them),
//  - a body that is not JSON answers the text "Bad Request" (the loader's route app refuses it before the plugin runs),
//  - a 405's content-type says `;charset=utf-8` (core's own method-not-allowed answer for plugin routes).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { boot, run } from './harness.ts';
import { ROUTE_STEPS, TOOL_STEPS } from './scenario.ts';
import { root } from './helpers.ts';

const golden = async (name: string) => (await Bun.file(join(root, 'tests', 'golden', name)).json()).entries as { step: { name: string }; seen: any }[];
let app: Awaited<ReturnType<typeof boot>>;
beforeAll(async () => { app = await boot({ plugin: true }); });
afterAll(async () => { await app.stop(); });

describe('the plugin loads', () => {
  test('through the real loader with no warning, status ok, and core\'s ask extension off', () => {
    expect(app.warnings).toEqual([]);
    expect(app.runtime.pluginStatuses()).toEqual([{ name: 'ask', status: 'ok' }]);
  });
});

describe('POST /api/ask answers what core answered', () => {
  test('there is a golden entry for every step, and no extra one', async () => {
    expect((await golden('routes.json')).map((e) => e.step.name)).toEqual(ROUTE_STEPS.map((s) => s.name));
    expect((await golden('tools.json')).map((e) => e.step.name)).toEqual(TOOL_STEPS.map((s) => s.name));
  });

  test.each(ROUTE_STEPS.map((s, i) => [s.name, i] as const))('%s', async (_name, i) => {
    const entry = (await golden('routes.json'))[i];
    const seen = await app.route(ROUTE_STEPS[i]);
    const name = ROUTE_STEPS[i].name;
    expect(seen.status).toBe(entry.seen.status);
    expect(seen.body).toBe(name === 'body is not JSON' ? 'Bad Request' : entry.seen.body);
    const wanted = { ...entry.seen.headers };
    if (entry.seen.status === 422) Object.assign(wanted, { 'cache-control': 'no-cache, no-store, must-revalidate', 'referrer-policy': 'strict-origin-when-cross-origin' });
    if (entry.seen.status === 405) wanted['content-type'] = 'application/json;charset=utf-8';
    if (name === 'body is not JSON') {
      delete wanted['content-type']; // a text body: no content-type of its own
      Object.assign(wanted, { 'cache-control': 'no-cache, no-store, must-revalidate', 'referrer-policy': 'strict-origin-when-cross-origin' });
    }
    expect(seen.headers).toEqual(wanted);
  });
});

describe('oracle_ask answers what core\'s tool answered', () => {
  test.each(TOOL_STEPS.map((s, i) => [s.name, i] as const))('%s', async (_name, i) => {
    const entry = (await golden('tools.json'))[i];
    expect(await app.tool(TOOL_STEPS[i])).toEqual(entry.seen);
  });
});
