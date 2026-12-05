import type { SignpostRequirement } from "../types.js";
import { Workspace } from "../tools/workspace.js";

const SIGNPOST_LINE = /\b(NOTE|WARNING|IMPORTANT|SEE ALSO|CAUTION|ENFORCED IN)\b/i;
const FILE_REF = /([a-zA-Z0-9_./-]+\.(?:js|ts|jsx|tsx|py|java|go|rb|sql|json|yaml|yml))/g;

/**
 * Tracks cross-file signposts discovered in files the agent reads.
 *
 * When a file contains a comment like `// NOTE: see src/paymentApproval.js`,
 * SignpostTracker adds `src/paymentApproval.js` to a mandatory inspection list.
 * The agent cannot finish until every referenced file has actually been opened.
 */
export class SignpostTracker {
  private readonly openedFiles = new Set<string>();
  private readonly requirements = new Map<string, SignpostRequirement>();

  recordFileRead(sourceFile: string, content: string, workspace: Workspace): SignpostRequirement[] {
    this.openedFiles.add(sourceFile);

    const allFiles = new Set(workspace.listAllFiles());
    const discovered: SignpostRequirement[] = [];
    const lines = content.split("\n");

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!SIGNPOST_LINE.test(line)) continue;

      const matches = line.match(FILE_REF) ?? [];
      for (const rawRef of matches) {
        const cleaned = rawRef.replace(/^\.\//, "");
        // Match exact relative path or basename inside the workspace
        const resolvedTarget = allFiles.has(cleaned)
          ? cleaned
          : Array.from(allFiles).find((f) => f === cleaned || f.endsWith(`/${cleaned}`));

        if (!resolvedTarget || resolvedTarget === sourceFile) continue;

        const key = `${sourceFile}->${resolvedTarget}`;
        if (!this.requirements.has(key)) {
          const req: SignpostRequirement = {
            sourceFile,
            sourceLine: i + 1,
            targetFile: resolvedTarget,
            note: line.trim().slice(0, 160)
          };
          this.requirements.set(key, req);
          discovered.push(req);
        }
      }
    }

    return discovered;
  }

  getUnopenedSignposts(): SignpostRequirement[] {
    const missing: SignpostRequirement[] = [];
    for (const req of this.requirements.values()) {
      if (!this.openedFiles.has(req.targetFile)) {
        missing.push(req);
      }
    }
    return missing;
  }
}

export function formatSignpostFeedback(missing: SignpostRequirement[]): string {
  const lines = missing.map(
    (m) =>
      `- ${m.sourceFile}:${m.sourceLine} points to \`${m.targetFile}\` ("${m.note}") — you have not opened \`${m.targetFile}\` yet.`
  );
  return [
    "[RULELOCK SIGNPOST BLOCK]",
    "Files you opened contain explicit cross-file warnings/notes that you have not inspected:",
    ...lines,
    "Open and verify each referenced file before completing the task."
  ].join("\n");
}
