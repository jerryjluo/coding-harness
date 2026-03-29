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

  const prompt = `Explore the project at ${options.projectPath} and generate a project description in Markdown.

You MUST write the final project.md to this exact path: ${options.outputConfigPath}

Explore the project structure thoroughly, then write the complete Markdown document. Do not ask questions — make your best judgment based on what you find. Mark uncertain areas with "(inferred, please verify)".`;

  return runAgent('init', {
    prompt,
    systemPrompt,
    model: DEFAULTS.INIT_MODEL,
    cwd: options.projectPath,
    permissionMode: 'bypassPermissions',
  });
}
