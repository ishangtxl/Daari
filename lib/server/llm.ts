import { appendFileSync } from "node:fs";
import { z } from "zod";
import { requireKey } from "./keys";

const ZENMUX_BASE = process.env.ZENMUX_BASE_URL ?? "https://zenmux.ai/api/v1";

export type Role = "chat" | "work" | "resume";

/** GPT-6 Luna through ZenMux, with GPT-6.1 Terra for resumes. */
function modelFor(role: Role): string {
  if (role === "chat") return process.env.MODEL_CHAT ?? "openai/gpt-6-luna";
  if (role === "resume") return process.env.MODEL_RESUME ?? "openai/gpt-6.1-terra";
  return process.env.MODEL_WORK ?? "openai/gpt-6-luna";
}

// Dollars per million tokens (input, output) at listed rates.
const PRICES: Record<string, [number, number]> = {
  "openai/gpt-6-luna": [0.1, 0.5],
  "openai/gpt-6.1-terra": [1, 5],
};

// About Rs 1,000. Counts this process only, so it is a safety net and not an account balance.
const SPEND_LIMIT = Number(process.env.SPEND_LIMIT_USD ?? 11);
let spent = 0;

export class BudgetError extends Error {}

// How long to wait for the model to start replying.
const JSON_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 45_000);
// A cap, not a cost: Kannada takes several times the tokens of English, so caps sized for English
// cut Kannada replies off.
const DEFAULT_MAX_TOKENS = 3000;
const STREAM_TIMEOUT_MS = Number(process.env.LLM_STREAM_TIMEOUT_MS ?? 15_000);

/** Text that a model sometimes returns as a list of lines. */
export const looseText = z.preprocess((value) => (Array.isArray(value) ? value.join(" ") : value), z.string());
/** A list that a model sometimes returns as one string. */
export const looseList = z.preprocess((value) => (typeof value === "string" ? [value] : value), z.array(z.string())).default([]);

type Message = { role: "system" | "user" | "assistant"; content: string };
type Usage = { prompt_tokens?: number; completion_tokens?: number };

function record(task: string, model: string, usage: Usage | undefined) {
  const [input, output] = PRICES[model] ?? [1, 5];
  const cost = ((usage?.prompt_tokens ?? 0) * input + (usage?.completion_tokens ?? 0) * output) / 1e6;
  spent += cost;
  const line = JSON.stringify({ at: new Date().toISOString(), task, model, ...usage, cost });
  try {
    appendFileSync(".spend.jsonl", line + "\n");
  } catch {
    console.log(line); // Read-only filesystems, such as serverless hosts.
  }
}

function assertBudget() {
  if (spent >= SPEND_LIMIT) throw new BudgetError(`Spend limit of $${SPEND_LIMIT} reached`);
}

/**
 * POST to ZenMux. The timeout covers waiting for the reply to start, not reading a stream, so a
 * stalled request is given up on without cutting off a reply that is already arriving.
 */
async function post(body: object, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  const key = requireKey("ZENMUX_API_KEY");
  const timer = new AbortController();
  const timeout = setTimeout(() => timer.abort(new Error(`no reply in ${timeoutMs} ms`)), timeoutMs);
  try {
    return await fetch(`${ZENMUX_BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timer.signal]) : timer.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

/** Models sometimes write a sentence or code fence around the JSON, so read just the outer object. */
export function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("No JSON object in reply");
  return JSON.parse(text.slice(start, end + 1));
}

/** Ask for JSON matching a schema. A server error or an unusable reply gets one more try. */
export async function chatJson<S extends z.ZodType>(
  task: string,
  schema: S,
  messages: Message[],
  options: { role?: Role; maxTokens?: number } = {},
): Promise<z.output<S>> {
  assertBudget();
  const model = modelFor(options.role ?? "work");
  const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    // The second limit also covers reading the reply, so a reply that stalls halfway is given up on too.
    const res = await post({
      model,
      messages,
      temperature: 0.2,
      max_tokens: maxTokens,
      reasoning_effort: "none",
      response_format: { type: "json_object" },
    }, JSON_TIMEOUT_MS, AbortSignal.timeout(JSON_TIMEOUT_MS * 2));
    if (!res.ok) {
      lastError = new Error(`ZenMux HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      if (res.status < 500 && res.status !== 429) break;
      continue;
    }
    let payload;
    try {
      payload = await res.json();
    } catch (error) {
      lastError = error;
      continue;
    }
    record(task, model, payload.usage);
    // A reply cut off at the token limit would be cut off again, so don't retry it.
    if (payload.choices?.[0]?.finish_reason === "length") {
      throw new Error(`Reply was cut off at ${maxTokens} tokens`);
    }
    try {
      return schema.parse(parseJson(payload.choices?.[0]?.message?.content ?? ""));
    } catch (error) {
      lastError = error;
    }
  }
  console.error(`[llm] ${task} failed:`, String(lastError).slice(0, 300));
  throw lastError;
}

/** Stream a reply as plain text chunks. */
export async function chatStream(task: string, messages: Message[], signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  assertBudget();
  const model = modelFor("chat");
  const res = await post({
    model,
    messages,
    temperature: 0.4,
    max_tokens: 600,
    reasoning_effort: "none",
    stream: true,
    stream_options: { include_usage: true },
  }, STREAM_TIMEOUT_MS, signal);
  if (!res.ok || !res.body) {
    const error = new Error(`ZenMux HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    console.error(`[llm] ${task} failed:`, String(error).slice(0, 300));
    throw error;
  }

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  return res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:") || trimmed.includes("[DONE]")) continue;
          try {
            const data = JSON.parse(trimmed.slice(5).trim());
            if (data.usage) record(task, model, data.usage);
            const text = data.choices?.[0]?.delta?.content;
            if (text) controller.enqueue(encoder.encode(text));
          } catch {
            // A keep-alive or partial frame, which is safe to skip.
          }
        }
      },
    }),
  );
}
