import type Anthropic from "@anthropic-ai/sdk";
import type { ToolDefinition } from "./types.js";

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    this.tools.set(tool.spec.name, tool);
  }

  /**
   * Returns Anthropic-compatible tool specs.
   * Applies cache_control to the last tool so all tool definitions are cached.
   */
  getSpecs(): Anthropic.Tool[] {
    const entries = Array.from(this.tools.values());
    return entries.map((t, i) => {
      if (i === entries.length - 1) {
        return {
          ...t.spec,
          cache_control: { type: "ephemeral" as const },
        };
      }
      return t.spec;
    });
  }

  /**
   * Dispatch a tool call by name. Always returns a string.
   * Catches any thrown errors and returns them as error strings.
   */
  async dispatch(
    name: string,
    input: Record<string, unknown>
  ): Promise<string> {
    const tool = this.tools.get(name);
    if (!tool) {
      return `ERROR: Unknown tool "${name}". Available tools: ${Array.from(this.tools.keys()).join(", ")}`;
    }
    try {
      return await tool.execute(input);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return `ERROR: Tool "${name}" threw an unexpected error: ${message}`;
    }
  }
}
