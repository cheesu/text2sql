import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;
type LlmProvider = "anthropic" | "litellm";

function getTemperature(): number {
  const raw = process.env.LLM_TEMPERATURE;
  if (raw == null || raw.trim() === "") return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(1, parsed));
}

function getProvider(): LlmProvider {
  const raw = (process.env.LLM_PROVIDER ?? "anthropic").toLowerCase();
  if (raw === "anthropic" || raw === "litellm") return raw;
  throw new Error(`Unsupported LLM_PROVIDER: ${raw}`);
}

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is not set");
    }
    client = new Anthropic({ apiKey });
  }
  return client;
}

export interface LlmUsageMeta {
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
}

export interface ChatCompletionResult {
  text: string;
  usage: LlmUsageMeta;
}

interface LiteLlmResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
  model?: string;
}

async function chatCompletionViaLiteLlm(prompt: string): Promise<ChatCompletionResult> {
  const baseUrl = process.env.LITELLM_BASE_URL;
  const apiKey = process.env.LITELLM_API_KEY;
  const model = process.env.LITELLM_MODEL;

  if (!baseUrl) throw new Error("LITELLM_BASE_URL is not set");
  if (!apiKey) throw new Error("LITELLM_API_KEY is not set");
  if (!model) throw new Error("LITELLM_MODEL is not set");

  const endpoint = `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  const temperature = getTemperature();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      max_tokens: 1024,
      temperature,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`LiteLLM request failed (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as LiteLlmResponse;
  const text = payload.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error("Unexpected response type from LiteLLM");
  }

  return {
    text,
    usage: {
      inputTokens: payload.usage?.prompt_tokens,
      outputTokens: payload.usage?.completion_tokens,
      model: payload.model ?? model,
    },
  };
}

export async function chatCompletionWithMeta(prompt: string): Promise<ChatCompletionResult> {
  if (getProvider() === "litellm") {
    return chatCompletionViaLiteLlm(prompt);
  }

  const anthropic = getClient();
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5-20250929";
  const temperature = getTemperature();

  const message = await anthropic.messages.create({
    model,
    temperature,
    max_tokens: 1024,
    messages: [{ role: "user", content: prompt }],
  });

  const block = message.content[0];
  if (block.type !== "text") {
    throw new Error("Unexpected response type from Claude API");
  }

  const usage: LlmUsageMeta = {
    inputTokens: (message as unknown as { usage?: { input_tokens?: number } }).usage?.input_tokens,
    outputTokens: (message as unknown as { usage?: { output_tokens?: number } }).usage?.output_tokens,
    model: (message as unknown as { model?: string }).model,
  };

  return { text: block.text, usage };
}

export async function chatCompletion(prompt: string): Promise<string> {
  const res = await chatCompletionWithMeta(prompt);
  return res.text;
}
