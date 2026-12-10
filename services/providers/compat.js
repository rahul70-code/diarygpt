// Generic OpenAI-compatible provider. One factory serves every entry in registry.js.
import OpenAI from "openai";
import { getConfig } from "../../storage/configStore.js";
import { SYSTEM_PROMPT, ANALYZE_PROMPT } from "../prompts.js";
import { COMPAT_PROVIDERS } from "./registry.js";

// Reasoning models may wrap their thinking in <think>…</think>; JSON may come in ``` fences.
const stripThink = (s) => s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
const parseJson = (raw) => {
  const cleaned = stripThink(raw ?? "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try { return JSON.parse(cleaned); } catch { return null; }
};


// Streaming filter that drops <think>…</think> blocks, even when a tag is split across chunks.
export function createThinkFilter(emit) {
  const OPEN = "<think>", CLOSE = "</think>";
  let buf = "", inThink = false;
  return {
    push(text) {
      buf += text;
      for (;;) {
        if (inThink) {
          const i = buf.indexOf(CLOSE);
          if (i < 0) { buf = buf.slice(-(CLOSE.length - 1)); return; }
          buf = buf.slice(i + CLOSE.length); inThink = false; continue;
        }
        const i = buf.indexOf(OPEN);
        if (i >= 0) { if (i) emit(buf.slice(0, i)); buf = buf.slice(i + OPEN.length); inThink = true; continue; }
        let hold = 0; // keep a trailing partial "<think>" for the next chunk
        for (let k = Math.min(OPEN.length - 1, buf.length); k > 0; k--) {
          if (OPEN.startsWith(buf.slice(-k))) { hold = k; break; }
        }
        if (buf.length > hold) emit(buf.slice(0, buf.length - hold));
        buf = buf.slice(buf.length - hold);
        return;
      }
    },
    end() { if (!inThink && buf) emit(buf); buf = ""; },
  };
}

export function createCompatProvider(name) {
  const spec = COMPAT_PROVIDERS[name];
  const baseURL = () => process.env[spec.envKey.replace("_API_KEY", "_BASE_URL")] || spec.baseURL;

  function client() {
    const { apiKey } = getConfig();
    const key = apiKey ?? process.env[spec.envKey];
    if (!key) throw new Error(`${spec.label}: no API key. Set ${spec.envKey} in .env or enter one in Settings.`);
    return new OpenAI({ apiKey: key, baseURL: baseURL(), maxRetries: 3, timeout: 60_000 });
  }

  // Free tiers rate-limit and models get renamed — give errors a readable prefix.
  async function call(fn) {
    try {
      return await fn();
    } catch (err) {
      const hint =
        err.status === 401 ? "invalid API key (keys are region-specific)" :
        err.status === 404 ? "model not found — check the model ID in your provider console" :
        err.status === 429 ? "rate limit or free quota exhausted" : err.message;
      const wrapped = new Error(`${spec.label}: ${hint}`);
      // Fixed, key-safe text that the chat UI may show to the user
      wrapped.userMessage =
        err.status === 429 ? "The model is busy or the free quota is used up. Wait a minute and try again." :
        err.status === 401 ? "The API key was rejected. Check the key for this provider." :
        err.status === 404 ? "The model name wasn't found. Check DEFAULT_MODEL / the model in Settings." : undefined;
      throw wrapped;
    }
  }

  const model = () => getConfig().model;

  async function analyzeEntry(text) {
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: ANALYZE_PROMPT(text) },
    ];
    const c = client();
    let res;
    try {
      res = await c.chat.completions.create({ model: model(), messages, response_format: { type: "json_object" } });
    } catch (err) {
      // Some models reject JSON mode — retry as plain text and parse ourselves.
      if (err.status !== 400) return call(() => Promise.reject(err));
      res = await call(() => c.chat.completions.create({ model: model(), messages }));
    }
    const parsed = parseJson(res.choices[0]?.message?.content);
    if (!parsed) console.warn(`[${name}] analysis JSON parse failed`);
    return parsed ?? {};
  }

  async function generateText(systemPrompt, userMessage) {
    const res = await call(() =>
      client().chat.completions.create({
        model: model(),
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }],
      }));
    return stripThink(res.choices[0]?.message?.content ?? "");
  }

  async function streamWithSystemPrompt(systemPrompt, history, message, onDelta) {
    const stream = await call(() =>
      client().chat.completions.create({
        model: model(),
        stream: true,
        messages: [{ role: "system", content: systemPrompt }, ...history, { role: "user", content: message }],
      }));
    let full = "";
    const filter = createThinkFilter((text) => { onDelta(text); full += text; });
    for await (const chunk of stream) filter.push(chunk.choices[0]?.delta?.content ?? "");
    filter.end();
    return full;
  }

  async function streamChat(history, message, context, onDelta) {
    const system = context
      ? `${SYSTEM_PROMPT}\n\nUser's recent diary context:\n${context}`
      : SYSTEM_PROMPT;
    return streamWithSystemPrompt(system, history, message, onDelta);
  }

  return { analyzeEntry, generateText, streamChat, streamWithSystemPrompt };
}
