import { writeFile, mkdir } from "fs/promises";
import { dirname } from "path";
import type { ToolDefinition, FileWriteInput } from "../types.js";

export const fileWriteTool: ToolDefinition = {
  spec: {
    name: "file_write",
    description:
      "Write content to a file on the local filesystem. Creates parent directories if they don't exist. Overwrites existing files.",
    input_schema: {
      type: "object" as const,
      properties: {
        path: {
          type: "string",
          description: "Absolute or relative path to the file to write",
        },
        content: {
          type: "string",
          description: "The content to write to the file",
        },
      },
      required: ["path", "content"],
    },
  },
  async execute(input) {
    const { path, content } = input as unknown as FileWriteInput;
    try {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, "utf-8");
      const bytes = Buffer.byteLength(content, "utf-8");
      return `OK: wrote ${bytes} bytes to ${path}`;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return `ERROR: ${message}`;
    }
  },
};
