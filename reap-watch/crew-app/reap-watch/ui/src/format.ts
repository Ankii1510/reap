export const KIND_LABEL: Record<string, string> = {
  'vulnerable-dependency': 'Vulnerable dependency',
  'oversized-file': 'Long file',
  'old-comment': 'Old comment',
  'unused-file': 'Unused file',
}

// Fix order: vulnerable dependencies, then long files, then old comments.
const ORDER = ['vulnerable-dependency', 'oversized-file', 'old-comment', 'unused-file']

export function sortKinds<T extends { kind: string }>(items: T[]): T[] {
  const rank = (k: string) => {
    const i = ORDER.indexOf(k)
    return i === -1 ? ORDER.length : i
  }
  return [...items].sort((a, b) => rank(a.kind) - rank(b.kind))
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return 'never'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? 'unknown' : d.toLocaleString()
}

export function elapsed(startIso: string, nowMs: number): string {
  const start = new Date(startIso).getTime()
  if (Number.isNaN(start)) return ''
  const s = Math.max(0, Math.round((nowMs - start) / 1000))
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s.`
}

/** A readable message from a failed call. The server answers {"error": "..."}. */
export function describeError(e: unknown): string {
  const body = (e as { body?: unknown } | null)?.body
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body)
      const msg = (parsed as { error?: unknown } | null)?.error
      if (typeof msg === 'string' && msg) return msg
    } catch {
      /* not JSON */
    }
  }
  const status = (e as { status?: unknown } | null)?.status
  if (typeof status === 'number') return `The request failed (HTTP ${status}).`
  return e instanceof Error ? e.message : 'The request failed.'
}
