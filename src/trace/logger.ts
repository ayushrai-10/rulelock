import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import type { TraceEvent, TraceEventType } from "../types.js";

export class TraceLogger extends EventEmitter {
  public readonly runId: string;
  public readonly tracePath: string;
  public readonly events: TraceEvent[] = [];

  constructor(traceDir: string, runId?: string) {
    super();
    this.runId = runId ?? `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomBytes(2).toString("hex")}`;
    fs.mkdirSync(traceDir, { recursive: true });
    this.tracePath = path.join(traceDir, `${this.runId}.jsonl`);
  }

  log(turn: number, type: TraceEventType, summary: string, data?: Record<string, unknown>): TraceEvent {
    const event: TraceEvent = {
      id: crypto.randomUUID(),
      runId: this.runId,
      timestamp: new Date().toISOString(),
      turn,
      type,
      summary,
      data
    };
    this.events.push(event);
    fs.appendFileSync(this.tracePath, JSON.stringify(event) + "\n", "utf8");
    this.emit("event", event);
    return event;
  }

  static readTrace(tracePath: string): TraceEvent[] {
    if (!fs.existsSync(tracePath)) return [];
    return fs
      .readFileSync(tracePath, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as TraceEvent);
  }

  static listTraces(traceDir: string): Array<{ runId: string; path: string; mtimeMs: number; events: number }> {
    if (!fs.existsSync(traceDir)) return [];
    return fs
      .readdirSync(traceDir)
      .filter((f) => f.endsWith(".jsonl"))
      .map((f) => {
        const full = path.join(traceDir, f);
        const stat = fs.statSync(full);
        const events = fs.readFileSync(full, "utf8").split("\n").filter(Boolean).length;
        return { runId: f.replace(/\.jsonl$/, ""), path: full, mtimeMs: stat.mtimeMs, events };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  }
}
