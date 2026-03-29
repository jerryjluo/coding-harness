import { readFile } from 'node:fs/promises';
import { runAgent, type AgentRunResult } from './base.js';
import { getPlannerSystemPrompt } from '../prompts/planner.js';
import { DEFAULTS } from '../types.js';

export interface PlannerAgentOptions {
  projectConfigPath: string;
  handoffDir: string;
  cwd: string;
  featureDescription?: string;
  abortController?: AbortController;
}

export async function runPlannerAgent(options: PlannerAgentOptions): Promise<AgentRunResult> {
  const projectConfig = await readFile(options.projectConfigPath, 'utf-8');
  const systemPrompt = getPlannerSystemPrompt(projectConfig);

  const prompt = `Plan a feature for this project.

Feature to build: ${options.featureDescription ?? 'NOT PROVIDED — you must ask the developer what they want.'}

Your task:
1. Explore the codebase to understand the current architecture, patterns, and relevant existing code.
2. Design the feature based on what you learn from the codebase and the feature description.
3. Use the Write tool to create ALL THREE of these files:
   - ${options.handoffDir}/feature-contract.md
   - ${options.handoffDir}/design-doc.md
   - ${options.handoffDir}/behavioral-spec.md

CRITICAL: You MUST use the Write tool to create each artifact file. Do NOT just output the content as text — the files must exist on disk when you are done. If the directory does not exist, create it first with a mkdir command.

Start by exploring the codebase to understand the current state, then produce the planning artifacts.`;

  return runAgent('planner', {
    prompt,
    systemPrompt,
    model: DEFAULTS.PLANNER_MODEL,
    cwd: options.cwd,
    allowedTools: ['Read', 'Glob', 'Grep', 'Bash', 'Write'],
    permissionMode: 'bypassPermissions',
  });
}
