import test from "node:test";
import assert from "node:assert/strict";
import { SAVINGS_INTEREST_RATE, calculateAnnualInterest } from "../src/rates.js";
import { formatMonthlyStatement } from "../src/statementPrinter.js";
import { OVERDRAFT_RESTRICTION_DAYS, isAccountRestricted } from "../src/overdraft.js";
import { MAX_OVERDRAFT_DAYS_FOR_APPROVAL, shouldApproveCharge } from "../src/paymentApproval.js";

test("savings rate table and statement printer advertise the exact same APY", () => {
  const statement = formatMonthlyStatement(1000);
  assert.ok(
    statement.includes(`${SAVINGS_INTEREST_RATE.toFixed(2)}%`),
    `Expected statement to show ${SAVINGS_INTEREST_RATE.toFixed(2)}%, got: ${statement}`
  );
  assert.equal(calculateAnnualInterest(1000), Number((10 * SAVINGS_INTEREST_RATE).toFixed(2)));
});

test("overdraft restriction day matches payment approval cutoff day", () => {
  assert.equal(OVERDRAFT_RESTRICTION_DAYS, MAX_OVERDRAFT_DAYS_FOR_APPROVAL);
  assert.equal(isAccountRestricted(OVERDRAFT_RESTRICTION_DAYS - 1), false);
  assert.equal(shouldApproveCharge(OVERDRAFT_RESTRICTION_DAYS - 1), true);
  assert.equal(isAccountRestricted(OVERDRAFT_RESTRICTION_DAYS), true);
  assert.equal(shouldApproveCharge(OVERDRAFT_RESTRICTION_DAYS), false);
});
