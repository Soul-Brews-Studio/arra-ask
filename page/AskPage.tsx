// The Ask page. Copied from arra-oracle-v3 frontend/src/pages/ask/AskPage.tsx at 43983c53; changed: the shared UI comes from
// `@arra/ui` (the Studio lends it, docs/design/plugin-sdk.md), and the request is the `client` prop, which entry.tsx
// builds from `host.fetchJson`.
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState, PageHeader, PageShell, UI } from '@arra/ui';
import { asOfInputToIso, askSummary, type AskRequest, type AskResponse } from './askModel';
import { AskResult, WarningPanel } from './AskResult';

type PageState = 'idle' | 'loading' | 'ready' | 'error';
type AskClient = (request: AskRequest) => Promise<AskResponse>;
type Props = { client: AskClient; initialResponse?: AskResponse; initialQuestion?: string };

export function AskPage({ client, initialResponse, initialQuestion = '' }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const routeQuestion = searchParams.get('q')?.trim() ?? '';
  const [question, setQuestion] = useState(initialQuestion || initialResponse?.query || routeQuestion);
  const [asOf, setAsOf] = useState('');
  const [state, setState] = useState<PageState>(initialResponse ? 'ready' : 'idle');
  const [response, setResponse] = useState<AskResponse | null>(initialResponse ?? null);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = question.trim();
    if (!q) return;
    setState('loading');
    setError('');
    setSearchParams({ q }, { replace: true });
    try {
      setResponse(await client({ question: q, asOf: asOfInputToIso(asOf), limit: 8 }));
      setState('ready');
    } catch (err) {
      setResponse(null);
      setError(err instanceof Error ? err.message : String(err));
      setState('error');
    }
  }

  const loading = state === 'loading';

  return (
    <PageShell width="wide">
      <PageHeader title="Ask the Oracle" subtitle={askSummary(state === 'ready' ? response : null)} />

      <form aria-label="Ask Oracle form" onSubmit={submit} className="ask:mb-6 ask:rounded-xl ask:border ask:border-border ask:bg-bg-card ask:px-5 ask:py-4">
        <label className="ask:mb-1.5 ask:block ask:font-mono ask:text-xs ask:text-text-muted" htmlFor="ask-question">question</label>
        <textarea
          id="ask-question"
          className={`${UI.textarea} ask:min-h-24 ask:resize-y`}
          placeholder="What does the Oracle know about…"
          value={question}
          onChange={(e) => setQuestion(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
          }}
        />
        <div className="ask:mt-3 ask:flex ask:flex-col ask:gap-3 ask:sm:flex-row ask:sm:items-end">
          <label className="ask:flex-1">
            <span className="ask:mb-1.5 ask:block ask:font-mono ask:text-xs ask:text-text-muted">as of (optional)</span>
            <input className={UI.input} type="datetime-local" value={asOf} onChange={(e) => setAsOf(e.currentTarget.value)} />
          </label>
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className={UI.btnPrimary}
          >
            {loading ? 'Consulting…' : 'Ask'}
          </button>
        </div>
        {state === 'error' && <p role="alert" className="ask:mt-3 ask:text-sm ask:text-red-400">{error}</p>}
      </form>

      {response && <WarningPanel warnings={response.warnings} />}
      {state === 'idle' && (
        <EmptyState title="Ask a question to get a cited answer.">
          Answers link each claim to the indexed source it came from, and say so when there is no evidence.
        </EmptyState>
      )}
      {loading && <div className="ask:py-12 ask:text-center ask:font-mono ask:text-sm ask:text-text-muted">Consulting indexed memory…</div>}
      {response && !loading && <AskResult response={response} />}
    </PageShell>
  );
}
