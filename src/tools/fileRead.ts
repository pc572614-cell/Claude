import { readFile } from "fs/promises";
import type { ToolDefinition, FileReadInput } from "../types.js";

export const fileReadTool: ToolDefinition = {
  spec: {
    name: "file_read",
    description:
      "Read the contents of a file on the local filesystem. Returns the file content as text.",
    input_schema: {
      type: "object" as const,
      properties: {
        path: {
          type: "string",
          description: "Absolute or relative path to the file to read",
        },
      },
      required: ["path"],
    },
  },
  async execute(input) {
    const { path } = input as unknown as FileReadInput;
    try {
      const content = await readFile(path, "utf-8");
      return content;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return `ERROR: ${message}`;
    }
  },
};
