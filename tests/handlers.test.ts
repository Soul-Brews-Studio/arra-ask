// The handlers with a stand-in host: what they ask of host.documents.retrieve, how they answer, and how they treat the model.
// No arra checkout and no real model: the evidence is canned and `fetch` is a stub.
import { afterEach, describe, expect, test } from 'bun:test';
import { ask, askTool } from '../index.ts';
import type { HostRetrieveInput, HostRetrieveResult } from '../plugin-sdk.d.ts';

const doc = (id: string, content: string, extra: Record<string, unknown> = {}) => ({ id, type: 'learning', content, source_file: `notes/${id}.md`, concepts: [], source: 'fts', score: 0.8, ...extra });
const evidence = (results = [doc('a', 'Alpha is first.'), doc('b', 'Beta is second.')], extra: Record<string, unknown> = {}): HostRetrieveResult =>
  ({ ok: true, results, total: results.length, warning: undefined, vectorAvailable: false, asOf: {}, ...extra }) as HostRetrieveResult;

function ctx(body: unknown, answer: HostRetrieveResult = evidence(), config: Record<string, unknown> = {}, signal = new AbortController().signal) {
  const asked: HostRetrieveInput[] = [];
  const host = {
    documents: { retrieve: async (input: HostRetrieveInput) => { asked.push(input); return answer; } },
    tenant: { where: () => ({ clause: '', params: [] as string[] }) },
  };
  return { asked, ctx: { source: 'api', plugin: 'ask', body, config, host, signal, request: new Request('http://local/api/ask', { method: 'POST' }) } as any };
}

const savedFetch = globalThis.fetch;
const savedEnv = { flag: process.env.ORACLE_ASK_LLM, url: process.env.ORACLE_ASK_LLM_URL };
afterEach(() => {
  globalThis.fetch = savedFetch;
  for (const [key, value] of [['ORACLE_ASK_LLM', savedEnv.flag], ['ORACLE_ASK_LLM_URL', savedEnv.url]] as const) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});
const json = async (res: Response) => JSON.parse(await res.text());

describe('what it asks of the host', () => {
  test('the question cleaned (markup and control characters gone), the limit clamped, every filter passed on untouched', async () => {
    const { asked, ctx: c } = ctx({ question: ' <b>Who</b> is\u0007 first? ', type: 'learning', limit: 99.9, project: 'alpha', cwd: '/x', model: 'nomic', asOf: '2025-01-01T00:00:00Z', llm: false });
    await ask(c);
    expect(asked).toEqual([{ q: 'Who is first?', limit: 20, type: 'learning', project: 'alpha', cwd: '/x', model: 'nomic', asOf: '2025-01-01T00:00:00Z' }]);
  });

  test('`question` wins over `q`, and the limit is 8 when it is missing or not a finite number', async () => {
    const first = ctx({ question: 'one', q: 'two', llm: false }); await ask(first.ctx);
    const second = ctx({ q: 'two', limit: '5', llm: false }); await askTool(second.ctx);
    expect([first.asked[0].q, first.asked[0].limit, second.asked[0].q, second.asked[0].limit]).toEqual(['one', 8, 'two', 8]);
  });

  test('an empty question never reaches the host', async () => {
    const { asked, ctx: c } = ctx({ question: '<i></i>' });
    expect(await json(await ask(c))).toEqual({ success: false, error: 'Invalid query: empty after sanitization' });
    expect(asked).toEqual([]);
  });

  test('a 400 from the host is the 400 of the route and an error of the tool', async () => {
    const bad = { ok: false, status: 400, error: 'Unknown model: nope' } as const;
    const res = await ask(ctx({ question: 'x', model: 'nope' }, bad).ctx);
    expect([res.status, await json(res)]).toEqual([400, { success: false, error: 'Unknown model: nope' }]);
    const tool = await askTool(ctx({ question: 'x', model: 'nope' }, bad).ctx);
    expect(tool).toEqual({ content: [{ type: 'text', text: '{\n  "error": "Unknown model: nope"\n}' }], isError: true });
  });

  test('a server without host.documents.retrieve is named in the error, not a TypeError', async () => {
    const c = ctx({ question: 'x' }).ctx;
    delete c.host.documents.retrieve;
    await expect(ask(c)).rejects.toThrow('host.documents.retrieve');
  });
});

describe('the answer', () => {
  test('is extractive with llm:false, cites the top three, and is wrapped in core\'s envelope with its fields spread', async () => {
    const res = await ask(ctx({ question: 'who', llm: false }).ctx);
    const body = await json(res);
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.mode).toBe('extractive');
    expect(body.answer).toBe('[1] Alpha is first.\n[2] Beta is second.');
    expect(body.citationIndexes).toEqual([1, 2]);
    expect(Object.keys(body.data)).toEqual(['query', 'answer', 'citations', 'citationIndexes', 'warnings', 'noEvidence', 'mode', 'generatedAt', 'search', 'sources']);
  });

  test('no sources: the honest "no evidence" answer', async () => {
    const body = await json(await ask(ctx({ question: 'who', llm: false }, evidence([])).ctx));
    expect([body.noEvidence, body.answer, body.warnings]).toEqual([true, 'No evidence found in indexed oracle documents.', ['no_evidence_found']]);
  });

  test('as-of fields from the host come after generatedAt and before search', async () => {
    const asOf = { asOf: '2024-06-01T00:00:00.000Z', asOfSupportedEndpoints: ['/api/ask'] };
    const body = await json(await ask(ctx({ question: 'who', llm: false }, evidence(undefined, { asOf })).ctx));
    const keys = Object.keys(body.data);
    expect(keys.slice(keys.indexOf('generatedAt'), keys.indexOf('sources'))).toEqual(['generatedAt', 'asOf', 'asOfSupportedEndpoints', 'search']);
  });
});

describe('the model', () => {
  const answer = JSON.stringify({ answer: 'Alpha, per [1] and [9].', citations: [1, 9], noEvidence: false });

  function stubFetch(reply: () => Response | Promise<Response>) {
    const calls: { url: string; init: RequestInit }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return reply(); }) as never;
    return calls;
  }

  test('stays off unless ORACLE_ASK_LLM and ORACLE_ASK_LLM_URL are both set; with them it POSTs the prompt and the handler\'s abort signal', async () => {
    const calls = stubFetch(() => new Response(answer));
    delete process.env.ORACLE_ASK_LLM; process.env.ORACLE_ASK_LLM_URL = 'http://model.local/ask';
    expect((await json(await ask(ctx({ question: 'who' }).ctx))).data.mode).toBe('extractive');
    expect(calls).toHaveLength(0);
    process.env.ORACLE_ASK_LLM = 'yes';
    const controller = new AbortController();
    const body = await json(await ask(ctx({ question: 'who' }, evidence(), {}, controller.signal).ctx));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://model.local/ask');
    expect(calls[0].init.signal).toBe(controller.signal);
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ question: 'who', sources: [{ id: 'a' }, { id: 'b' }] });
    expect([body.data.mode, body.answer, body.citationIndexes]).toEqual(['llm', 'Alpha, per [1] and [9].', [1]]); // [9] is no source
  });

  test('the plugin settings stand in for the environment, and llm:false still means no call', async () => {
    const calls = stubFetch(() => new Response(answer));
    delete process.env.ORACLE_ASK_LLM; delete process.env.ORACLE_ASK_LLM_URL;
    const settings = { llm: true, llmUrl: 'http://configured.local/x' };
    expect((await json(await ask(ctx({ question: 'who' }, evidence(), settings).ctx))).data.mode).toBe('llm');
    expect(calls[0].url).toBe('http://configured.local/x');
    await ask(ctx({ question: 'who', llm: false }, evidence(), settings).ctx);
    expect(calls).toHaveLength(1);
    process.env.ORACLE_ASK_LLM = '1'; process.env.ORACLE_ASK_LLM_URL = 'http://env.local/x';
    await ask(ctx({ question: 'who' }, evidence(), { llm: false }).ctx); // a setting of false beats the environment
    expect(calls).toHaveLength(1);
  });

  test.each([
    ['a 500 from the model', () => new Response('down', { status: 500 })],
    ['prose that is not JSON', () => new Response('I cannot say.')],
    ['a model that throws', () => { throw new Error('connection refused'); }],
  ])('%s falls back to the extractive answer, never a 5xx', async (_name, reply) => {
    stubFetch(reply as never);
    process.env.ORACLE_ASK_LLM = '1'; process.env.ORACLE_ASK_LLM_URL = 'http://model.local/ask';
    const res = await ask(ctx({ question: 'who' }).ctx);
    expect([res.status, (await json(res)).data.mode]).toEqual([200, 'extractive']);
  });

  test('a call the handler\'s timeout aborts ends as the extractive answer, and the abort reached fetch', async () => {
    const controller = new AbortController();
    globalThis.fetch = ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })) as never;
    process.env.ORACLE_ASK_LLM = '1'; process.env.ORACLE_ASK_LLM_URL = 'http://model.local/ask';
    const pending = ask(ctx({ question: 'who' }, evidence(), {}, controller.signal).ctx);
    setTimeout(() => controller.abort(), 10);
    expect((await json(await pending)).data.mode).toBe('extractive');
  });
});
