import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { runAgent, type AgentRunResult } from './base.js';
import { getGeneratorSystemPrompt } from '../prompts/generator.js';
import { DEFAULTS } from '../types.js';

export interface GeneratorAgentOptions {
  projectConfigPath: string;
  contractPath: string;
  designDocPath: string;
  evalReportPath: string | null;
  worktreePath: string;
  isRetry: boolean;
  cycle: number;
  abortController?: AbortController;
}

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

After fixing, write your self-evaluation to ${options.worktreePath}/handoff/self-eval.md`;
  } else {
    prompt = `Implement the feature described in the feature contract.

1. Read the feature contract at ${options.contractPath}
2. Read the design doc at ${options.designDocPath}
3. Implement the feature, working incrementally (change, build, test, repeat)
4. After implementation, write your self-evaluation to ${options.worktreePath}/handoff/self-eval.md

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
