#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAgentLoop } from "./core/agentLoop.js";
import { createProvider } from "./llm/provider.js";
import { startUIServer } from "./ui/server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseFlags(argv: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return flags;
}

function printHelp(): void {
  console.log(`
rulelock — Business-Rule Consistency Harness for Coding Agents

Commands:
  rulelock demo                           Run zero-key bank demo (Shadow-Copy + Signpost + Coupled-Policy)
  rulelock ui [--port 4310]               Start the real-time Web Trace UI with one-click Live Demo
  rulelock run --task "<request>" [opts]  Run RuleLock against a real workspace

Options for \`run\`:
  --dir <path>         Target workspace directory (default: current directory)
  --verify "<cmd>"     Verification command that must exit 0 (e.g. "npm test")
  --provider <name>    openai | gemini | openrouter | demo
  --model <name>       Model ID override
  --max-turns <n>      Maximum turns (default: 20)
`);
}

function formatEvent(label: string, detail: string): void {
  const colors: Record<string, string> = {
    START: "\x1b[36m",
    "PRE-EDIT SPEC": "\x1b[35m",
    TOOL: "\x1b[34m",
    "SIGNPOST FOUND": "\x1b[33m",
    "SHADOW-COPY BLOCK": "\x1b[31m",
    "SIGNPOST BLOCK": "\x1b[33m",
    "COUPLED-POLICY BLOCK": "\x1b[31m",
    "VERIFY PASS": "\x1b[32m",
    "VERIFY FAIL": "\x1b[31m",
    DONE: "\x1b[32m",
    FAILED: "\x1b[31m"
  };
  const c = colors[label] ?? "\x1b[37m";
  console.log(`${c}[${label}]\x1b[0m ${detail}`);
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  const defaultTraceDir = path.resolve(process.cwd(), ".rulelock", "traces");

  if (!command || command === "help" || flags.help) {
    printHelp();
    return;
  }

  if (command === "ui") {
    const port = Number(flags.port ?? 4310);
    const { url } = startUIServer({ port, traceDir: defaultTraceDir });
    console.log(`\n  RuleLock Trace UI running at ${url}`);
    console.log(`  Open in your browser and click "Run Live Demo" to watch all 3 guards trigger.\n`);
    return;
  }

  if (command === "demo") {
    const sandboxSrc = path.resolve(__dirname, "../demo-bank");
    const tempWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), "rulelock-bank-"));
    fs.cpSync(sandboxSrc, tempWorkspace, { recursive: true });

    console.log("\n=== RuleLock Bank Demo (zero API key required) ===\n");
    try {
      const provider = createProvider({ provider: "demo" });
      const result = await runAgentLoop({
        provider,
        onEvent: formatEvent,
        config: {
          workspaceDir: tempWorkspace,
          traceDir: defaultTraceDir,
          task: "Raise the savings interest rate from 4.10% to 4.30% and move the overdraft restriction from day 30 to day 45.",
          verifyCommand: "npm test"
        }
      });

      console.log("\n=== Run Summary ===");
      console.log(JSON.stringify({ success: result.success, turns: result.turns, stats: result.stats, tracePath: result.tracePath }, null, 2));
    } finally {
      fs.rmSync(tempWorkspace, { recursive: true, force: true });
    }
    return;
  }

  if (command === "run") {
    const task = typeof flags.task === "string" ? flags.task : "";
    if (!task) {
      console.error("Error: --task is required for `rulelock run`.");
      process.exit(1);
    }

    const workspaceDir = path.resolve(typeof flags.dir === "string" ? flags.dir : process.cwd());
    const provider = createProvider({
      provider: typeof flags.provider === "string" ? (flags.provider as "openai" | "gemini" | "openrouter" | "demo") : undefined,
      model: typeof flags.model === "string" ? flags.model : undefined
    });

    const result = await runAgentLoop({
      provider,
      onEvent: formatEvent,
      config: {
        workspaceDir,
        traceDir: defaultTraceDir,
        task,
        verifyCommand: typeof flags.verify === "string" ? flags.verify : undefined,
        maxTurns: flags["max-turns"] ? Number(flags["max-turns"]) : 20
      }
    });

    console.log("\n=== Run Summary ===");
    console.log(JSON.stringify({ success: result.success, turns: result.turns, stats: result.stats, tracePath: result.tracePath }, null, 2));
    process.exit(result.success ? 0 : 1);
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
