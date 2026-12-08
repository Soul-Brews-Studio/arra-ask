// Copied from arra-oracle-v3 frontend/src/pages/ask/AskResult.tsx at 43983c53, unchanged.
import {
  answerTokens, askMetaLine, confidenceLabel, warningLabel,
  type AskResponse, type AskSource,
} from './askModel';

function CitationLink({ index }: { index: number }) {
  return (
    <a
      href={`#source-${index}`}
      className="ask:mx-0.5 ask:inline-flex ask:rounded ask:px-1.5 ask:py-0.5 ask:align-baseline ask:font-mono ask:text-[11px] ask:font-bold ask:text-accent ask:bg-accent/15 ask:hover:bg-accent/25 ask:no-underline"
    >
      [{index}]
    </a>
  );
}

function AnswerWithCitations({ answer }: { answer: string }) {
  return (
    <div className="ask:whitespace-pre-wrap ask:text-[15px] ask:leading-7 ask:text-text-primary">
      {answerTokens(answer).map((t, i) =>
        t.citation ? <CitationLink key={`c${i}`} index={t.citation} /> : <span key={`t${i}`}>{t.text}</span>,
      )}
    </div>
  );
}

export function WarningPanel({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <section aria-label="Evidence warnings" className="ask:mb-6 ask:rounded-xl ask:border ask:border-warning/30 ask:bg-warning/10 ask:px-5 ask:py-4">
      <h2 className="ask:mb-2 ask:font-mono ask:text-xs ask:font-bold ask:uppercase ask:tracking-wider ask:text-warning">Evidence warnings</h2>
      <ul className="ask:space-y-1 ask:text-sm ask:text-text-secondary">
        {warnings.map((w) => (
          <li key={w}><span className="ask:font-medium ask:text-warning">{warningLabel(w)}:</span> {w}</li>
        ))}
      </ul>
    </section>
  );
}

function HonestEmpty({ query }: { query: string }) {
  return (
    <div aria-label="No evidence answer">
      <p className="ask:text-base ask:font-medium ask:text-text-primary">No evidence — refusing to guess.</p>
      <p className="ask:mt-2 ask:text-sm ask:text-text-secondary">
        No indexed source was strong enough to answer “{query}”. Try a narrower question, index more notes, or change the
        as-of date.
      </p>
    </div>
  );
}

function SourceCard({ source }: { source: AskSource }) {
  return (
    <article
      id={`source-${source.index}`}
      aria-label={`Source ${source.index}`}
      className="ask:scroll-mt-24 ask:rounded-xl ask:border ask:border-border ask:bg-bg-card ask:px-4 ask:py-3"
    >
      <div className="ask:mb-2 ask:flex ask:flex-wrap ask:items-center ask:gap-2 ask:font-mono ask:text-[10px]">
        <span className="ask:rounded ask:bg-accent/15 ask:px-1.5 ask:py-0.5 ask:font-bold ask:text-accent">[{source.index}]</span>
        {source.stale && <span className="ask:rounded ask:bg-warning/15 ask:px-1.5 ask:py-0.5 ask:text-warning">stale</span>}
        {source.type && <span className="ask:rounded ask:border ask:border-border ask:px-1.5 ask:py-0.5 ask:text-text-muted">{source.type}</span>}
        <span className="ask:ml-auto ask:text-text-muted">conf {confidenceLabel(source.confidence)}</span>
      </div>
      <h3 className="ask:break-words ask:text-sm ask:font-semibold ask:text-text-primary">{source.title}</h3>
      <p className="ask:mt-0.5 ask:break-all ask:font-mono ask:text-[11px] ask:text-text-muted">{source.sourceFile || source.id}</p>
      <p className="ask:mt-2 ask:line-clamp-4 ask:text-[13px] ask:leading-5 ask:text-text-secondary">{source.excerpt || 'No excerpt returned.'}</p>
      {source.supersededBy && (
        <p className="ask:mt-2 ask:text-xs ask:text-warning">
          Superseded by {source.supersededBy}{source.supersededReason ? `: ${source.supersededReason}` : ''}
        </p>
      )}
      {source.entityMatches?.length ? (
        <p className="ask:mt-2 ask:text-xs ask:text-accent">Entity matches: {source.entityMatches.join(', ')}</p>
      ) : null}
    </article>
  );
}

export function AskResult({ response }: { response: AskResponse }) {
  return (
    <div className="ask:grid ask:gap-4 ask:lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section aria-label="Ask answer" className="ask:min-w-0 ask:rounded-xl ask:border ask:border-border ask:bg-bg-card ask:px-5 ask:py-4">
        <div className="ask:mb-3 ask:flex ask:items-baseline ask:justify-between ask:gap-3">
          <h2 className="ask:font-mono ask:text-xs ask:font-bold ask:uppercase ask:tracking-wider ask:text-text-muted">Answer</h2>
          <span className="ask:truncate ask:font-mono ask:text-[11px] ask:text-text-muted">{askMetaLine(response)}</span>
        </div>
        {response.noEvidence ? <HonestEmpty query={response.query} /> : <AnswerWithCitations answer={response.answer} />}
      </section>
      <aside aria-label="Sources" className="ask:flex ask:min-w-0 ask:flex-col ask:gap-3">
        <h2 className="ask:font-mono ask:text-xs ask:font-bold ask:uppercase ask:tracking-wider ask:text-text-muted">
          Sources ({response.sources.length})
        </h2>
        {response.sources.length
          ? response.sources.map((s) => <SourceCard key={`${s.index}:${s.id}`} source={s} />)
          : <div className="ask:rounded-xl ask:border ask:border-border ask:bg-bg-card ask:px-4 ask:py-3 ask:text-sm ask:text-text-secondary">No sources returned.</div>}
      </aside>
    </div>
  );
}
