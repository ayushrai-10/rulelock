import type { CoupledPolicyMismatch, CoupledRule, RuleGraph } from "../types.js";
import { Workspace } from "../tools/workspace.js";

/**
 * Loads `.rulegraph.json` from the workspace root if present.
 */
export function loadRuleGraph(workspace: Workspace): RuleGraph | null {
  const raw = workspace.readText(".rulegraph.json");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RuleGraph;
    if (!Array.isArray(parsed.rules)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Matches the user's task against the Business Rule Graph and produces a
 * Pre-Edit Spec telling the agent which files/policies are coupled before it writes a line.
 */
export function buildPreEditSpec(graph: RuleGraph | null, task: string): {
  matchedRules: CoupledRule[];
  specText: string | null;
} {
  if (!graph || graph.rules.length === 0) {
    return { matchedRules: [], specText: null };
  }

  const lowerTask = task.toLowerCase();
  const matched = graph.rules.filter((rule) =>
    rule.keywords.some((kw) => lowerTask.includes(kw.toLowerCase()))
  );

  if (matched.length === 0) {
    return { matchedRules: [], specText: null };
  }

  const sections = matched.map((r) => {
    const locs = r.locations.map((l) => `  - ${l.file}: ${l.description}`).join("\n");
    return `* Rule "${r.name}" (${r.id}): ${r.description}\n${locs}`;
  });

  const specText = [
    "[RULELOCK PRE-EDIT SPEC]",
    "The following coupled business rules in `.rulegraph.json` relate to this request and MUST stay in sync:",
    ...sections
  ].join("\n");

  return { matchedRules: matched, specText };
}

/**
 * Post-Edit Consistency Gate:
 * Extracts the current policy value from every location of each coupled rule.
 * If two coupled files disagree (e.g. overdraft.js = 45, paymentApproval.js = 30), blocks exit.
 */
export function checkCoupledPolicies(
  graph: RuleGraph | null,
  workspace: Workspace
): CoupledPolicyMismatch[] {
  if (!graph || graph.rules.length === 0) return [];

  const mismatches: CoupledPolicyMismatch[] = [];

  for (const rule of graph.rules) {
    const valuesByFile = rule.locations.map((loc) => {
      const content = workspace.readText(loc.file);
      if (!content) {
        return { file: loc.file, description: loc.description, value: null };
      }
      const match = content.match(new RegExp(loc.valuePattern));
      return {
        file: loc.file,
        description: loc.description,
        value: match && match[1] ? match[1].trim() : null
      };
    });

    const distinctValues = new Set(
      valuesByFile.map((v) => v.value).filter((v): v is string => v !== null)
    );

    if (distinctValues.size > 1) {
      mismatches.push({
        ruleId: rule.id,
        ruleName: rule.name,
        valuesByFile
      });
    }
  }

  return mismatches;
}

export function formatCoupledPolicyFeedback(mismatches: CoupledPolicyMismatch[]): string {
  const lines = mismatches.map((m) => {
    const details = m.valuesByFile
      .map((v) => `    - ${v.file} (${v.description}): \`${v.value ?? "missing"}\``)
      .join("\n");
    return `- Coupled rule "${m.ruleName}" (${m.ruleId}) is out of sync:\n${details}`;
  });

  return [
    "[RULELOCK COUPLED-POLICY BLOCK]",
    "Linked business policies are currently out of sync across files:",
    ...lines,
    "Update all coupled locations so they enforce the same policy value."
  ].join("\n");
}
