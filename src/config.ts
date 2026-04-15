import "dotenv/config";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  anthropicApiKey: required("ANTHROPIC_API_KEY"),
  tavilyApiKey: required("TAVILY_API_KEY"),
  defaultModel: optional("CLAUDE_MODEL", "claude-sonnet-4-6"),
  maxIterations: parseInt(optional("MAX_ITERATIONS", "20"), 10),
  maxDepth: parseInt(optional("MAX_AGENT_DEPTH", "3"), 10),
  maxTokens: parseInt(optional("MAX_TOKENS", "8192"), 10),
};
