/**
 * Sends one JSON request and one streamed reply through the language model, and prints which
 * model answered and how long each took.
 *   pnpm llm-smoke
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { chatJson, chatStream } from "../lib/server/llm";

const lastModel = () => JSON.parse(readFileSync(".spend.jsonl", "utf8").trim().split("\n").at(-1)!).model;

async function main() {
  let start = Date.now();
  const json = await chatJson("smoke", z.object({ answer: z.string() }), [
    { role: "user", content: 'Reply with only this JSON: {"answer": "ok"}' },
  ]);
  console.log(`json: ${JSON.stringify(json)} from ${lastModel()} in ${Date.now() - start} ms`);

  start = Date.now();
  const text = await new Response(await chatStream("smoke", [
    { role: "user", content: "Say hello in Kannada, in one short sentence." },
  ])).text();
  console.log(`stream: ${text.trim()} from ${lastModel()} in ${Date.now() - start} ms`);
}

main();
