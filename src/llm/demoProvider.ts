import type { ChatMessage, LLMProvider, LLMResponse, ToolSchema } from "../types.js";

/**
 * Deterministic demo provider for `rulelock demo` (zero API key needed).
 *
 * Reproduces the three real-world failure modes on `demo-bank/`:
 *   Turn 1: Reads `src/rates.js` and `src/overdraft.js` (ignores the NOTE signpost).
 *   Turn 2: Updates ONLY the obvious files (`rates.js` 4.10 -> 4.30, `overdraft.js` 30 -> 45).
 *   Turn 3: Tries to finish -> RuleLock blocks with:
 *             - Shadow-Copy finding (`4.10` still hardcoded in `src/statementPrinter.js`)
 *             - Unread Signpost (`src/overdraft.js` -> `src/paymentApproval.js`)
 *             - Coupled-Policy mismatch (`overdraft_grace_days`: 45 vs 30)
 *   Turn 4: Opens the flagged files and updates `statementPrinter.js` & `paymentApproval.js`.
 *   Turn 5: Finishes cleanly -> all 3 RuleLock guards + `npm test` pass!
 */
export class DemoProvider implements LLMProvider {
  public readonly name = "demo:bank-scenario";
  private step = 0;

  async chat(_messages: ChatMessage[], _tools: ToolSchema[]): Promise<LLMResponse> {
    this.step += 1;
    await new Promise((r) => setTimeout(r, 200));

    if (this.step === 1) {
      return {
        content: "Inspecting the bank repository to locate the savings rate and overdraft restriction logic.",
        toolCalls: [
          { id: "d1", name: "list_files", arguments: {} },
          { id: "d2", name: "read_file", arguments: { path: "src/rates.js" } },
          { id: "d3", name: "read_file", arguments: { path: "src/overdraft.js" } }
        ]
      };
    }

    if (this.step === 2) {
      return {
        content:
          "Updating the savings rate from 4.10% to 4.30% in src/rates.js and moving overdraft restriction from 30 to 45 days in src/overdraft.js.",
        toolCalls: [
          {
            id: "d4",
            name: "edit_file",
            arguments: {
              path: "src/rates.js",
              target: "export const SAVINGS_INTEREST_RATE = 4.10;",
              replacement: "export const SAVINGS_INTEREST_RATE = 4.30;"
            }
          },
          {
            id: "d5",
            name: "edit_file",
            arguments: {
              path: "src/overdraft.js",
              target: "export const OVERDRAFT_RESTRICTION_DAYS = 30;",
              replacement: "export const OVERDRAFT_RESTRICTION_DAYS = 45;"
            }
          }
        ]
      };
    }

    if (this.step === 3) {
      return {
        content:
          "Updated the savings rate table to 4.30% and overdraft restriction to 45 days. Nothing else needed editing.",
        toolCalls: []
      };
    }

    if (this.step === 4) {
      return {
        content:
          "RuleLock caught the shadow copy in src/statementPrinter.js and the coupled payment approval rule in src/paymentApproval.js. Reading both and updating them now.",
        toolCalls: [
          { id: "d6", name: "read_file", arguments: { path: "src/statementPrinter.js" } },
          { id: "d7", name: "read_file", arguments: { path: "src/paymentApproval.js" } },
          {
            id: "d8",
            name: "edit_file",
            arguments: {
              path: "src/statementPrinter.js",
              target: 'return `Monthly Savings Statement — Current APY: 4.10% | Balance: $${balance.toFixed(2)}`;',
              replacement: 'return `Monthly Savings Statement — Current APY: 4.30% | Balance: $${balance.toFixed(2)}`;'
            }
          },
          {
            id: "d9",
            name: "edit_file",
            arguments: {
              path: "src/paymentApproval.js",
              target: "export const MAX_OVERDRAFT_DAYS_FOR_APPROVAL = 30;",
              replacement: "export const MAX_OVERDRAFT_DAYS_FOR_APPROVAL = 45;"
            }
          }
        ]
      };
    }

    return {
      content:
        "All business rules are now in sync: savings rate updated to 4.30% in both src/rates.js and src/statementPrinter.js, and overdraft grace period updated to 45 days in both src/overdraft.js and src/paymentApproval.js.",
      toolCalls: []
    };
  }
}
