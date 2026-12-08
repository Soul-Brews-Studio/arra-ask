// The LLM the answer may come from. Copied from arra-oracle-v3 src/search/llm-client.ts (core keeps its own copy for the
// sleep-consolidation worker); changed: the call takes the handler's abort signal, and the plugin's `llm` and `llmUrl`
// settings may stand in for the environment. Env names are the ones ask always read: ORACLE_ASK_LLM, ORACLE_ASK_LLM_URL.
export type AskSource = {
  index: number; id: string; type: string; title: string; sourceFile: string; score: number; confidence: number;
  excerpt: string; stale: boolean; supersededBy?: string; supersededAt?: string | null; supersededReason?: string | null;
  entityMatches?: string[]; chunk?: { index?: number; lineStart?: number; lineEnd?: number };
  /** Found by a keyword match (fts or hybrid). A MATCH is evidence whatever its bm25 size, which is ~0 in a tiny corpus. */
  keyword?: boolean;
};
export type AskPrompt = { instruction: string; question: string; sources: AskSource[] };
export type AskClient = (prompt: AskPrompt) => Promise<unknown>;
export type AskLlmConfig = { llm?: unknown; llmUrl?: unknown };

type Env = Record<string, string | undefined>;

/** The client when the LLM is switched on and has a URL, else undefined (the answer is extractive). */
export function envAskClient(env: Env = process.env, config: AskLlmConfig = {}, signal?: AbortSignal): AskClient | undefined {
  const flag = typeof config.llm === 'boolean' ? config.llm : ['1', 'true', 'yes'].includes(String(env.ORACLE_ASK_LLM ?? '').toLowerCase());
  const url = (typeof config.llmUrl === 'string' && config.llmUrl.trim() ? config.llmUrl : env.ORACLE_ASK_LLM_URL)?.trim();
  if (!flag || !url) return undefined;
  return async (prompt) => {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(prompt), signal });
    if (!response.ok) throw new Error(`ask LLM endpoint failed (${response.status})`);
    return response.text();
  };
}
