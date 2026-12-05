import { execSync } from "node:child_process";
import type { VerificationResult } from "../types.js";

export function runVerification(command: string, workspaceDir: string): VerificationResult {
  const startedAt = Date.now();
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;

  try {
    const stdout = execSync(command, {
      cwd: workspaceDir,
      env: childEnv,
      encoding: "utf8",
      timeout: 30_000,
      stdio: ["ignore", "pipe", "pipe"]
    });
    return {
      passed: true,
      command,
      exitCode: 0,
      output: stdout.trim() || "Verification passed with exit code 0.",
      durationMs: Date.now() - startedAt
    };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
    const output = [e.stdout, e.stderr, e.message].filter(Boolean).join("\n").trim();
    return {
      passed: false,
      command,
      exitCode: typeof e.status === "number" ? e.status : 1,
      output: output || "Verification failed.",
      durationMs: Date.now() - startedAt
    };
  }
}
