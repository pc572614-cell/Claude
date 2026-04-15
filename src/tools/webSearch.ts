import { tavily } from "@tavily/core";
import { config } from "../config.js";
import type { ToolDefinition, WebSearchInput } from "../types.js";

export const webSearchTool: ToolDefinition = {
  spec: {
    name: "web_search",
    description:
      "Search the web for current information using Tavily. Use this to look up recent events, facts, documentation, or anything requiring up-to-date information.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string",
          description: "The search query",
        },
        max_results: {
          type: "number",
          description: "Maximum number of results to return (1-10). Defaults to 5.",
        },
      },
      required: ["query"],
    },
  },
  async execute(input) {
    const { query, max_results = 5 } = input as unknown as WebSearchInput;
    try {
      const client = tavily({ apiKey: config.tavilyApiKey });
      const response = await client.search(query, { maxResults: max_results });
      if (!response.results || response.results.length === 0) {
        return "No results found for the query.";
      }
      return response.results
        .map(
          (r, i) =>
            `[${i + 1}] ${r.title}\nURL: ${r.url}\n${r.content}`
        )
        .join("\n\n");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return `ERROR: Web search failed: ${message}`;
    }
  },
};
