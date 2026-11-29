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
  /** True for an engine that never edits anything. The ritual then uses rule-based steps only. */
  readonly disabled?: boolean;
  fix(input: FixInput): Promise<FixOutput>;
}

/** Used when no model is configured. The ritual still runs its rule-based steps. */
export class NoModelEngine implements ModelEngine {
  readonly name = 'rules only (no model)';
  readonly disabled = true;
  async fix(): Promise<FixOutput> {
    return { summary: 'No model is configured.', timedOut: false, exitCode: 0 };
  }
}
