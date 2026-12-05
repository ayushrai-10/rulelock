import fs from "node:fs";
import path from "node:path";

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", ".rulelock", "coverage"]);

export class Workspace {
  public readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
  }

  resolveSafe(relativePath: string): string {
    const resolved = path.resolve(this.rootDir, relativePath);
    const rel = path.relative(this.rootDir, resolved);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`Path escapes workspace boundary: ${relativePath}`);
    }
    return resolved;
  }

  toRelative(absPath: string): string {
    return path.relative(this.rootDir, absPath).split(path.sep).join("/");
  }

  listAllFiles(relDir = "."): string[] {
    const startDir = this.resolveSafe(relDir);
    const out: string[] = [];

    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else {
          out.push(this.toRelative(full));
        }
      }
    };

    if (fs.existsSync(startDir)) walk(startDir);
    return out.sort();
  }

  readText(relativePath: string): string | null {
    const absPath = this.resolveSafe(relativePath);
    if (!fs.existsSync(absPath)) return null;
    return fs.readFileSync(absPath, "utf8");
  }
}
