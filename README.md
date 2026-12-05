# RuleLock

**A business-rule consistency harness for coding agents — built in Node.js + TypeScript with zero runtime dependencies.**

## Why RuleLock?

Coding agents are good at editing the obvious file and getting unit tests to pass, yet they routinely break real business systems in three ways:

1. **Shadow Copies (Missed Duplicates):** You raise a savings interest rate from `4.10% -> 4.30%` in the rate table, while a separate statement printer still hardcodes `4.10%`.
2. **Ignored Signposts:** A file literally has a comment saying `// NOTE: enforced in src/paymentApproval.js`, and the agent reads it on screen and ignores it.
3. **Out-of-Sync Coupled Policies:** You move overdraft account restriction from day `30 -> 45`, while the linked payment-approval cutoff stays at day `30` because the agent decides it is "out of scope."

RuleLock wraps any OpenAI-compatible LLM (Gemini, OpenAI, OpenRouter, or local Ollama) and enforces **four deterministic gates** inside the agent loop so silent business-rule drift cannot ship.

---

## Architecture

```
Change Request ("Raise savings rate 4.10% -> 4.30%, overdraft 30 -> 45")
                                │
                                ▼
                   ┌─────────────────────────┐
                   │   Pre-Edit Spec Gate    │  (.rulegraph.json)
                   └────────────┬────────────┘
                                │
                                ▼
                   ┌─────────────────────────┐
                   │  Model-Agnostic LLM API │  (OpenAI / Gemini / OpenRouter / Demo)
                   └────────────┬────────────┘
                                │ tool calls
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         RuleLock Agent Loop                             │
│                                                                         │
│  1. Shadow-Copy Scanner   ── finds stale hardcoded values across repo   │
│  2. Signpost Enforcer     ── requires opening files cited in NOTE/WARN  │
│  3. Coupled-Policy Gate   ── verifies linked rules match before exit    │
│  4. Verification Contract ── requires test/build command to exit 0      │
└──────────────────┬──────────────────────────────────┬───────────────────┘
                   │                                  │
                   ▼                                  ▼
        JSONL Trace Persistence           Live Web Trace UI (SSE :4310)
```

---

## Quickstart (Zero API Key Needed)

```bash
npm install
npm run build
npm test
```

### 1. Run the Bank Demo in Your Terminal
Runs against `demo-bank/` (savings rate `4.10% -> 4.30%` + overdraft `30 -> 45` days) and shows all 3 RuleLock guards catching missed files before `npm test` passes:

```bash
npm run demo
```

### 2. Launch the Live Web Trace UI
```bash
npm run ui
```
Open `http://127.0.0.1:4310` and click **Run Live Bank Demo** to watch Shadow-Copy, Signpost, Coupled-Policy, and Verification events stream live over Server-Sent Events (SSE).

### 3. Run Against Any Real Repository
Set `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`:

```bash
export GEMINI_API_KEY="your-key"
npm run dev -- run \
  --dir /path/to/repo \
  --task "Raise the savings interest rate from 4.10% to 4.30%" \
  --verify "npm test"
```

---

## Project Structure

| File | Responsibility |
| --- | --- |
| `src/core/agentLoop.ts` | Main guarded agent loop orchestrating LLM, tools, and all 4 gates |
| `src/guards/shadowCopy.ts` | Extracts changed numeric constants and scans the repo for stale copies |
| `src/guards/signpost.ts` | Parses `NOTE:` / `WARNING:` / `SEE ALSO:` file references and enforces opening them |
| `src/guards/coupledPolicy.ts` | Loads `.rulegraph.json`, injects Pre-Edit Spec, and verifies coupled values match |
| `src/guards/verifier.ts` | Runs the configured test/build command before allowing exit |
| `src/tools/workspace.ts` | Path-boundary enforcement and workspace file traversal |
| `src/tools/registry.ts` | 5 core tools (`list_files`, `read_file`, `edit_file`, `write_file`, `run_shell`) |
| `src/llm/` | Zero-dependency OpenAI-compatible `fetch` client + deterministic `DemoProvider` |
| `src/trace/logger.ts` | JSONL trace logger + `EventEmitter` for live streaming |
| `src/ui/server.ts` | Zero-dependency Node HTTP + SSE server serving `src/ui/index.html` |
| `demo-bank/` | Mini bank codebase reproducing shadow copies, signposts, and coupled overdraft rules |
