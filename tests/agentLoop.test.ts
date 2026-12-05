import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAgentLoop } from "../src/core/agentLoop.js";
import { DemoProvider } from "../src/llm/demoProvider.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("end-to-end RuleLock catches shadow copy, signpost, and coupled policy mismatch before passing", async () => {
  const sandboxSrc = path.resolve(__dirname, "../demo-bank");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rulelock-e2e-"));
  const traceDir = path.join(tempDir, ".rulelock", "traces");
  fs.cpSync(sandboxSrc, tempDir, { recursive: true });

  try {
    const result = await runAgentLoop({
      provider: new DemoProvider(),
      config: {
        workspaceDir: tempDir,
        traceDir,
        task: "Raise the savings interest rate from 4.10% to 4.30% and move the overdraft restriction from day 30 to day 45.",
        verifyCommand: "npm test"
      }
    });

    assert.equal(result.success, true);
    assert.equal(result.stats.shadowCopyBlocks, 1, "Expected Shadow-Copy Scanner to block stale 4.10%");
    assert.equal(result.stats.signpostBlocks, 1, "Expected Signpost Enforcer to block unopened paymentApproval.js");
    assert.equal(result.stats.coupledPolicyBlocks, 1, "Expected Coupled-Policy Gate to block 45 vs 30 mismatch");
    assert.equal(result.stats.verificationsRun, 1, "Expected Verification Contract to run npm test");
    assert.ok(fs.existsSync(result.tracePath), "Expected JSONL trace file to exist");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
