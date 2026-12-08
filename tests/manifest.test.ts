// What the manifest promises: the same URL, tool, menu entry and page as core's built-in `ask`, and the timeouts an LLM call needs.
import { describe, expect, test } from 'bun:test';
import { manifest } from './helpers.ts';

describe('the surfaces core had', () => {
  test('POST /api/ask, and nothing else', () => {
    expect(manifest.apiRoutes).toEqual([{ path: '/api/ask', methods: ['POST'], handler: 'ask', timeoutMs: 60000 }]);
  });

  test('the oracle_ask tool: same name, same group, same input schema as core\'s askToolDef', () => {
    const [tool] = manifest.mcpTools;
    expect(manifest.mcpTools).toHaveLength(1);
    expect(tool).toMatchObject({ name: 'oracle_ask', group: 'search', handler: 'askTool', timeoutMs: 60000, readOnly: true });
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['q', 'question', 'type', 'limit', 'project', 'cwd', 'model', 'asOf', 'llm']);
    expect(tool.inputSchema.anyOf).toEqual([{ required: ['q'] }, { required: ['question'] }]);
    expect(tool.inputSchema.properties.limit).toMatchObject({ type: 'number', default: 8 });
    expect(tool.inputSchema.properties.llm).toMatchObject({ type: 'boolean', default: true });
  });

  test('the menu entry and the page core had: search / Ask / order 20, at /ask', () => {
    expect(manifest.menu).toEqual([{ section: 'search', label: 'Ask', path: '/ask', order: 20 }]);
    expect(manifest.pages).toEqual([{ path: '/ask', bundle: 'ask.page.mjs', css: 'ask.page.css' }]);
  });

  test('the name stays `ask`: the saved nav tab `ask:/ask` and the saved on/off settings use it', () => {
    expect(manifest.name).toBe('ask');
    expect(manifest.tier).toBe('standard');
  });
});

describe('the host', () => {
  test('asks for the evidence step and the tenant, against an SDK that has them', () => {
    expect(manifest.sdk).toBe('^0.2.0');
    expect(manifest.host).toEqual({ needs: ['documents.retrieve', 'tenant'] });
  });

  test('settings: llm and llmUrl, both optional', () => {
    expect(Object.keys(manifest.configSchema.properties)).toEqual(['llm', 'llmUrl']);
    expect(manifest.configSchema.required).toBeUndefined();
  });
});
