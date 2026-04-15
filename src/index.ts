import * as readline from "readline/promises";
import { stdin as input, stdout as output } from "process";
import { Agent } from "./agent.js";

const BANNER = `
╔══════════════════════════════════════════════════════════╗
║               Claude AI Agent - TypeScript               ║
║                                                          ║
║  Tools: web_search, file_read, file_write,               ║
║         list_directory, execute_code, http_request,      ║
║         spawn_sub_agent                                  ║
║                                                          ║
║  Commands: "exit" to quit, "reset" to clear history      ║
╚══════════════════════════════════════════════════════════╝
`;

async function main() {
  console.log(BANNER);

  let agent: Agent;
  try {
    agent = new Agent();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`\nFailed to initialize agent: ${message}`);
    console.error("Make sure ANTHROPIC_API_KEY and TAVILY_API_KEY are set in your .env file.\n");
    process.exit(1);
  }

  const rl = readline.createInterface({ input, output });

  rl.on("SIGINT", () => {
    console.log("\n\nGoodbye!");
    rl.close();
    process.exit(0);
  });

  while (true) {
    let userInput: string;
    try {
      userInput = await rl.question("\nYou: ");
    } catch {
      // readline closed (e.g. pipe EOF)
      break;
    }

    const trimmed = userInput.trim();
    if (!trimmed) continue;

    if (trimmed.toLowerCase() === "exit" || trimmed.toLowerCase() === "quit") {
      console.log("\nGoodbye!");
      break;
    }

    if (trimmed.toLowerCase() === "reset") {
      agent.clearHistory();
      console.log("[Conversation history cleared]");
      continue;
    }

    if (trimmed.toLowerCase() === "history") {
      const history = agent.getHistory();
      console.log(`\n[${history.length} messages in history]`);
      continue;
    }

    console.log("\nAssistant: ");
    try {
      const result = await agent.run(trimmed);
      // Show token usage summary
      const { usage, iterations } = result;
      const parts = [
        `${iterations} iteration${iterations !== 1 ? "s" : ""}`,
        `in: ${usage.input_tokens}`,
        `out: ${usage.output_tokens}`,
      ];
      if (usage.cache_read_input_tokens > 0) {
        parts.push(`cache_hit: ${usage.cache_read_input_tokens}`);
      }
      if (usage.cache_creation_input_tokens > 0) {
        parts.push(`cache_write: ${usage.cache_creation_input_tokens}`);
      }
      console.log(`\n[${parts.join(" | ")}]`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`\nError: ${message}`);
    }
  }

  rl.close();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
