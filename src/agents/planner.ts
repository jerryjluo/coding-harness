/**
 * Planner agent — explores the codebase and produces planning artifacts.
 *
 * Given a feature description (or a prompt to ask), the planner autonomously reads
 * the codebase, then writes three artifacts to the handoff directory:
 * - `feature-contract.md` — Requirements and acceptance criteria
 * - `design-doc.md` — Architecture and data flow
 * - `behavioral-spec.md` — Testable Given/When/Then scenarios
 *
 * The planner is restricted to read-only tools plus `Write` and `Bash`.
 */

import { readFile } from 'node:fs/promises';
import { runAgent, type AgentRunResult } from './base.js';
import { getPlannerSystemPrompt } from '../prompts/planner.js';
import { DEFAULTS } from '../types.js';

/** Options for running the planner agent. */
export interface PlannerAgentOptions {
  /** Path to the project's `project.md` config file. */
  projectConfigPath: string;
  /** Directory where the planner writes its artifacts. */
  handoffDir: string;
  /** Working directory for the agent (typically the project root). */
  cwd: string;
  /** Natural-language description of the feature to plan. If omitted, the agent must ask. */
  featureDescription?: string;
  abortController?: AbortController;
}

/**
 * Runs the planner agent to generate feature planning artifacts.
 * Reads the project config, injects it into the system prompt, and writes
 * contract, design doc, and behavioral spec to the handoff directory.
 */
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
