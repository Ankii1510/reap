export interface FixInput {
  /** Host directory of the repo. The engine may only edit files below it. */
  workdir: string;
  /** Prompt text built by `buildFixPrompt`. */
  prompt: string;
  budgetSecs: number;
}

export interface FixOutput {
  /** Short description of what the engine says it changed. Never used for scores. */
  summary: string;
  timedOut: boolean;
  exitCode: number | null;
}

/**
 * Edits files to fix a failure. It cannot run commands. The orchestrator finds out what changed
 * from git, so nothing the engine claims is trusted.
 */
export interface ModelEngine {
  readonly name: string;
  fix(input: FixInput): Promise<FixOutput>;
}
