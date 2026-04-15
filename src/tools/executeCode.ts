import { spawn } from "child_process";
import type { ToolDefinition, ExecuteCodeInput } from "../types.js";

const MAX_TIMEOUT_MS = 120_000;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_CHARS = 10_000;

export const executeCodeTool: ToolDefinition = {
  spec: {
    name: "execute_code",
    description:
      "Execute a shell command and capture its output. Returns exit code, stdout, and stderr. Use this to run scripts, inspect the environment, or perform system operations.",
    input_schema: {
      type: "object" as const,
      properties: {
        command: {
          type: "string",
          description: "The executable to run (e.g. 'python3', 'node', 'ls')",
        },
        args: {
          type: "array",
          items: { type: "string" },
          description: "Arguments to pass to the command",
        },
        cwd: {
          type: "string",
          description: "Working directory for the command (defaults to current directory)",
        },
        timeout_ms: {
          type: "number",
          description: `Timeout in milliseconds. Defaults to ${DEFAULT_TIMEOUT_MS}, max ${MAX_TIMEOUT_MS}.`,
        },
      },
      required: ["command"],
    },
  },
  async execute(input) {
    const { command, args = [], cwd, timeout_ms } = input as unknown as ExecuteCodeInput;
    const timeout = Math.min(timeout_ms ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS);

    return new Promise<string>((resolve) => {
      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const child = spawn(command, args, {
        cwd: cwd ?? process.cwd(),
        stdio: ["ignore", "pipe", "pipe"],
      });

      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeout);

      child.on("close", (code) => {
        clearTimeout(timer);
        const exitCode = timedOut ? "TIMEOUT" : String(code ?? "null");
        const truncate = (s: string) =>
          s.length > MAX_OUTPUT_CHARS
            ? s.slice(0, MAX_OUTPUT_CHARS) + `\n... (truncated, ${s.length} total chars)`
            : s;
        resolve(
          [
            `exit_code: ${exitCode}`,
            `stdout: ${truncate(stdout) || "(empty)"}`,
            `stderr: ${truncate(stderr) || "(empty)"}`,
          ].join("\n")
        );
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        resolve(`ERROR: Failed to spawn process: ${err.message}`);
      });
    });
  },
};
