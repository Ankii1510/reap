import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** The Resurrection Report with download links. Markdown is rendered without raw HTML. */
export function ReportSection({ id, markdown }: { id: string; markdown: string }) {
  const btn =
    'inline-flex items-center justify-center rounded-xl border-2 border-edge-strong px-4 py-2 text-sm font-semibold text-text hover:border-violet hover:text-violet';
  return (
    <section aria-labelledby="report-title" className="rounded-2xl border border-edge bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="report-title" className="font-display text-lg text-text">
          Report
        </h2>
        <div className="flex flex-wrap gap-3">
          <a href={`/api/rituals/${id}/patch`} download="resurrection.patch" className={btn}>
            Download patch
          </a>
          <a href={`/api/rituals/${id}/report`} download="resurrection-report.md" className={btn}>
            Download report
          </a>
        </div>
      </div>
      <div className="report">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            table: ({ children }) => (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Report table">
                <table>{children}</table>
              </div>
            ),
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            ),
          }}
        >
          {markdown}
        </ReactMarkdown>
      </div>
    </section>
  );
}
