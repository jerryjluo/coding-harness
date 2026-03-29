/**
 * Evaluator agent — independently verifies the generator's implementation.
 *
 * The evaluator acts as an adversarial reviewer: it reads the feature contract
 * and behavioral spec, runs the build and tests, executes every behavioral scenario,
 * and produces a PASS/FAIL verdict with detailed findings.
 *
 * On FAIL, the eval report includes specific, actionable fix instructions
 * that the generator agent will use on the next retry cycle.
 */

import { readFile } from 'node:fs/promises';
import { runAgent, type AgentRunResult } from './base.js';
import { getEvaluatorSystemPrompt } from '../prompts/evaluator.js';
import { DEFAULTS } from '../types.js';

/** Options for running the evaluator agent. */
export interface EvaluatorAgentOptions {
  /** Path to the project's `project.md` config file. */
  projectConfigPath: string;
  /** Path to the feature contract to verify against. */
  contractPath: string;
  /** Path to the behavioral spec with testable scenarios. */
  behavioralSpecPath: string;
  /** Path to the generator's self-evaluation. */
  selfEvalPath: string;
  /** Working directory (worktree or project root) containing the implementation. */
  worktreePath: string;
  /** Path where the evaluator should write its report (including PASS/FAIL verdict). */
  evalReportPath: string;
  abortController?: AbortController;
}

/**
 * Runs the evaluator agent to verify an implementation against its contract.
 *
 * The evaluator follows a strict verification order: git diff review -> build ->
 * tests -> behavioral verification -> acceptance criteria -> code review.
 * The verdict and detailed findings are written to `evalReportPath`.
 */
export async function runEvaluatorAgent(options: EvaluatorAgentOptions): Promise<AgentRunResult> {
  const projectConfig = await readFile(options.projectConfigPath, 'utf-8');

  const systemPrompt = getEvaluatorSystemPrompt(
    projectConfig,
    options.contractPath,
    options.behavioralSpecPath,
    options.selfEvalPath,
  );

  const prompt = `Evaluate the generator's implementation against the feature contract.

Steps:
1. Run \`git diff main...HEAD\` to review all changes
2. Read the feature contract at ${options.contractPath}
3. Read the behavioral spec at ${options.behavioralSpecPath}
4. Read the generator's self-eval at ${options.selfEvalPath}
5. Run the build command
6. Run the test command (if available)
7. Execute behavioral verification (run the software and test behavior from the spec)
8. Check each acceptance criterion with concrete evidence
9. Do a code review for bugs, security issues, unnecessary changes

Write your evaluation report to ${options.evalReportPath}

The report MUST start with a clear verdict line: \`## Verdict: PASS\` or \`## Verdict: FAIL\`

If FAIL, include specific, actionable fix instructions for each issue found.`;

  return runAgent('evaluator', {
    prompt,
    systemPrompt,
    model: DEFAULTS.EVALUATOR_MODEL,
    cwd: options.worktreePath,
    permissionMode: 'bypassPermissions',
  });
}
