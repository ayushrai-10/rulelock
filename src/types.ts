export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Provider-specific metadata (e.g. Gemini thought_signature) preserved across turns. */
  extraContent?: Record<string, unknown>;
}

export interface ChatMessage {
  role: Role;
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: ToolCall[];
  pinned?: boolean;
}

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export interface LLMResponse {
  content: string;
  toolCalls: ToolCall[];
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
}

export interface LLMProvider {
  readonly name: string;
  chat(messages: ChatMessage[], tools: ToolSchema[]): Promise<LLMResponse>;
}

export interface ToolExecutionResult {
  ok: boolean;
  output: string;
  readFile?: string;
  rawContent?: string;
  modifiedFile?: string;
  beforeContent?: string;
  afterContent?: string;
  exitCode?: number;
}

export interface ValueChange {
  file: string;
  oldValue: string;
  newValue: string;
  keywords: string[];
}

export interface ShadowCopyFinding {
  file: string;
  line: number;
  oldValue: string;
  newValue: string;
  sourceFile: string;
  snippet: string;
}

export interface SignpostRequirement {
  sourceFile: string;
  sourceLine: number;
  targetFile: string;
  note: string;
}

export interface RulePolicyLocation {
  file: string;
  description: string;
  /** Regex with 1 capture group extracting the policy value in that file. */
  valuePattern: string;
}

export interface CoupledRule {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  locations: RulePolicyLocation[];
}

export interface RuleGraph {
  rules: CoupledRule[];
}

export interface CoupledPolicyMismatch {
  ruleId: string;
  ruleName: string;
  valuesByFile: Array<{ file: string; description: string; value: string | null }>;
}

export interface VerificationResult {
  passed: boolean;
  command: string;
  exitCode: number;
  output: string;
  durationMs: number;
}

export type TraceEventType =
  | "run_start"
  | "turn_start"
  | "pre_edit_spec"
  | "llm_response"
  | "tool_call"
  | "tool_result"
  | "guard_shadow_copy"
  | "guard_signpost"
  | "guard_coupled_policy"
  | "guard_verify"
  | "run_complete"
  | "run_failed";

export interface TraceEvent {
  id: string;
  runId: string;
  timestamp: string;
  turn: number;
  type: TraceEventType;
  summary: string;
  data?: Record<string, unknown>;
}

export interface HarnessConfig {
  workspaceDir: string;
  task: string;
  verifyCommand?: string;
  maxTurns?: number;
  traceDir?: string;
  maxToolOutputChars?: number;
}

export interface HarnessRunResult {
  runId: string;
  success: boolean;
  turns: number;
  finalMessage: string;
  stats: {
    toolCalls: number;
    shadowCopyBlocks: number;
    signpostBlocks: number;
    coupledPolicyBlocks: number;
    verificationsRun: number;
  };
  tracePath: string;
}
