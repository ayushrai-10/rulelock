import path from "node:path";
import type { ChatMessage, HarnessConfig, HarnessRunResult, LLMProvider, ValueChange } from "../types.js";
import { Workspace } from "../tools/workspace.js";
import { TOOL_SCHEMAS, executeTool } from "../tools/registry.js";
import {
  extractValueChanges,
  formatShadowCopyFeedback,
  scanShadowCopies
} from "../guards/shadowCopy.js";
import { SignpostTracker, formatSignpostFeedback } from "../guards/signpost.js";
import {
  buildPreEditSpec,
  checkCoupledPolicies,
  formatCoupledPolicyFeedback,
  loadRuleGraph
} from "../guards/coupledPolicy.js";
import { runVerification } from "../guards/verifier.js";
import { TraceLogger } from "../trace/logger.js";

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const half = Math.floor(maxChars * 0.45);
  return `${text.slice(0, half)}\n... [truncated ${text.length - half * 2} chars] ...\n${text.slice(-half)}`;
}

const SYSTEM_PROMPT = [
  "You are a senior backend engineer working inside RuleLock, a business-rule consistency harness.",
  "Use the provided tools to inspect files, update business rules consistently across all copies and coupled policies, and verify with tests.",
  "Never ignore cross-file NOTE/WARNING signposts or leave coupled rules out of sync.",
  "When all changes are complete and verified, stop calling tools and summarize what you updated."
].join(" ");

export interface AgentLoopOptions {
  provider: LLMProvider;
  config: HarnessConfig;
  logger?: TraceLogger;
  onEvent?: (label: string, detail: string) => void;
}

export async function runAgentLoop(opts: AgentLoopOptions): Promise<HarnessRunResult> {
  const { provider, config } = opts;
  const maxTurns = config.maxTurns ?? 12;
  const maxToolOutputChars = config.maxToolOutputChars ?? 6000;
  const traceDir = config.traceDir ?? path.join(config.workspaceDir, ".rulelock", "traces");

  const workspace = new Workspace(config.workspaceDir);
  const logger = opts.logger ?? new TraceLogger(traceDir);
  const signpostTracker = new SignpostTracker();
  const ruleGraph = loadRuleGraph(workspace);
  const trackedValueChanges: ValueChange[] = [];

  const stats = {
    toolCalls: 0,
    shadowCopyBlocks: 0,
    signpostBlocks: 0,
    coupledPolicyBlocks: 0,
    verificationsRun: 0
  };

  const messages: ChatMessage[] = [
    { role: "system", content: SYSTEM_PROMPT, pinned: true },
    { role: "user", content: `Change request: ${config.task}`, pinned: true }
  ];

  logger.log(0, "run_start", `Started RuleLock with ${provider.name}`, {
    provider: provider.name,
    workspaceDir: config.workspaceDir,
    task: config.task,
    verifyCommand: config.verifyCommand ?? null,
    ruleGraphRules: ruleGraph?.rules.length ?? 0
  });
  opts.onEvent?.("START", `provider=${provider.name} rulesLoaded=${ruleGraph?.rules.length ?? 0}`);

  // Pre-Edit Spec Gate: inject matching coupled rules from `.rulegraph.json` before turn 1
  const { matchedRules, specText } = buildPreEditSpec(ruleGraph, config.task);
  if (specText) {
    messages.push({ role: "system", content: specText, pinned: true });
    logger.log(0, "pre_edit_spec", `Loaded Pre-Edit Spec for ${matchedRules.length} coupled rule(s)`, {
      rules: matchedRules.map((r) => ({ id: r.id, name: r.name, files: r.locations.map((l) => l.file) }))
    });
    opts.onEvent?.("PRE-EDIT SPEC", `Matched rules: ${matchedRules.map((r) => r.id).join(", ")}`);
  }

  let finalMessage = "";

  for (let turn = 1; turn <= maxTurns; turn++) {
    logger.log(turn, "turn_start", `Turn ${turn}/${maxTurns}`);
    const response = await provider.chat(messages, TOOL_SCHEMAS);

    logger.log(turn, "llm_response", response.content || `(requested ${response.toolCalls.length} tool call(s))`, {
      content: response.content,
      toolCallCount: response.toolCalls.length,
      usage: response.usage
    });

    messages.push({
      role: "assistant",
      content: response.content,
      toolCalls: response.toolCalls.length > 0 ? response.toolCalls : undefined
    });

    // When the model tries to finish, run all RuleLock consistency gates!
    if (response.toolCalls.length === 0) {
      finalMessage = response.content;
      const blockers: string[] = [];

      // Gate 1: Shadow-Copy Scanner
      const shadowFindings = scanShadowCopies(workspace, trackedValueChanges);
      if (shadowFindings.length > 0) {
        stats.shadowCopyBlocks += 1;
        blockers.push(formatShadowCopyFeedback(shadowFindings));
        logger.log(
          turn,
          "guard_shadow_copy",
          `BLOCKED: Found ${shadowFindings.length} shadow copy(s) left at old value`,
          { findings: shadowFindings }
        );
        opts.onEvent?.(
          "SHADOW-COPY BLOCK",
          shadowFindings.map((f) => `${f.file}:${f.line} still has ${f.oldValue}`).join("; ")
        );
      }

      // Gate 2: Signpost Enforcer
      const missingSignposts = signpostTracker.getUnopenedSignposts();
      if (missingSignposts.length > 0) {
        stats.signpostBlocks += 1;
        blockers.push(formatSignpostFeedback(missingSignposts));
        logger.log(
          turn,
          "guard_signpost",
          `BLOCKED: ${missingSignposts.length} referenced signpost file(s) never opened`,
          { missingSignposts }
        );
        opts.onEvent?.(
          "SIGNPOST BLOCK",
          missingSignposts.map((m) => `${m.sourceFile} -> ${m.targetFile}`).join("; ")
        );
      }

      // Gate 3: Coupled-Policy Consistency Gate
      const policyMismatches = checkCoupledPolicies(ruleGraph, workspace);
      if (policyMismatches.length > 0) {
        stats.coupledPolicyBlocks += 1;
        blockers.push(formatCoupledPolicyFeedback(policyMismatches));
        logger.log(
          turn,
          "guard_coupled_policy",
          `BLOCKED: ${policyMismatches.length} coupled policy(s) out of sync`,
          { mismatches: policyMismatches }
        );
        opts.onEvent?.(
          "COUPLED-POLICY BLOCK",
          policyMismatches.map((m) => m.ruleName).join("; ")
        );
      }

      if (blockers.length > 0) {
        messages.push({ role: "user", content: blockers.join("\n\n") });
        continue;
      }

      // Gate 4: Hard Verification Contract (tests / build)
      if (config.verifyCommand) {
        stats.verificationsRun += 1;
        const verify = runVerification(config.verifyCommand, workspace.rootDir);
        logger.log(
          turn,
          "guard_verify",
          verify.passed
            ? `Verification passed: ${verify.command} (${verify.durationMs}ms)`
            : `Verification FAILED (exit ${verify.exitCode}): ${verify.command}`,
          {
            passed: verify.passed,
            command: verify.command,
            exitCode: verify.exitCode,
            durationMs: verify.durationMs,
            output: truncate(verify.output, 2500)
          }
        );

        if (!verify.passed) {
          opts.onEvent?.("VERIFY FAIL", `${verify.command} exited ${verify.exitCode}`);
          messages.push({
            role: "user",
            content: `[VERIFICATION FAILED] \`${verify.command}\` exited with code ${verify.exitCode}.\n${truncate(verify.output, 2500)}\nFix the failing tests before finishing.`
          });
          continue;
        }
        opts.onEvent?.("VERIFY PASS", `${verify.command} passed in ${verify.durationMs}ms`);
      }

      logger.log(turn, "run_complete", "All business rules consistent and verified cleanly", {
        finalMessage,
        stats
      });
      opts.onEvent?.("DONE", finalMessage);

      return {
        runId: logger.runId,
        success: true,
        turns: turn,
        finalMessage,
        stats,
        tracePath: logger.tracePath
      };
    }

    // Execute requested tool calls and track reads/value changes
    for (const tc of response.toolCalls) {
      stats.toolCalls += 1;
      logger.log(turn, "tool_call", `${tc.name}(${JSON.stringify(tc.arguments).slice(0, 140)})`, {
        id: tc.id,
        name: tc.name,
        arguments: tc.arguments
      });
      opts.onEvent?.("TOOL", `${tc.name} ${JSON.stringify(tc.arguments).slice(0, 90)}`);

      const result = executeTool(tc.name, tc.arguments, workspace);

      // Track cross-file signposts whenever the agent reads a file
      if (result.ok && result.readFile && result.rawContent !== undefined) {
        const discovered = signpostTracker.recordFileRead(result.readFile, result.rawContent, workspace);
        if (discovered.length > 0) {
          logger.log(
            turn,
            "guard_signpost",
            `Discovered ${discovered.length} signpost(s) in ${result.readFile}`,
            { discovered }
          );
          opts.onEvent?.(
            "SIGNPOST FOUND",
            discovered.map((d) => `${d.sourceFile}:${d.sourceLine} -> ${d.targetFile}`).join("; ")
          );
        }
      }

      // Track numeric constant changes whenever the agent edits a file
      if (result.ok && result.modifiedFile && result.beforeContent !== undefined && result.afterContent !== undefined) {
        const changes = extractValueChanges(result.modifiedFile, result.beforeContent, result.afterContent);
        trackedValueChanges.push(...changes);
      }

      const feedback = truncate(result.output, maxToolOutputChars);
      logger.log(turn, "tool_result", `${tc.name} -> ${result.ok ? "ok" : "error"}`, {
        id: tc.id,
        name: tc.name,
        ok: result.ok,
        exitCode: result.exitCode,
        output: feedback.slice(0, 1500)
      });

      messages.push({
        role: "tool",
        toolCallId: tc.id,
        toolName: tc.name,
        content: feedback
      });
    }
  }

  const failReason = `Reached maxTurns (${maxTurns}) without passing all RuleLock gates.`;
  logger.log(maxTurns, "run_failed", failReason, { stats });
  opts.onEvent?.("FAILED", failReason);

  return {
    runId: logger.runId,
    success: false,
    turns: maxTurns,
    finalMessage: finalMessage || failReason,
    stats,
    tracePath: logger.tracePath
  };
}
