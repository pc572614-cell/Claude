import type { ToolDefinition, AgentOptions, SpawnSubAgentInput } from "../types.js";

/** Factory that creates the spawn_sub_agent tool for a given agent instance. */
export function createSpawnSubAgentTool(
  agentFactory: (opts: AgentOptions) => { run: (msg: string) => Promise<{ text: string }> },
  currentDepth: number,
  maxDepth: number
): ToolDefinition {
  return {
    spec: {
      name: "spawn_sub_agent",
      description:
        "Spawn a focused child AI agent to handle a specific subtask. The sub-agent has access to all tools and runs its own agentic loop. Returns the sub-agent's final answer as a string. Use this to parallelize work or delegate complex subtasks.",
      input_schema: {
        type: "object" as const,
        properties: {
          goal: {
            type: "string",
            description: "The specific goal or task for the sub-agent to accomplish",
          },
          context: {
            type: "string",
            description: "Optional background context or constraints for the sub-agent",
          },
        },
        required: ["goal"],
      },
    },
    async execute(input) {
      const { goal, context } = input as unknown as SpawnSubAgentInput;
      if (currentDepth >= maxDepth) {
        return `ERROR: Maximum sub-agent depth (${maxDepth}) reached. You must handle this task directly without spawning another agent.`;
      }
      const systemPrompt = context
        ? `You are a focused sub-agent. Your job is to complete a specific task delegated to you by an orchestrator agent.\n\nContext provided by the orchestrator:\n${context}\n\nComplete your assigned goal thoroughly and return a clear, concise result.`
        : `You are a focused sub-agent. Your job is to complete a specific task delegated to you by an orchestrator agent. Complete your assigned goal thoroughly and return a clear, concise result.`;

      const subAgent = agentFactory({
        depth: currentDepth + 1,
        maxDepth,
        systemPrompt,
        stream: false, // sub-agents run silently
      });

      try {
        const result = await subAgent.run(goal);
        return result.text;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return `ERROR: Sub-agent failed: ${message}`;
      }
    },
  };
}
