export interface Finding {
  id: string
  kind: string
  title?: string
  path?: string
  line?: number
  reason?: string
  command?: string
  commandNote?: string
}

export interface RepoRow {
  repo: string
  status: 'ok' | 'failed' | 'never run'
  lastRun: string | null
  lastError: string | null
  counts: Record<string, number>
  total: number
  newCount: number
  fixedCount: number
  firstRun: boolean | null
}

export interface RepoDigest {
  repo: string
  scannedAt: string | null
  previousScannedAt?: string | null
  firstRun: boolean | null
  offline: boolean
  vulnSkipped: boolean
  lastError?: string | null
  counts: Record<string, number>
  total: number
  new: Finding[]
  fixed: Finding[]
  notes: string[]
}

export interface Digest {
  generatedAt: string
  repos: RepoDigest[]
  totals: { repos: number; new: number; fixed: number; newVulnerableDependencies: number; neverScanned: number }
  notes: string[]
}

export interface LastRun {
  exitCode: number
  startedAt: string
  finishedAt: string
  summary: string
  meaning: string
  failures: Record<string, string>
}

export interface RunStatus {
  running: boolean
  startedAt: string | null
  last: LastRun | null
}
