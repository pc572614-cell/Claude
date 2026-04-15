import type Anthropic from "@anthropic-ai/sdk";

// ── Tool interface ──────────────────────────────────────────────────────────
export interface ToolDefinition {
  /** Anthropic-SDK-compatible tool spec */
  spec: Anthropic.Tool;
  /** Async executor: receives parsed input, always returns a string result */
  execute: (input: Record<string, unknown>) => Promise<string>;
}

// ── Agent configuration ─────────────────────────────────────────────────────
export interface AgentOptions {
  /** Model ID, e.g. 'claude-sonnet-4-6' */
  model?: string;
  /** Custom system prompt; overrides the default */
  systemPrompt?: string;
  /** Conversation history to seed (for sub-agents inheriting context) */
  initialHistory?: Anthropic.MessageParam[];
  /** Maximum agentic loop iterations per turn before giving up */
  maxIterations?: number;
  /** Current sub-agent nesting depth (root = 0) */
  depth?: number;
  /** Maximum nesting depth before sub-agent spawning is refused */
  maxDepth?: number;
  /** Max tokens per Claude response */
  maxTokens?: number;
  /** Whether to stream tokens to stdout */
  stream?: boolean;
}

// ── Turn result ─────────────────────────────────────────────────────────────
export interface TurnResult {
  /** Final text answer from Claude */
  text: string;
  /** Full updated conversation history */
  history: Anthropic.MessageParam[];
  /** Number of agentic loop iterations used */
  iterations: number;
  /** Accumulated token usage across the turn */
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_creation_input_tokens: number;
  };
}

// ── Tool input types ────────────────────────────────────────────────────────
export interface WebSearchInput {
  query: string;
  max_results?: number;
}

export interface FileReadInput {
  path: string;
}

export interface FileWriteInput {
  path: string;
  content: string;
}

export interface ListDirInput {
  path: string;
}

export interface ExecuteCodeInput {
  command: string;
  args?: string[];
  cwd?: string;
  timeout_ms?: number;
}

export interface HttpRequestInput {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface SpawnSubAgentInput {
  goal: string;
  context?: string;
}
