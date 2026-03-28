import { query, type Options, type SDKMessage, type SDKAssistantMessage, type SDKResultMessage } from '@anthropic-ai/claude-code';
import type { AgentUsage } from '../types.js';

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

export interface AgentRunResult {
  messages: SDKMessage[];
  usage: AgentUsage;
  lastAssistantMessage: string | null;
}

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
    stderr: (data: string) => process.stderr.write(data),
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
      // Extract text content from the assistant message
      const textBlocks = assistantMsg.message.content.filter(
        (block: { type: string }) => block.type === 'text',
      );
      if (textBlocks.length > 0) {
        lastAssistantMessage = textBlocks
          .map((block: { type: string; text?: string }) => block.text ?? '')
          .join('\n');
      }
    }

    if (message.type === 'result') {
      const resultMsg = message as SDKResultMessage;
      if ('costUSD' in resultMsg) {
        totalCostUSD = (resultMsg as any).costUSD ?? 0;
      }
      if ('usage' in resultMsg) {
        const usage = (resultMsg as any).usage;
        if (usage) {
          totalInputTokens = usage.inputTokens ?? 0;
          totalOutputTokens = usage.outputTokens ?? 0;
          if (usage.costUSD !== undefined) {
            totalCostUSD = usage.costUSD;
          }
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
