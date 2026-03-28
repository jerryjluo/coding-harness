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

function logProgress(agentName: string, msg: string) {
  const timestamp = new Date().toISOString().slice(11, 19);
  process.stdout.write(`[${timestamp}] [${agentName}] ${msg}\n`);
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
