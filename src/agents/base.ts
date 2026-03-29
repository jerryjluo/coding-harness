/**
 * Base agent runner — wraps the Claude Code SDK to execute agents with
 * progress logging, token tracking, and cost aggregation.
 *
 * All four specialized agents (init, planner, generator, evaluator) delegate
 * to {@link runAgent} with their own prompts, models, and tool restrictions.
 */

import { query, type Options, type SDKMessage, type SDKAssistantMessage, type SDKResultMessage } from '@anthropic-ai/claude-code';
import type { AgentUsage } from '../types.js';

/** Configuration passed to {@link runAgent} for a single agent invocation. */
export interface AgentRunOptions {
  prompt: string;
  systemPrompt: string;
  model: string;
  cwd: string;
  allowedTools?: string[];
  permissionMode?: Options['permissionMode'];
  maxTurns?: number;
  abortController?: AbortController;
}

/** The result of a single agent run, including all messages, usage metrics, and the final text output. */
export interface AgentRunResult {
  /** Full stream of SDK messages (assistant turns, tool calls, result). */
  messages: SDKMessage[];
  /** Aggregated token counts, cost, and timing for this run. */
  usage: AgentUsage;
  /** Text content of the last assistant message, or `null` if the agent produced no text. */
  lastAssistantMessage: string | null;
}

/** Writes a timestamped progress line to stdout for a given agent. */
function logProgress(agentName: string, msg: string) {
  const timestamp = new Date().toISOString().slice(11, 19);
  process.stdout.write(`[${timestamp}] [${agentName}] ${msg}\n`);
}

/**
 * Executes a Claude Code agent via the SDK, streaming messages and collecting metrics.
 *
 * Streams through all SDK messages, logging tool-use events as progress indicators
 * and extracting token/cost data from the final result message. Returns the complete
 * message history, aggregated usage, and the last assistant text for further processing.
 *
 * @param agentName - Identifies which agent is running (used for logging and usage tracking).
 * @param options - Prompt, model, working directory, and tool configuration.
 */
export async function runAgent(
  agentName: 'init' | 'planner' | 'generator' | 'evaluator',
  options: AgentRunOptions,
): Promise<AgentRunResult> {
  const startTime = Date.now();
  const messages: SDKMessage[] = [];
  let lastAssistantMessage: string | null = null;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUSD = 0;

  const queryOptions: Options = {
    model: options.model,
    cwd: options.cwd,
    customSystemPrompt: options.systemPrompt,
    permissionMode: options.permissionMode ?? 'bypassPermissions',
    maxTurns: options.maxTurns,
    abortController: options.abortController,
    pathToClaudeCodeExecutable: process.env.CLAUDE_CODE_PATH ?? 'claude',
  };

  if (options.allowedTools) {
    queryOptions.allowedTools = options.allowedTools;
  }

  const response = query({
    prompt: options.prompt,
    options: queryOptions,
  });

  for await (const message of response) {
    messages.push(message);

    if (message.type === 'assistant') {
      const assistantMsg = message as SDKAssistantMessage;
      const content = assistantMsg.message.content;

      // Extract text for lastAssistantMessage
      const textBlocks = content.filter(
        (block: { type: string }) => block.type === 'text',
      );
      if (textBlocks.length > 0) {
        lastAssistantMessage = textBlocks
          .map((block: { type: string; text?: string }) => block.text ?? '')
          .join('\n');
      }

      // Log tool uses as progress indicators
      for (const block of content) {
        if (block.type === 'tool_use') {
          const toolBlock = block as { type: string; name: string; input?: Record<string, unknown> };
          const toolName = toolBlock.name;
          // Show relevant context for common tools
          if (toolName === 'Read' && toolBlock.input?.file_path) {
            logProgress(agentName, `Reading ${toolBlock.input.file_path}`);
          } else if (toolName === 'Write' && toolBlock.input?.file_path) {
            logProgress(agentName, `Writing ${toolBlock.input.file_path}`);
          } else if (toolName === 'Bash' && toolBlock.input?.command) {
            const cmd = String(toolBlock.input.command);
            logProgress(agentName, `Running: ${cmd.length > 80 ? cmd.slice(0, 80) + '...' : cmd}`);
          } else if (toolName === 'Glob' && toolBlock.input?.pattern) {
            logProgress(agentName, `Searching for ${toolBlock.input.pattern}`);
          } else if (toolName === 'Grep' && toolBlock.input?.pattern) {
            logProgress(agentName, `Grep: ${toolBlock.input.pattern}`);
          } else {
            logProgress(agentName, `${toolName}`);
          }
        }
      }
    }

    if (message.type === 'result') {
      const resultMsg = message as SDKResultMessage;
      // SDK result uses total_cost_usd and modelUsage for token counts
      totalCostUSD = (resultMsg as any).total_cost_usd ?? 0;
      const modelUsage = (resultMsg as any).modelUsage;
      if (modelUsage) {
        for (const model of Object.values(modelUsage) as any[]) {
          totalInputTokens += model.inputTokens ?? 0;
          totalOutputTokens += model.outputTokens ?? 0;
        }
      }
    }
  }

  const durationMs = Date.now() - startTime;

  return {
    messages,
    usage: {
      agent: agentName,
      model: options.model,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      costUSD: totalCostUSD,
      durationMs,
    },
    lastAssistantMessage,
  };
}
