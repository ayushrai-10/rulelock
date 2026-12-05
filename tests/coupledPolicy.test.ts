import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Workspace } from "../src/tools/workspace.js";
import { checkCoupledPolicies, loadRuleGraph } from "../src/guards/coupledPolicy.js";

test("detects mismatch when only one side of a coupled policy is updated", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rl-coupled-"));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".rulegraph.json"),
      JSON.stringify({
        rules: [
          {
            id: "overdraft_grace_days",
            name: "Overdraft Grace Period",
            description: "Keep restriction and approval cutoff in sync.",
            keywords: ["overdraft"],
            locations: [
              { file: "src/overdraft.js", description: "Restriction", valuePattern: "DAYS\\s*=\\s*(\\d+)" },
              { file: "src/approval.js", description: "Approval", valuePattern: "MAX_DAYS\\s*=\\s*(\\d+)" }
            ]
          }
        ]
      })
    );
    fs.writeFileSync(path.join(dir, "src/overdraft.js"), "export const DAYS = 45;\n");
    fs.writeFileSync(path.join(dir, "src/approval.js"), "export const MAX_DAYS = 30;\n");

    const ws = new Workspace(dir);
    const graph = loadRuleGraph(ws);
    const mismatches = checkCoupledPolicies(graph, ws);
    assert.equal(mismatches.length, 1);
    assert.equal(mismatches[0].ruleId, "overdraft_grace_days");

    fs.writeFileSync(path.join(dir, "src/approval.js"), "export const MAX_DAYS = 45;\n");
    assert.equal(checkCoupledPolicies(graph, ws).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
