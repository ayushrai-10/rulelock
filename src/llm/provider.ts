import type { LLMProvider } from "../types.js";
import { OpenAICompatProvider } from "./openaiCompat.js";
import { DemoProvider } from "./demoProvider.js";

export interface ProviderOptions {
  provider?: "openai" | "gemini" | "openrouter" | "demo";
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

export function createProvider(opts: ProviderOptions = {}): LLMProvider {
  const mode = opts.provider ?? (process.env.RULELOCK_PROVIDER as ProviderOptions["provider"]);

  if (mode === "demo") {
    return new DemoProvider();
  }

  if (mode === "gemini" || (!mode && process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY)) {
    const apiKey = opts.apiKey ?? process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("Missing GEMINI_API_KEY");
    return new OpenAICompatProvider({
      name: "gemini",
      apiKey,
      baseUrl: opts.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta/openai",
      model: opts.model ?? process.env.RULELOCK_MODEL ?? "gemini-3.5-flash-lite"
    });
  }

  if (mode === "openrouter" || (!mode && process.env.OPENROUTER_API_KEY && !process.env.OPENAI_API_KEY)) {
    const apiKey = opts.apiKey ?? process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error("Missing OPENROUTER_API_KEY");
    return new OpenAICompatProvider({
      name: "openrouter",
      apiKey,
      baseUrl: opts.baseUrl ?? "https://openrouter.ai/api/v1",
      model: opts.model ?? process.env.RULELOCK_MODEL ?? "anthropic/claude-3.5-sonnet"
    });
  }

  const apiKey = opts.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "No API key found. Set OPENAI_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY — or run `npm run demo`."
    );
  }

  return new OpenAICompatProvider({
    name: "openai",
    apiKey,
    baseUrl: opts.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
    model: opts.model ?? process.env.RULELOCK_MODEL ?? "gpt-4o-mini"
  });
}
