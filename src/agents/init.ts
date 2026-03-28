import { runAgent, type AgentRunResult } from './base.js';
import { getInitSystemPrompt } from '../prompts/init.js';
import { DEFAULTS } from '../types.js';

export interface InitAgentOptions {
  projectPath: string;
  outputConfigPath: string;
  abortController?: AbortController;
}

export async function runInitAgent(options: InitAgentOptions): Promise<AgentRunResult> {
  const systemPrompt = getInitSystemPrompt(options.projectPath);

  const prompt = `Explore the project at ${options.projectPath} and generate a project config JSON file.

Write the final config to: ${options.outputConfigPath}

Start by exploring the project structure, then present your findings and ask me questions about anything you're uncertain about.`;

  return runAgent('init', {
    prompt,
    systemPrompt,
    model: DEFAULTS.INIT_MODEL,
    cwd: options.projectPath,
    permissionMode: 'bypassPermissions',
  });
}
