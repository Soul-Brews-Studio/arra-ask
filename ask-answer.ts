// answerOracleAsk, the same function core had (arra-oracle-v3 src/routes/ask/answer.ts at 43983c53), with the retrieval half
// behind ctx.host.documents.retrieve: the plugin never opens the database or imports core's search.
import { citationsFrom, rankAskResults, sourcesFrom, synthesize, warningsFrom, type AskClient, type SearchResult } from './ask-synthesis.ts';
import type { PluginHost } from './plugin-sdk.d.ts';

export type AskDeps = { client?: AskClient; now?: () => Date };
export type AskInput = {
  q?: string; question?: string; type?: string; limit?: number; project?: string; cwd?: string; model?: string; asOf?: string; llm?: boolean;
};
export type AskResult = { status: number; body: Record<string, unknown> };
export type AskContext = { host: PluginHost; signal?: AbortSignal };

function sanitize(q: string): string {
  return q.replace(/<[^>]*>/g, '').replace(/[\x00-\x1f]/g, '').trim();
}

function limitOf(value: number | undefined): number {
  if (!Number.isFinite(value ?? NaN)) return 8;
  return Math.max(1, Math.min(20, Math.floor(value as number)));
}

/** The model the server is configured with (ORACLE_ASK_LLM, ORACLE_ASK_LLM_URL), through host.llm: undefined when there is none.
 *  host.llm aborts the request with the handler's signal, so a handler that times out does not leave a call running. */
function hostClient(ctx: AskContext): AskClient | undefined {
  const llm = ctx.host.llm;
  if (!llm?.available()) return undefined;
  return (prompt) => llm.ask(prompt, { signal: ctx.signal });
}

export async function answerOracleAsk(ctx: AskContext, body: AskInput, deps: AskDeps = {}): Promise<AskResult> {
  const q = sanitize(body.question ?? body.q ?? '');
  if (!q) return { status: 400, body: { error: 'Invalid query: empty after sanitization' } };

  const retrieve = ctx.host.documents?.retrieve;
  if (!retrieve) throw new Error('ask needs host.documents.retrieve (plugin.json host.needs), which this server does not offer');
  const limit = limitOf(body.limit);
  const evidence = await retrieve({ q, limit, type: body.type, project: body.project, cwd: body.cwd, model: body.model, asOf: body.asOf });
  if (!evidence.ok) return { status: evidence.status, body: { error: evidence.error } };
  const sources = sourcesFrom(rankAskResults(evidence.results as unknown as SearchResult[]), limit);
  const client = body.llm === false ? undefined : deps.client ?? hostClient(ctx);
  const synthesis = await synthesize(q, sources, client);
  return {
    status: 200,
    body: {
      query: q,
      answer: synthesis.answer,
      citations: citationsFrom(synthesis.citations, sources),
      citationIndexes: synthesis.citations,
      warnings: warningsFrom(sources, evidence.warning, synthesis.noEvidence),
      noEvidence: synthesis.noEvidence,
      mode: synthesis.mode,
      generatedAt: deps.now?.().toISOString() ?? new Date().toISOString(),
      ...evidence.asOf,
      search: { total: evidence.total, limit, vectorAvailable: evidence.vectorAvailable, warning: evidence.warning },
      sources,
    },
  };
}
