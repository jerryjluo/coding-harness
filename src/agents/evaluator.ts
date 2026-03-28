import { readFile } from 'node:fs/promises';
import { runAgent, type AgentRunResult } from './base.js';
import { getEvaluatorSystemPrompt } from '../prompts/evaluator.js';
import { DEFAULTS } from '../types.js';

export interface EvaluatorAgentOptions {
  projectConfigPath: string;
  contractPath: string;
  behavioralSpecPath: string;
  selfEvalPath: string;
  worktreePath: string;
  evalReportPath: string;
  abortController?: AbortController;
}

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
