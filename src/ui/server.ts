import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TraceLogger } from "../trace/logger.js";
import { runAgentLoop } from "../core/agentLoop.js";
import { DemoProvider } from "../llm/demoProvider.js";
import type { TraceEvent } from "../types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveHtmlPath(): string {
  const local = path.join(__dirname, "index.html");
  if (fs.existsSync(local)) return local;
  return path.resolve(__dirname, "../../src/ui/index.html");
}

function resolveDemoBankPath(): string {
  return path.resolve(__dirname, "../../demo-bank");
}

export interface UIServerOptions {
  port?: number;
  traceDir: string;
}

export function startUIServer(opts: UIServerOptions): {
  server: http.Server;
  url: string;
  broadcast: (event: TraceEvent) => void;
} {
  const port = opts.port ?? 4310;
  const clients = new Set<http.ServerResponse>();
  let demoRunning = false;

  const broadcast = (event: TraceEvent): void => {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of clients) {
      res.write(payload);
    }
  };

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const pathname = urlObj.pathname;

    if (req.method === "GET" && pathname === "/") {
      const html = fs.readFileSync(resolveHtmlPath(), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && pathname === "/api/stream") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive"
      });
      res.write(": connected\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }

    if (req.method === "GET" && pathname === "/api/traces") {
      const traces = TraceLogger.listTraces(opts.traceDir);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ traces }));
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/api/traces/")) {
      const runId = path.basename(pathname.slice("/api/traces/".length));
      const tracePath = path.join(opts.traceDir, `${runId}.jsonl`);
      const events = TraceLogger.readTrace(tracePath);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ runId, events }));
      return;
    }

    if (req.method === "POST" && pathname === "/api/demo") {
      if (demoRunning) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Demo run already in progress." }));
        return;
      }

      demoRunning = true;
      const sandboxSrc = resolveDemoBankPath();
      const tempWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), "rulelock-bank-"));
      fs.cpSync(sandboxSrc, tempWorkspace, { recursive: true });

      const logger = new TraceLogger(opts.traceDir);
      logger.on("event", (ev: TraceEvent) => broadcast(ev));

      res.writeHead(202, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ runId: logger.runId, status: "started" }));

      runAgentLoop({
        provider: new DemoProvider(),
        logger,
        config: {
          workspaceDir: tempWorkspace,
          traceDir: opts.traceDir,
          task: "Raise the savings interest rate from 4.10% to 4.30% and move the overdraft restriction from day 30 to day 45.",
          verifyCommand: "npm test"
        }
      })
        .catch(() => {
          // Recorded in trace stream
        })
        .finally(() => {
          demoRunning = false;
          fs.rmSync(tempWorkspace, { recursive: true, force: true });
        });
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  server.listen(port, "127.0.0.1");
  return { server, url: `http://127.0.0.1:${port}`, broadcast };
}
