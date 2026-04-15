import { readdir, stat } from "fs/promises";
import { join } from "path";
import type { ToolDefinition, ListDirInput } from "../types.js";

export const listDirectoryTool: ToolDefinition = {
  spec: {
    name: "list_directory",
    description:
      "List the contents of a directory, showing files and subdirectories with their types and sizes.",
    input_schema: {
      type: "object" as const,
      properties: {
        path: {
          type: "string",
          description: "Absolute or relative path to the directory to list",
        },
      },
      required: ["path"],
    },
  },
  async execute(input) {
    const { path } = input as unknown as ListDirInput;
    try {
      const entries = await readdir(path, { withFileTypes: true });
      if (entries.length === 0) {
        return `Directory ${path} is empty.`;
      }
      const lines: string[] = [`Contents of ${path}:`, ""];
      for (const entry of entries) {
        if (entry.isDirectory()) {
          lines.push(`  [DIR]  ${entry.name}/`);
        } else if (entry.isFile()) {
          try {
            const stats = await stat(join(path, entry.name));
            const size = formatBytes(stats.size);
            lines.push(`  [FILE] ${entry.name} (${size})`);
          } catch {
            lines.push(`  [FILE] ${entry.name}`);
          }
        } else if (entry.isSymbolicLink()) {
          lines.push(`  [LINK] ${entry.name}`);
        }
      }
      return lines.join("\n");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return `ERROR: ${message}`;
    }
  },
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
