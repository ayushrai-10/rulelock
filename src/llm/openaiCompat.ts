import type { ChatMessage, LLMProvider, LLMResponse, ToolCall, ToolSchema } from "../types.js";

export interface OpenAICompatConfig {
  name: string;
  apiKey: string;
  baseUrl: string;
  model: string;
}

interface WireMessage {
  role: string;
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
    extra_content?: Record<string, unknown>;
  }>;
}

interface WireResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        function: { name: string; arguments: string };
        extra_content?: Record<string, unknown>;
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
  error?: { message?: string };
}

export class OpenAICompatProvider implements LLMProvider {
  public readonly name: string;
  private readonly cfg: OpenAICompatConfig;

  constructor(cfg: OpenAICompatConfig) {
    this.cfg = cfg;
    this.name = `${cfg.name}:${cfg.model}`;
  }

  async chat(messages: ChatMessage[], tools: ToolSchema[]): Promise<LLMResponse> {
    const wireMessages: WireMessage[] = messages.map((m) => {
      if (m.role === "tool") {
        return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
      }
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
            ...(tc.extraContent ? { extra_content: tc.extraContent } : {})
          }))
        };
      }
      return { role: m.role, content: m.content };
    });

    const url = `${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.cfg.apiKey}`
      },
      body: JSON.stringify({
        model: this.cfg.model,
        messages: wireMessages,
        tools: tools.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters
          }
        })),
        temperature: 0.2
      })
    });

    const json = (await res.json()) as WireResponse;
    if (!res.ok) {
      throw new Error(`LLM API error (${res.status}): ${json.error?.message ?? JSON.stringify(json)}`);
    }

    const msg = json.choices?.[0]?.message;
    const toolCalls: ToolCall[] = (msg?.tool_calls ?? []).map((tc) => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      return {
        id: tc.id,
        name: tc.function.name,
        arguments: parsed,
        ...(tc.extra_content ? { extraContent: tc.extra_content } : {})
      };
    });

    return {
      content: msg?.content ?? "",
      toolCalls,
      usage: json.usage
        ? {
            promptTokens: json.usage.prompt_tokens ?? 0,
            completionTokens: json.usage.completion_tokens ?? 0
          }
        : undefined
    };
  }
}
