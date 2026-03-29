/**
 * Init agent — explores a project and generates a `project.md` configuration file.
 *
 * The init agent runs autonomously (no user interaction) to discover the project's
 * tech stack, directory structure, build commands, and conventions, then writes
 * a comprehensive markdown description that subsequent agents use as context.
 */

import { runAgent, type AgentRunResult } from './base.js';
import { getInitSystemPrompt } from '../prompts/init.js';
import { DEFAULTS } from '../types.js';

/** Options for running the init agent. */
export interface InitAgentOptions {
  /** Absolute path to the project to explore. */
  projectPath: string;
  /** Where to write the generated project.md config. */
  outputConfigPath: string;
  abortController?: AbortController;
}

/**
 * Runs the init agent to explore a project and produce a `project.md` file.
 * The agent uses all available tools in bypass-permissions mode.
 */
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
