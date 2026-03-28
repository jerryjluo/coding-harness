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

You MUST write the final config JSON to this exact path: ${options.outputConfigPath}

Explore the project structure thoroughly, then write the complete config JSON file. Do not ask questions — make your best judgment based on what you find. Mark uncertain fields with "_note" annotations.`;

  return runAgent('init', {
    prompt,
    systemPrompt,
    model: DEFAULTS.INIT_MODEL,
    cwd: options.projectPath,
    permissionMode: 'bypassPermissions',
  });
}
