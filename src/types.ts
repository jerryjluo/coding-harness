// Shared TypeScript types and interfaces for the coding agent harness.

// ---------------------------------------------------------------------------
// CLI options
// ---------------------------------------------------------------------------

export interface PlanOptions {
  projectDir?: string; // path to project root directory
  existingContract?: string; // resume from a previous contract
  featureDescription?: string; // what feature to build (skips interactive phase)
}

export interface BuildOptions {
  projectDir: string; // path to project root directory
  handoffDir: string;
  maxCycles?: number; // default: 5
  useWorktree?: boolean; // default: true — set false to work in-place on current branch
}

export interface InitOptions {
  projectPath: string;
  outputPath?: string; // where to write the project.md (default: <projectPath>/.harness/project.md)
}

export interface RunOptions extends PlanOptions {
  maxCycles?: number;
  useWorktree?: boolean;
}

// ---------------------------------------------------------------------------
// Utility — resolve project config path from a project directory
// ---------------------------------------------------------------------------

/** Given a project root directory, return the path to its config file. */
export function projectConfigPath(projectDir: string): string {
  // Inline join to avoid circular imports
  return `${projectDir}/${DEFAULTS.HARNESS_DIR}/${DEFAULTS.PROJECT_CONFIG_FILE}`;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type EvalVerdict = 'PASS' | 'FAIL';

export interface CycleResult {
  cycle: number;
  verdict: EvalVerdict;
  evalReportPath: string;
  costUSD: number;
  tokensUsed: number;
  durationMs: number;
}

export interface BuildResult {
  success: boolean;
  verdict: EvalVerdict;
  totalCycles: number;
  workDir: string; // worktree path or repo path when in-place
  branchName: string;
  useWorktree: boolean;
  cycles: CycleResult[];
  totalCostUSD: number;
  totalTokens: number;
  totalDurationMs: number;
}

export interface PlanResult {
  featureName: string;
  contractPath: string;
  designDocPath: string;
  behavioralSpecPath: string;
  costUSD: number;
}

export interface RunResult {
  plan: PlanResult;
  build: BuildResult;
}

// ---------------------------------------------------------------------------
// Worktree
// ---------------------------------------------------------------------------

export interface WorktreeInfo {
  path: string;
  branch: string;
  repoPath: string;
  handoffDir: string;
}

// ---------------------------------------------------------------------------
// Handoff files
// ---------------------------------------------------------------------------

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

export interface AgentUsage {
  agent: 'init' | 'planner' | 'generator' | 'evaluator';
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Run log entry
// ---------------------------------------------------------------------------

export interface RunLogEntry {
  timestamp: string;
  cycle: number;
  phase: 'generate' | 'evaluate';
  agent: string;
  model: string;
  verdict?: EvalVerdict;
  tokens: number;
  costUSD: number;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Default constants
// ---------------------------------------------------------------------------

export const DEFAULTS = {
  MAX_CYCLES: 5,
  GENERATOR_MODEL: 'claude-sonnet-4-6',
  EVALUATOR_MODEL: 'claude-opus-4-6',
  PLANNER_MODEL: 'claude-sonnet-4-6',
  INIT_MODEL: 'claude-sonnet-4-6',
  HARNESS_DIR: '.harness',
  PROJECT_CONFIG_FILE: 'project.md',
} as const;
