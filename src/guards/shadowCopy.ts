import type { ShadowCopyFinding, ValueChange } from "../types.js";
import { Workspace } from "../tools/workspace.js";

const STOP_WORDS = new Set([
  "const", "let", "var", "export", "return", "function", "import", "from", "default",
  "true", "false", "null", "undefined", "class", "public", "private", "static", "number", "string"
]);

const SKIP_FILE_PATTERN = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[jt]sx?$|\.rulegraph\.json$|package(-lock)?\.json$/;

function extractKeywords(line: string): string[] {
  const words = line
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts numeric constant changes between `before` and `after` (e.g. `4.10` -> `4.30` or `30` -> `45`).
 * Ignores trivial values like `0`, `1`, `2` to prevent noisy false positives.
 */
export function extractValueChanges(file: string, before: string, after: string): ValueChange[] {
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  const changes: ValueChange[] = [];

  for (let i = 0; i < maxLen; i++) {
    const b = beforeLines[i] ?? "";
    const a = afterLines[i] ?? "";
    if (b === a) continue;

    const bNums = b.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
    const aNums = a.match(/\b\d+(?:\.\d+)?\b/g) ?? [];

    if (bNums.length === 1 && aNums.length === 1 && bNums[0] !== aNums[0]) {
      const oldVal = bNums[0];
      const newVal = aNums[0];
      // Skip tiny integers (0, 1, 2) unless they have a decimal point (e.g. 1.50)
      if (!oldVal.includes(".") && Number(oldVal) <= 2) continue;

      const keywords = extractKeywords(`${b} ${a}`);
      changes.push({ file, oldValue: oldVal, newValue: newVal, keywords });
    }
  }

  return changes;
}

/**
 * Scans the entire workspace for remaining shadow copies of changed business values.
 * Matches files where `oldValue` still appears as a standalone number/percentage
 * AND either the decimal precision is specific (e.g. `4.10`) or the file/line shares a business keyword.
 */
export function scanShadowCopies(
  workspace: Workspace,
  trackedChanges: ValueChange[]
): ShadowCopyFinding[] {
  if (trackedChanges.length === 0) return [];

  const files = workspace.listAllFiles().filter((f) => !SKIP_FILE_PATTERN.test(f));
  const findings: ShadowCopyFinding[] = [];
  const seen = new Set<string>();

  for (const change of trackedChanges) {
    const valueRegex = new RegExp(`(?<![\\d.])${escapeRegExp(change.oldValue)}(?![\\d.])`);
    const isSpecificDecimal = change.oldValue.includes(".");

    for (const relFile of files) {
      if (relFile === change.file) continue;
      const text = workspace.readText(relFile);
      if (!text) continue;

      const fileKeywords = extractKeywords(relFile + "\n" + text);
      const hasSharedKeyword = change.keywords.some((k) => fileKeywords.includes(k));
      if (!isSpecificDecimal && !hasSharedKeyword) continue;

      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        if (!valueRegex.test(lineText)) continue;
        // Skip pure comment lines describing old history
        if (/^\s*(\/\/|\*|#)/.test(lineText)) continue;

        const key = `${relFile}:${i + 1}:${change.oldValue}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          file: relFile,
          line: i + 1,
          oldValue: change.oldValue,
          newValue: change.newValue,
          sourceFile: change.file,
          snippet: lineText.trim().slice(0, 140)
        });
      }
    }
  }

  return findings;
}

export function formatShadowCopyFeedback(findings: ShadowCopyFinding[]): string {
  const lines = findings.map(
    (f) =>
      `- ${f.file}:${f.line} still contains \`${f.oldValue}\` (changed to \`${f.newValue}\` in ${f.sourceFile}) -> \`${f.snippet}\``
  );
  return [
    "[RULELOCK SHADOW-COPY BLOCK]",
    "Old hardcoded values were found in other files after your edit:",
    ...lines,
    "Inspect and update every shadow copy so the business rule stays consistent across the codebase."
  ].join("\n");
}
