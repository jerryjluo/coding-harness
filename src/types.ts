/**
 * Shared TypeScript types and interfaces for the coding agent harness.
 *
 * This module defines the core data structures used across the harness:
 * - Option types for each CLI command (init, plan, build, run)
 * - Result types returned by each orchestration phase
 * - Supporting types for worktrees, handoff files, agent usage tracking, and run logs
 * - Default constants for models, cycle limits, and file paths
 */

// ---------------------------------------------------------------------------
// CLI options
// ---------------------------------------------------------------------------

/** Options for the `plan` command, which generates planning artifacts for a feature. */
export interface PlanOptions {
  /** Absolute path to the project root directory. */
  projectDir?: string;
  /** Path to an existing feature contract to resume planning from. */
  existingContract?: string;
  /** Natural-language feature description; if provided, skips the interactive phase. */
  featureDescription?: string;
}

/** Options for the `build` command, which runs the generate-evaluate loop. */
export interface BuildOptions {
  /** Absolute path to the project root directory. */
  projectDir: string;
  /** Path to the handoff directory containing planning artifacts (feature contract, design doc, etc.). */
  handoffDir: string;
  /** Maximum number of generate-evaluate cycles before giving up. Defaults to {@link DEFAULTS.MAX_CYCLES}. */
  maxCycles?: number;
  /** Whether to create a git worktree for isolated development. Defaults to `true`. */
  useWorktree?: boolean;
}

/** Options for the `init` command, which explores a project and generates a config file. */
export interface InitOptions {
  /** Absolute path to the project to explore. */
  projectPath: string;
  /** Where to write the generated project.md. Defaults to `<projectPath>/.harness/project.md`. */
  outputPath?: string;
}

/** Options for the `run` command (plan + build in one step). */
export interface RunOptions extends PlanOptions {
  /** Maximum number of generate-evaluate cycles. Defaults to {@link DEFAULTS.MAX_CYCLES}. */
  maxCycles?: number;
  /** Whether to create a git worktree for isolated development. Defaults to `true`. */
  useWorktree?: boolean;
}

// ---------------------------------------------------------------------------
// Utility — resolve project config path from a project directory
// ---------------------------------------------------------------------------

/**
 * Resolves the path to a project's config file (`project.md`) from its root directory.
 *
 * Uses string concatenation instead of `path.join` to avoid circular imports
 * (since other modules import from this file).
 */
export function projectConfigPath(projectDir: string): string {
  return `${projectDir}/${DEFAULTS.HARNESS_DIR}/${DEFAULTS.PROJECT_CONFIG_FILE}`;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** The outcome of an evaluator's assessment: the implementation either passes or fails. */
export type EvalVerdict = 'PASS' | 'FAIL';

/** Metrics and outcome for a single generate-evaluate cycle. */
export interface CycleResult {
  /** 1-based cycle number. */
  cycle: number;
  /** Whether the evaluator judged the implementation as passing. */
  verdict: EvalVerdict;
  /** Path to the evaluation report written by the evaluator agent. */
  evalReportPath: string;
  /** Combined cost of the generator + evaluator runs for this cycle. */
  costUSD: number;
  /** Combined token count (input + output) for this cycle. */
  tokensUsed: number;
  /** Wall-clock time for this cycle in milliseconds. */
  durationMs: number;
}

/** Aggregate result of the entire build phase (all cycles). */
export interface BuildResult {
  /** `true` if any cycle received a PASS verdict. */
  success: boolean;
  /** Final verdict across all cycles. */
  verdict: EvalVerdict;
  /** Number of cycles actually executed (may be less than maxCycles on early PASS). */
  totalCycles: number;
  /** Worktree path (if worktree mode) or project repo path (if in-place mode). */
  workDir: string;
  /** Git branch where the implementation lives. */
  branchName: string;
  /** Whether a worktree was used for isolation. */
  useWorktree: boolean;
  /** Per-cycle breakdown of results. */
  cycles: CycleResult[];
  /** Sum of all cycle costs in USD. */
  totalCostUSD: number;
  /** Sum of all cycle tokens. */
  totalTokens: number;
  /** Wall-clock time for the entire build phase in milliseconds. */
  totalDurationMs: number;
}

/** Result of the planning phase. */
export interface PlanResult {
  /** Human-readable feature name (e.g. `2026-03-28_143045-bold-keen-falcon`). */
  featureName: string;
  /** Path to the generated feature contract. */
  contractPath: string;
  /** Path to the generated design document. */
  designDocPath: string;
  /** Path to the generated behavioral specification. */
  behavioralSpecPath: string;
  /** Cost of the planning agent run in USD. */
  costUSD: number;
}

/** Combined result of a full `run` (plan + build). */
export interface RunResult {
  plan: PlanResult;
  build: BuildResult;
}

// ---------------------------------------------------------------------------
// Worktree
// ---------------------------------------------------------------------------

/** Metadata for a git worktree created for isolated feature development. */
export interface WorktreeInfo {
  /** Absolute path to the worktree directory on disk. */
  path: string;
  /** Git branch name checked out in the worktree (e.g. `harness/bold-keen-falcon-20260328-1430`). */
  branch: string;
  /** Absolute path to the original (main) repository. */
  repoPath: string;
  /** Path to the handoff directory containing planning artifacts for this feature. */
  handoffDir: string;
}

// ---------------------------------------------------------------------------
// Handoff files
// ---------------------------------------------------------------------------

/** Mapping of handoff artifact names to their file paths on disk. */
export interface HandoffFiles {
  featureContract: string;
  designDoc: string;
  behavioralSpec: string;
  selfEval: string;
  evalReport: string;
  runLog: string;
}

// ---------------------------------------------------------------------------
// Agent usage tracking
// ---------------------------------------------------------------------------

/** Token and cost metrics for a single agent invocation. */
export interface AgentUsage {
  /** Which agent produced this usage record. */
  agent: 'init' | 'planner' | 'generator' | 'evaluator';
  /** Model ID used for the run (e.g. `claude-sonnet-4-6`). */
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Cost in US dollars as reported by the SDK. */
  costUSD: number;
  /** Wall-clock duration in milliseconds. */
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Run log entry
// ---------------------------------------------------------------------------

/** A single row in the markdown run log table, recording one agent invocation. */
export interface RunLogEntry {
  /** ISO 8601 timestamp of when the agent finished. */
  timestamp: string;
  /** 1-based cycle number. */
  cycle: number;
  /** Whether this was a generate or evaluate step. */
  phase: 'generate' | 'evaluate';
  agent: string;
  model: string;
  /** Verdict from the evaluator; only present for evaluate-phase entries. */
  verdict?: EvalVerdict;
  /** Total tokens (input + output). */
  tokens: number;
  costUSD: number;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Default constants
// ---------------------------------------------------------------------------

/** Default constants used throughout the harness when no override is provided. */
export const DEFAULTS = {
  MAX_CYCLES: 5,
  GENERATOR_MODEL: 'claude-sonnet-4-6',
  EVALUATOR_MODEL: 'claude-opus-4-6',
  PLANNER_MODEL: 'claude-sonnet-4-6',
  INIT_MODEL: 'claude-sonnet-4-6',
  HARNESS_DIR: '.harness',
  PROJECT_CONFIG_FILE: 'project.md',
} as const;
