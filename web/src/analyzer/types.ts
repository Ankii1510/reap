export type FindingKind = 'unused-file' | 'vulnerable-dependency' | 'oversized-file' | 'old-comment';

/** How the map names each kind of clutter. */
export const KIND_LABEL: Record<FindingKind, { creature: string; plural: string; what: string }> = {
  'unused-file': { creature: 'Tombstone', plural: 'Tombstones', what: 'Unused files' },
  'vulnerable-dependency': { creature: 'Zombie', plural: 'Zombies', what: 'Vulnerable dependencies' },
  'oversized-file': { creature: 'Haunted house', plural: 'Haunted houses', what: 'Oversized files' },
  'old-comment': { creature: 'Ghost', plural: 'Ghosts', what: 'Old TODO, FIXME and HACK comments' },
};

export const KIND_ORDER: readonly FindingKind[] = ['unused-file', 'vulnerable-dependency', 'oversized-file', 'old-comment'];

export interface Finding {
  /** Stable within one scan. */
  id: string;
  kind: FindingKind;
  /** Short name shown under the creature on the map. */
  title: string;
  /** File path, or null for a dependency. */
  path: string | null;
  /** Line of a comment. */
  line?: number;
  /** Why it was flagged, in plain words. */
  reason: string;
  /** Shell command the user can copy. */
  command: string;
  /** What the command does. */
  commandNote: string;
  /** A second command that is a reasonable alternative. */
  altCommand?: string;
  altCommandNote?: string;
}

export interface ScanStats {
  /** Files in the repository tree. */
  treeFiles: number;
  /** JavaScript and TypeScript files that were read and analyzed. */
  sourceFiles: number;
  /** Files that were not read because of size or count limits. */
  skippedFiles: number;
  dependencies: number;
  /** Comments with a marker whose age could not be found. */
  undatedComments: number;
  /** Source files that were read, by language, for example `{ Python: 120, Shell: 4 }`. */
  languages: Record<string, number>;
}

export interface ScanResult {
  repo: string;
  findings: Finding[];
  stats: ScanStats;
  /** Things the user should know about this scan: limits that were hit, checks that did not run. */
  notes: string[];
}

export type Progress = { step: string; done?: number; total?: number };
