import { useAppApi } from '@kirocrew/app-sdk'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { CSS } from './styles'
import { describeError, elapsed, formatTime, KIND_LABEL, sortKinds } from './format'
import type { Digest, Finding, LastRun, RepoDigest, RepoRow, RunStatus } from './types'

const BASE = '/apps/reap-watch/api'

function FindingItem({ f }: { f: Finding }) {
  return (
    <li className="rw-finding">
      <div>
        <span className={`rw-kind rw-kind-${f.kind}`}>{KIND_LABEL[f.kind] ?? f.kind}</span>{' '}
        <strong>{f.title || f.path || f.id}</strong>
        {f.path && f.path !== f.title ? <span className="rw-muted"> {f.path}</span> : null}
      </div>
      {f.reason ? <div className="rw-reason">{f.reason}</div> : null}
      {f.command ? (
        <div className="rw-cmd">
          <span className="rw-muted">Command to fix (shown only, never run here): </span>
          <code>{f.command}</code>
          {f.commandNote ? <div className="rw-muted">{f.commandNote}</div> : null}
        </div>
      ) : (
        <div className="rw-muted">No fix command for this finding.</div>
      )}
    </li>
  )
}

function FindingList({ title, items, empty }: { title: string; items: Finding[]; empty: string }) {
  const ordered = sortKinds(items)
  return (
    <section aria-label={title}>
      <h4 className="rw-h4">
        {title} <span className="rw-count">{items.length}</span>
      </h4>
      {ordered.length === 0 ? <p className="rw-muted">{empty}</p> : <ul className="rw-list">{ordered.map((f) => <FindingItem key={f.id} f={f} />)}</ul>}
    </section>
  )
}

function RepoDigestCard({ d }: { d: RepoDigest }) {
  return (
    <article className="rw-card" aria-label={`Digest for ${d.repo}`}>
      <h3 className="rw-h3">{d.repo}</h3>
      {d.scannedAt === null ? (
        <p className="rw-muted">Not scanned yet. Press “Run now”.</p>
      ) : (
        <>
          <p className="rw-muted">
            Scanned {formatTime(d.scannedAt)}
            {d.previousScannedAt ? `, compared with ${formatTime(d.previousScannedAt)}` : ''}.
          </p>
          {d.firstRun ? <p className="rw-warn">First scan of this repository: everything found is listed as new. Nothing was compared yet.</p> : null}
          {d.vulnSkipped || d.offline ? <p className="rw-warn">The vulnerability check did not run in this scan. Dependencies were not checked, and nothing was reported as fixed for them.</p> : null}
          <FindingList title="New" items={d.new} empty="Nothing new was found in what Reap checked." />
          <FindingList title="Fixed" items={d.fixed} empty="Nothing was fixed since the previous scan." />
          {d.notes.length ? (
            <details>
              <summary>Scan notes ({d.notes.length})</summary>
              <ul>{d.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </details>
          ) : null}
        </>
      )}
      {d.lastError ? <p className="rw-bad">Last run failed for this repository: {d.lastError}</p> : null}
    </article>
  )
}

export default function ReapWatch() {
  const api = useAppApi()
  const [repos, setRepos] = useState<RepoRow[] | null>(null)
  const [digest, setDigest] = useState<Digest | null>(null)
  const [run, setRun] = useState<RunStatus>({ running: false, startedAt: null, last: null })
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [newRepo, setNewRepo] = useState('')
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const wasRunning = useRef(false)

  const loadData = useCallback(async () => {
    try {
      const [r, d] = await Promise.all([
        api.get<{ repos: RepoRow[] }>(`${BASE}/repos`),
        api.get<Digest>(`${BASE}/digest`),
      ])
      setRepos(r.repos)
      setDigest(d)
    } catch (e) {
      setError(describeError(e))
    }
  }, [api])

  const loadRun = useCallback(async () => {
    try {
      const s = await api.get<RunStatus>(`${BASE}/run`)
      setRun(s)
      return s
    } catch (e) {
      setError(describeError(e))
      return null
    }
  }, [api])

  useEffect(() => {
    void loadData()
    void loadRun()
  }, [loadData, loadRun])

  // While a run is going: poll its status and tick the clock. When it ends, reload the data.
  useEffect(() => {
    if (!run.running) {
      if (wasRunning.current) {
        wasRunning.current = false
        void loadData()
      }
      return
    }
    wasRunning.current = true
    const poll = window.setInterval(() => void loadRun(), 2000)
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      window.clearInterval(poll)
      window.clearInterval(tick)
    }
  }, [run.running, loadRun, loadData])

  async function addRepo(e: FormEvent) {
    e.preventDefault()
    const value = newRepo.trim()
    if (!value) return
    setAdding(true)
    setError(null)
    setInfo(null)
    try {
      await api.post(`${BASE}/repos`, { repo: value })
      setNewRepo('')
      setInfo(`Added ${value}. Press “Run now” to scan it.`)
      await loadData()
    } catch (err) {
      setError(describeError(err))
    } finally {
      setAdding(false)
    }
  }

  async function removeRepo(repo: string) {
    setConfirming(null)
    setError(null)
    setInfo(null)
    try {
      await api.del(`${BASE}/repos/${repo}`)
      setInfo(`Removed ${repo}. Its saved scans stay on disk.`)
      await loadData()
    } catch (err) {
      setError(describeError(err))
    }
  }

  async function runNow() {
    setError(null)
    setInfo(null)
    try {
      const s = await api.post<RunStatus>(`${BASE}/run`, {})
      setRun({ ...s, running: true })
    } catch (err) {
      const status = (err as { status?: number } | null)?.status
      if (status === 409) {
        setInfo('A run is already going. Showing its progress.')
        await loadRun()
      } else {
        setError(describeError(err))
      }
    }
  }

  const totals = digest?.totals
  const last: LastRun | null = run.last
  return (
    <div className="rw-page">
      <style>{CSS}</style>
      <header className="rw-header">
        <div>
          <h1 className="rw-h1">Reap Watch</h1>
          <p className="rw-muted">Weekly scan of your repositories: what is new, what got fixed.</p>
        </div>
        <button type="button" className="rw-btn rw-primary" onClick={runNow} disabled={run.running || !repos || repos.length === 0}>
          {run.running ? 'Running…' : 'Run now'}
        </button>
      </header>

      <p className="rw-honest" role="note">
        Reap only reads files; it never runs anything from a repository. Unused files are found only in JavaScript and TypeScript.
        The vulnerability check needs the network. A scan with nothing found does not mean a repository is clean.
      </p>

      <div aria-live="polite" className="rw-live">
        {error ? <p className="rw-bad" role="alert">{error}</p> : null}
        {info ? <p className="rw-ok">{info}</p> : null}
        {run.running ? (
          <div className="rw-progress">
            <progress aria-label="Scan in progress" />
            <span> Scanning… {run.startedAt ? elapsed(run.startedAt, now) : ''} Cloning, scanning and checking dependencies can take a few minutes per repository.</span>
          </div>
        ) : last ? (
          <p className={last.exitCode === 0 ? 'rw-ok' : last.exitCode === 1 ? 'rw-warn' : 'rw-bad'}>
            Last run {formatTime(last.finishedAt)}: exit code {last.exitCode} ({last.meaning}) {last.summary}
          </p>
        ) : (
          <p className="rw-muted">No run yet.</p>
        )}
      </div>

      <section aria-label="Watched repositories" className="rw-section">
        <h2 className="rw-h2">Watched repositories</h2>
        {repos === null ? (
          <p className="rw-muted">Loading…</p>
        ) : repos.length === 0 ? (
          <p className="rw-muted">No repositories yet. Add one below, for example psf/requests.</p>
        ) : (
          <div className="rw-scroll">
            <table className="rw-table">
              <thead>
                <tr>
                  <th scope="col">Repository</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last successful run</th>
                  <th scope="col">Findings</th>
                  <th scope="col">New</th>
                  <th scope="col"><span className="rw-sr">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {repos.map((r) => (
                  <tr key={r.repo}>
                    <th scope="row">{r.repo}</th>
                    <td>
                      <span className={`rw-status rw-status-${r.status.replace(' ', '-')}`}>{r.status}</span>
                      {r.lastError ? <div className="rw-bad rw-small">{r.lastError}</div> : null}
                    </td>
                    <td>{formatTime(r.lastRun)}</td>
                    <td>
                      {r.lastRun === null ? '–' : (
                        <span title="Counts per kind">
                          {r.total} total
                          {sortKinds(Object.entries(r.counts).filter(([, n]) => n > 0).map(([kind, n]) => ({ kind, n, id: kind }))).map((c) => (
                            <span key={c.kind} className="rw-chip">{c.n} {KIND_LABEL[c.kind] ?? c.kind}</span>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>{r.lastRun === null ? '–' : r.firstRun ? `${r.newCount} (first scan)` : r.newCount}</td>
                    <td className="rw-actions">
                      {confirming === r.repo ? (
                        <>
                          <button type="button" className="rw-btn rw-danger" onClick={() => void removeRepo(r.repo)} disabled={run.running}>Confirm remove {r.repo}</button>
                          <button type="button" className="rw-btn" onClick={() => setConfirming(null)}>Cancel</button>
                        </>
                      ) : (
                        <button type="button" className="rw-btn" onClick={() => setConfirming(r.repo)} disabled={run.running} aria-label={`Remove ${r.repo}`}>Remove</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form className="rw-form" onSubmit={addRepo}>
          <label htmlFor="rw-repo">Add repository</label>
          <input
            id="rw-repo"
            className="rw-input"
            value={newRepo}
            onChange={(e) => setNewRepo(e.target.value)}
            placeholder="owner/name"
            maxLength={200}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="rw-repo-help"
          />
          <button type="submit" className="rw-btn rw-primary" disabled={adding || run.running || newRepo.trim() === ''}>Add repository</button>
          <p id="rw-repo-help" className="rw-muted rw-small">
            A GitHub repository as owner/name (letters, digits, _ . - only). Local folders are not accepted here.
          </p>
        </form>
      </section>

      <section aria-label="Digest" className="rw-section">
        <h2 className="rw-h2">Digest</h2>
        {digest === null ? (
          <p className="rw-muted">Loading…</p>
        ) : (
          <>
            {totals ? (
              <p className="rw-muted">
                {totals.new} new, {totals.fixed} fixed, {totals.newVulnerableDependencies} new vulnerable{' '}
                {totals.newVulnerableDependencies === 1 ? 'dependency' : 'dependencies'} across {totals.repos}{' '}
                {totals.repos === 1 ? 'repository' : 'repositories'}.
              </p>
            ) : null}
            {digest.repos.length === 0 ? <p className="rw-muted">Nothing to show yet.</p> : digest.repos.map((d) => <RepoDigestCard key={d.repo} d={d} />)}
            <details className="rw-card" open>
              <summary>What was not checked</summary>
              <ul>{digest.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </details>
          </>
        )}
      </section>
    </div>
  )
}
