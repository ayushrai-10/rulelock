import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import type { ToolExecutionResult, ToolSchema } from "../types.js";
import { Workspace } from "./workspace.js";

const BLOCKED_SHELL = [
  /\brm\s+-[a-z]*r[a-z]*f\b|\brm\s+-rf\b/i,
  /\bgit\s+push\s+.*(--force|-f)\b/i,
  /\b(curl|wget)\b.*\|\s*(sh|bash|zsh)\b/i,
  /\bsudo\b/i
];

export const TOOL_SCHEMAS: ToolSchema[] = [
  {
    name: "list_files",
    description: "List files in the workspace directory.",
    parameters: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Relative directory path (default '.')" }
      },
      required: []
    }
  },
  {
    name: "read_file",
    description: "Read a file from the workspace with line numbers.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace-relative file path" }
      },
      required: ["path"]
    }
  },
  {
    name: "edit_file",
    description: "Replace an exact target string in an existing file.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace-relative file path" },
        target: { type: "string", description: "Exact substring to replace" },
        replacement: { type: "string", description: "Replacement text" }
      },
      required: ["path", "target", "replacement"]
    }
  },
  {
    name: "write_file",
    description: "Create or overwrite a file inside the workspace.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace-relative file path" },
        content: { type: "string", description: "Full file contents" }
      },
      required: ["path", "content"]
    }
  },
  {
    name: "run_shell",
    description: "Run a shell command inside the workspace (15s timeout).",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "Shell command to run" }
      },
      required: ["command"]
    }
  }
];

export function executeTool(
  name: string,
  args: Record<string, unknown>,
  workspace: Workspace
): ToolExecutionResult {
  try {
    switch (name) {
      case "list_files": {
        const relDir = typeof args.dir === "string" && args.dir.trim() ? args.dir : ".";
        const files = workspace.listAllFiles(relDir);
        return { ok: true, output: files.join("\n") || "(empty directory)" };
      }

      case "read_file": {
        const relPath = String(args.path ?? "");
        const absPath = workspace.resolveSafe(relPath);
        if (!fs.existsSync(absPath)) {
          return { ok: false, output: `File not found: ${relPath}` };
        }
        const raw = fs.readFileSync(absPath, "utf8");
        const numbered = raw
          .split("\n")
          .map((line, idx) => `${String(idx + 1).padStart(4, " ")} | ${line}`)
          .join("\n");
        return {
          ok: true,
          output: numbered,
          readFile: workspace.toRelative(absPath),
          rawContent: raw
        };
      }

      case "edit_file": {
        const relPath = String(args.path ?? "");
        const target = String(args.target ?? "");
        const replacement = String(args.replacement ?? "");
        const absPath = workspace.resolveSafe(relPath);
        if (!fs.existsSync(absPath)) {
          return { ok: false, output: `Cannot edit missing file: ${relPath}` };
        }
        const before = fs.readFileSync(absPath, "utf8");
        if (!before.includes(target)) {
          return {
            ok: false,
            output: `Target string not found in ${relPath}. Re-read the file and pass an exact match.`
          };
        }
        const after = before.replace(target, replacement);
        fs.writeFileSync(absPath, after, "utf8");
        return {
          ok: true,
          output: `Edited ${relPath}`,
          modifiedFile: workspace.toRelative(absPath),
          beforeContent: before,
          afterContent: after
        };
      }

      case "write_file": {
        const relPath = String(args.path ?? "");
        const content = String(args.content ?? "");
        const absPath = workspace.resolveSafe(relPath);
        const before = fs.existsSync(absPath) ? fs.readFileSync(absPath, "utf8") : "";
        fs.mkdirSync(path.dirname(absPath), { recursive: true });
        fs.writeFileSync(absPath, content, "utf8");
        return {
          ok: true,
          output: `Wrote ${relPath} (${content.length} chars)`,
          modifiedFile: workspace.toRelative(absPath),
          beforeContent: before,
          afterContent: content
        };
      }

      case "run_shell": {
        const command = String(args.command ?? "").trim();
        for (const pattern of BLOCKED_SHELL) {
          if (pattern.test(command)) {
            return { ok: false, output: `[SAFETY BLOCK] Dangerous command blocked: ${command}`, exitCode: 126 };
          }
        }
        const childEnv = { ...process.env };
        delete childEnv.NODE_TEST_CONTEXT;
        try {
          const stdout = execSync(command, {
            cwd: workspace.rootDir,
            env: childEnv,
            encoding: "utf8",
            timeout: 15_000,
            stdio: ["ignore", "pipe", "pipe"]
          });
          return { ok: true, output: stdout || "(no output)", exitCode: 0 };
        } catch (err: unknown) {
          const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
          const combined = [e.stdout, e.stderr, e.message].filter(Boolean).join("\n").trim();
          return {
            ok: false,
            output: combined || "Command failed",
            exitCode: typeof e.status === "number" ? e.status : 1
          };
        }
      }

      default:
        return { ok: false, output: `Unknown tool: ${name}` };
    }
  } catch (err: unknown) {
    return { ok: false, output: `Tool error (${name}): ${err instanceof Error ? err.message : String(err)}` };
  }
}
