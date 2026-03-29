/**
 * Generator agent — implements features by writing code in the worktree.
 *
 * On the first cycle, the generator reads the feature contract and design doc,
 * then implements the feature incrementally (code -> build -> test -> repeat).
 *
 * On retry cycles, it reads the evaluator's report first and focuses on fixing
 * the specific failures identified, rather than re-implementing from scratch.
 *
 * After implementation, the generator writes a self-evaluation assessing each
 * acceptance criterion from the contract.
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { runAgent, type AgentRunResult } from './base.js';
import { getGeneratorSystemPrompt } from '../prompts/generator.js';
import { DEFAULTS } from '../types.js';

/** Options for running the generator agent. */
export interface GeneratorAgentOptions {
  /** Path to the project's `project.md` config file. */
  projectConfigPath: string;
  /** Path to the feature contract artifact. */
  contractPath: string;
  /** Path to the design doc artifact. */
  designDocPath: string;
  /** Path to the previous eval report, or `null` on first cycle. */
  evalReportPath: string | null;
  /** Path where the generator should write its self-evaluation. */
  selfEvalPath: string;
  /** Working directory (worktree or project root) where code changes are made. */
  worktreePath: string;
  /** Whether this is a retry after a FAIL verdict. */
  isRetry: boolean;
  /** 1-based cycle number. */
  cycle: number;
  abortController?: AbortController;
}

/**
 * Runs the generator agent to implement (or fix) a feature.
 *
 * Constructs different prompts for first-attempt vs. retry cycles.
 * On retries, the previous eval report content is included directly in the prompt.
 */
export async function runGeneratorAgent(options: GeneratorAgentOptions): Promise<AgentRunResult> {
  const projectConfig = await readFile(options.projectConfigPath, 'utf-8');

  const systemPrompt = getGeneratorSystemPrompt(
    projectConfig,
    options.contractPath,
    options.designDocPath,
    options.evalReportPath,
    options.isRetry,
  );

  let prompt: string;
  if (options.isRetry && options.evalReportPath && existsSync(options.evalReportPath)) {
    const evalReport = await readFile(options.evalReportPath, 'utf-8');
    prompt = `This is retry cycle ${options.cycle}. The evaluator found issues with the previous implementation.

Read the eval report at ${options.evalReportPath} for specific failures to fix:

${evalReport}

Read the feature contract at ${options.contractPath} and the design doc at ${options.designDocPath}, then fix the issues identified above.

After fixing, write your self-evaluation to ${options.selfEvalPath}`;
  } else {
    prompt = `Implement the feature described in the feature contract.

1. Read the feature contract at ${options.contractPath}
2. Read the design doc at ${options.designDocPath}
3. Implement the feature, working incrementally (change, build, test, repeat)
4. After implementation, write your self-evaluation to ${options.selfEvalPath}

The self-eval should check each acceptance criterion from the contract with an honest pass/fail assessment.`;
  }

  return runAgent('generator', {
    prompt,
    systemPrompt,
    model: DEFAULTS.GENERATOR_MODEL,
    cwd: options.worktreePath,
    permissionMode: 'bypassPermissions',
  });
}
