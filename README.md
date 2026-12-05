# rulelock

A small Node.js/TypeScript harness that stops coding agents from silently breaking business rules across files.

## Why I built this

When you ask a coding agent to change a business rule (like raising a savings interest rate from `4.10%` to `4.30%`, or changing an overdraft grace period from `30` to `45` days), it usually edits the obvious file, gets tests to pass, and calls it done.

In real codebases that breaks things in three ways:
1. Another file still has the old value hardcoded (for example, `4.10%` inside a statement template).
2. A file has a comment pointing to another file (`// NOTE: enforced in src/paymentApproval.js`) and the agent skips right past it.
3. Two linked rules move out of sync (account restriction moves to 45 days, while payment approvals still cut off at 30 days).

`rulelock` wraps an OpenAI-compatible LLM loop (Gemini, OpenAI, OpenRouter, or local Ollama) and runs four checks before letting the agent finish:

- **Shadow-copy check** (`src/guards/shadowCopy.ts`): tracks numeric values changed in an edit and scans the rest of the repo for leftover copies of the old value.
- **Signpost check** (`src/guards/signpost.ts`): reads `NOTE:` / `WARNING:` / `SEE ALSO:` file references in opened files and requires the agent to actually open those files before exiting.
- **Coupled-policy check** (`src/guards/coupledPolicy.ts`): reads `.rulegraph.json` to inject linked rules upfront and verifies all coupled files end up with the same value.
- **Verification check** (`src/guards/verifier.ts`): runs your test command (like `npm test`) before exit.

It uses Node's built-in `fetch`, `http`, `child_process`, and `node:test` so there are no runtime dependencies.

## Setup

Requires Node 20+.

```bash
npm install
npm run build
npm test
```

## Quick demo (no API key needed)

There is a small sample bank project in `demo-bank/` with a hardcoded statement rate and a coupled overdraft policy.

```bash
npm run demo
```

Or open the local trace viewer (uses SSE to stream each turn and guard block):

```bash
npm run ui
# open http://127.0.0.1:4310 and click "Run Live Bank Demo"
```

## Running on a real repo

Set `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`:

```bash
export GEMINI_API_KEY="your-key"
npm run dev -- run \
  --dir /path/to/repo \
  --task "Raise the savings interest rate from 4.10% to 4.30%" \
  --verify "npm test"
```

Traces for every run are saved as JSONL files under `.rulelock/traces/`.
