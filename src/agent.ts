import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";
import { ToolRegistry } from "./toolRegistry.js";
import { webSearchTool } from "./tools/webSearch.js";
import { fileReadTool } from "./tools/fileRead.js";
import { fileWriteTool } from "./tools/fileWrite.js";
import { listDirectoryTool } from "./tools/listDirectory.js";
import { executeCodeTool } from "./tools/executeCode.js";
import { httpRequestTool } from "./tools/httpRequest.js";
import { createSpawnSubAgentTool } from "./tools/spawnSubAgent.js";
import type { AgentOptions, TurnResult } from "./types.js";

const DEFAULT_SYSTEM_PROMPT = `You are a capable AI assistant with access to powerful tools:

- web_search: Search the internet for current, up-to-date information
- file_read: Read files from the local filesystem
- file_write: Write files to the local filesystem
- list_directory: List directory contents with file sizes
- execute_code: Run shell commands and capture output (stdout + stderr)
- http_request: Make HTTP requests to external APIs and services
- spawn_sub_agent: Delegate complex subtasks to a specialized child agent

Guidelines:
1. Use tools proactively when you need information or need to take action.
2. For multi-step or parallel research tasks, consider using spawn_sub_agent to delegate focused subtasks.
3. After using tools, synthesize results clearly and concisely.
4. When writing files or running commands, confirm what you did.
5. For code execution, show the command you ran and explain the output.
6. Be concise but thorough. Use structured output (lists, tables, code blocks) for complex data.
7. If a tool returns an error, explain what went wrong and try an alternative approach.

Today's date: ${new Date().toISOString().split("T")[0]}
`;

export class Agent {
  private client: Anthropic;
  private registry: ToolRegistry;
  private history: Anthropic.MessageParam[];
  private opts: Required<AgentOptions>;
  private systemBlocks: Anthropic.TextBlockParam[];

  constructor(options: AgentOptions = {}) {
    this.opts = {
      model: options.model ?? config.defaultModel,
      systemPrompt: options.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
      initialHistory: options.initialHistory ?? [],
      maxIterations: options.maxIterations ?? config.maxIterations,
      depth: options.depth ?? 0,
      maxDepth: options.maxDepth ?? config.maxDepth,
      maxTokens: options.maxTokens ?? config.maxTokens,
      stream: options.stream ?? true,
    };

    this.client = new Anthropic({ apiKey: config.anthropicApiKey });
    this.history = [...this.opts.initialHistory];

    // System prompt with prompt caching — built once per Agent instance
    this.systemBlocks = [
      {
        type: "text",
        text: this.opts.systemPrompt,
        cache_control: { type: "ephemeral" },
      },
    ];

    this.registry = new ToolRegistry();
    this.registry.register(webSearchTool);
    this.registry.register(fileReadTool);
    this.registry.register(fileWriteTool);
    this.registry.register(listDirectoryTool);
    this.registry.register(executeCodeTool);
    this.registry.register(httpRequestTool);
    // Sub-agent tool gets a factory so it can instantiate new Agents without circular imports
    this.registry.register(
      createSpawnSubAgentTool(
        (opts) => new Agent({ ...this.opts, ...opts }),
        this.opts.depth,
        this.opts.maxDepth
      )
    );
  }

  /**
   * Process a single user turn through the full agentic loop.
   * Appends to conversation history, enabling multi-turn memory.
   */
  async run(userMessage: string): Promise<TurnResult> {
    this.history.push({ role: "user", content: userMessage });

    let iterations = 0;
    const usage = {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    };

    while (iterations < this.opts.maxIterations) {
      iterations++;

      const message = await this.callClaude();

      // Accumulate token usage
      usage.input_tokens += message.usage.input_tokens;
      usage.output_tokens += message.usage.output_tokens;
      usage.cache_read_input_tokens += message.usage.cache_read_input_tokens ?? 0;
      usage.cache_creation_input_tokens += message.usage.cache_creation_input_tokens ?? 0;

      // Add assistant response to history
      this.history.push({ role: "assistant", content: message.content });

      // Finished — Claude produced a final response
      if (message.stop_reason === "end_turn") {
        const text = extractText(message.content);
        return { text, history: this.history, iterations, usage };
      }

      // Unexpected stop (max_tokens, stop_sequence, etc.)
      if (message.stop_reason !== "tool_use") {
        const text = extractText(message.content);
        return {
          text: text
            ? `[stopped: ${message.stop_reason}]\n${text}`
            : `[stopped: ${message.stop_reason}]`,
          history: this.history,
          iterations,
          usage,
        };
      }

      // Execute all tool calls — in parallel
      const toolUseBlocks = message.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
      );

      if (this.opts.stream && toolUseBlocks.length > 0) {
        process.stdout.write(
          `\n[calling ${toolUseBlocks.map((b) => b.name).join(", ")}...]\n`
        );
      }

      const toolResults = await Promise.all(
        toolUseBlocks.map(async (block) => {
          const result = await this.registry.dispatch(
            block.name,
            block.input as Record<string, unknown>
          );
          const toolResult: Anthropic.ToolResultBlockParam = {
            type: "tool_result",
            tool_use_id: block.id,
            content: result,
          };
          return toolResult;
        })
      );

      // Feed tool results back as a user turn
      this.history.push({ role: "user", content: toolResults });
    }

    return {
      text: `[max iterations (${this.opts.maxIterations}) reached without a final answer]`,
      history: this.history,
      iterations,
      usage,
    };
  }

  /** Reset conversation history while keeping tools and configuration */
  clearHistory(): void {
    this.history = [];
  }

  /** Return a copy of the current conversation history */
  getHistory(): Anthropic.MessageParam[] {
    return [...this.history];
  }

  private async callClaude(): Promise<Anthropic.Message> {
    if (this.opts.stream) {
      return this.callWithStream();
    }
    return this.client.messages.create({
      model: this.opts.model,
      max_tokens: this.opts.maxTokens,
      system: this.systemBlocks,
      messages: this.history,
      tools: this.registry.getSpecs(),
    });
  }

  /** Stream response tokens to stdout and return the final Message */
  private async callWithStream(): Promise<Anthropic.Message> {
    const stream = this.client.messages.stream({
      model: this.opts.model,
      max_tokens: this.opts.maxTokens,
      system: this.systemBlocks,
      messages: this.history,
      tools: this.registry.getSpecs(),
    });

    stream.on("text", (delta) => process.stdout.write(delta));

    const finalMessage = await stream.finalMessage();
    const hasText = finalMessage.content.some((b) => b.type === "text");
    if (hasText) process.stdout.write("\n");

    return finalMessage;
  }
}

function extractText(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}
