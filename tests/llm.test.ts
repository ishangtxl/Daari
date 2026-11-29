import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { chatJson, chatStream } from "../lib/server/llm";

const schema = z.object({ answer: z.string() });
const messages = [{ role: "user" as const, content: "hi" }];

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const reply = (content: string) => json({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
const stream = (text: string) =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, { status: 200 });

/** Answers each request with whatever the handler returns, and records which model was asked. */
function fakeFetch(handler: (attempt: number) => Response | Promise<Response>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).model);
    return handler(asked.length);
  }));
  return asked;
}

describe("language model", () => {
  beforeEach(() => {
    vi.stubEnv("ZENMUX_API_KEY", "zen-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("asks GPT-6 Luna, and GPT-6.1 Terra for resumes", async () => {
    const asked = fakeFetch(() => reply('{"answer":"ok"}'));
    expect(await chatJson("t", schema, messages)).toEqual({ answer: "ok" });
    await chatJson("t", schema, messages, { role: "resume" });
    expect(asked).toEqual(["openai/gpt-6-luna", "openai/gpt-6.1-terra"]);
  });

  it("tries once more after a server error", async () => {
    const asked = fakeFetch((attempt) => (attempt === 1 ? json({}, 503) : reply('{"answer":"ok"}')));
    expect(await chatJson("t", schema, messages)).toEqual({ answer: "ok" });
    expect(asked).toHaveLength(2);
  });

  it("tries once more when the reply is not the JSON asked for", async () => {
    const asked = fakeFetch((attempt) => (attempt === 1 ? reply("Sure! Here you go.") : reply('{"answer":"ok"}')));
    expect(await chatJson("t", schema, messages)).toEqual({ answer: "ok" });
    expect(asked).toHaveLength(2);
  });

  it("does not retry a request error such as a bad key", async () => {
    const asked = fakeFetch(() => json({ error: "bad key" }, 401));
    await expect(chatJson("t", schema, messages)).rejects.toThrow(/ZenMux HTTP 401/);
    expect(asked).toHaveLength(1);
  });

  it("does not retry a reply cut off at the token limit", async () => {
    const asked = fakeFetch(() => json({ choices: [{ message: { content: '{"answer": "unfin' }, finish_reason: "length" }] }));
    await expect(chatJson("t", schema, messages)).rejects.toThrow(/cut off/);
    expect(asked).toHaveLength(1);
  });

  it("fails clearly without a key", async () => {
    vi.stubEnv("ZENMUX_API_KEY", "");
    fakeFetch(() => reply('{"answer":"ok"}'));
    await expect(chatJson("t", schema, messages)).rejects.toThrow(/ZENMUX_API_KEY/);
  });

  it("streams a reply as text", async () => {
    fakeFetch(() => stream("hello from luna"));
    expect(await new Response(await chatStream("t", messages)).text()).toBe("hello from luna");
  });

  it("throws when a stream cannot start", async () => {
    fakeFetch(() => json({}, 500));
    await expect(chatStream("t", messages)).rejects.toThrow(/ZenMux HTTP 500/);
  });
});
