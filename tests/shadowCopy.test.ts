import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Workspace } from "../src/tools/workspace.js";
import { extractValueChanges, scanShadowCopies } from "../src/guards/shadowCopy.js";

test("detects shadow copy of changed interest rate in another file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rl-shadow-"));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/rates.js"), "export const SAVINGS_RATE = 4.30;\n");
    fs.writeFileSync(
      path.join(dir, "src/statement.js"),
      'export const banner = () => "Current APY: 4.10%";\n'
    );

    const ws = new Workspace(dir);
    const changes = extractValueChanges(
      "src/rates.js",
      "export const SAVINGS_RATE = 4.10;\n",
      "export const SAVINGS_RATE = 4.30;\n"
    );
    assert.equal(changes.length, 1);
    assert.equal(changes[0].oldValue, "4.10");
    assert.equal(changes[0].newValue, "4.30");

    const findings = scanShadowCopies(ws, changes);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].file, "src/statement.js");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
