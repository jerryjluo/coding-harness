import { readFile } from 'node:fs/promises';
import { runAgent, type AgentRunResult } from './base.js';
import { getPlannerSystemPrompt } from '../prompts/planner.js';
import { DEFAULTS } from '../types.js';

export interface PlannerAgentOptions {
  projectConfigPath?: string;
  isGreenfield: boolean;
  projectName?: string;
  handoffDir: string;
  cwd: string;
  featureDescription?: string;
  abortController?: AbortController;
}

export async function runPlannerAgent(options: PlannerAgentOptions): Promise<AgentRunResult> {
  let projectConfig: string | null = null;
  if (options.projectConfigPath) {
    projectConfig = await readFile(options.projectConfigPath, 'utf-8');
  }

  const systemPrompt = getPlannerSystemPrompt(projectConfig, options.isGreenfield);

  let prompt: string;
  if (options.isGreenfield) {
    prompt = `You are starting a new project called "${options.projectName}".

There is no existing codebase. Have a conversation with the developer to understand what they want to build, then produce:
1. handoff/feature-contract.md
2. handoff/design-doc.md
3. handoff/behavioral-spec.md
4. A project config JSON file

Write all artifacts to: ${options.handoffDir}

Start by asking the developer what they want to build.`;
  } else {
    prompt = `Plan a feature for this project.

${options.featureDescription ? `Feature idea: ${options.featureDescription}\n` : 'Ask the developer what feature they want to build.\n'}
Explore the codebase, have a conversation with the developer to clarify requirements, then produce:
1. ${options.handoffDir}/feature-contract.md
2. ${options.handoffDir}/design-doc.md
3. ${options.handoffDir}/behavioral-spec.md

Start by exploring the codebase to understand the current state, then discuss the feature with the developer.`;
  }

  return runAgent('planner', {
    prompt,
    systemPrompt,
    model: DEFAULTS.PLANNER_MODEL,
    cwd: options.cwd,
    allowedTools: ['Read', 'Glob', 'Grep', 'Bash', 'Write'],
    permissionMode: 'bypassPermissions',
  });
}
