import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Workspace } from "../src/tools/workspace.js";
import { SignpostTracker } from "../src/guards/signpost.js";

test("flags cross-file NOTE signpost until referenced file is opened", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rl-signpost-"));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    const overdraftCode = "// NOTE: see src/paymentApproval.js\nexport const DAYS = 30;\n";
    const approvalCode = "export const MAX_DAYS = 30;\n";
    fs.writeFileSync(path.join(dir, "src/overdraft.js"), overdraftCode);
    fs.writeFileSync(path.join(dir, "src/paymentApproval.js"), approvalCode);

    const ws = new Workspace(dir);
    const tracker = new SignpostTracker();

    const discovered = tracker.recordFileRead("src/overdraft.js", overdraftCode, ws);
    assert.equal(discovered.length, 1);
    assert.equal(discovered[0].targetFile, "src/paymentApproval.js");
    assert.equal(tracker.getUnopenedSignposts().length, 1);

    tracker.recordFileRead("src/paymentApproval.js", approvalCode, ws);
    assert.equal(tracker.getUnopenedSignposts().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
