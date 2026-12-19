// Google Gemini API with the user's own free key (https://aistudio.google.com/apikey).
// Fast and the most natural Hinglish: whole batches of page text go in one request.
import { HINGLISH_STYLE } from "../../utils/hinglish-style.js";

const API = "https://generativelanguage.googleapis.com/v1beta/models/";
export const DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest";



let thinkingSupported = true;

async function generate({ apiKey, model, prompt, schema, temperature = 0.3 }) {
  const generationConfig = { temperature, responseMimeType: "application/json", responseSchema: schema };
  // Translation needs no "thinking"; turning it down makes replies much faster.
  if (thinkingSupported) generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
  const response = await fetch(`${API}${encodeURIComponent(model || DEFAULT_GEMINI_MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: HINGLISH_STYLE }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig
    })
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.error?.message || `Gemini error ${response.status}`;
    if (response.status === 400 && thinkingSupported && /think/i.test(message)) {
      thinkingSupported = false;
      return generate({ apiKey, model, prompt, schema, temperature });
    }
    if (response.status === 429) throw new Error("Gemini free limit reached for now. Hinglify will use the next engine.");
    if (response.status === 400 || response.status === 403) throw new Error(`Gemini key problem: ${message}`);
    throw new Error(message);
  }
  const text = body?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("") || "";
  return JSON.parse(text);
}

async function translateChunk(texts, settings) {
  const result = await generate({
    apiKey: settings.geminiKey,
    model: settings.geminiModel,
    prompt: `Convert every item of this JSON array to casual Hinglish. Return a JSON array with exactly ${texts.length} strings, same order.\n${JSON.stringify(texts)}`,
    schema: { type: "ARRAY", items: { type: "STRING" } }
  });
  if (!Array.isArray(result) || result.length !== texts.length) throw new Error("Gemini returned the wrong number of items.");
  return result;
}

/** Splits page text into big chunks and translates up to 4 chunks at the same time. */
export async function geminiTranslateBatch(texts, settings) {
  const chunks = [];
  let chunk = [];
  let size = 0;
  texts.forEach((text, index) => {
    if (chunk.length && (chunk.length >= 40 || size + text.length > 8000)) {
      chunks.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(index);
    size += text.length;
  });
  if (chunk.length) chunks.push(chunk);

  const out = new Array(texts.length);
  let next = 0;
  async function worker() {
    while (next < chunks.length) {
      const indexes = chunks[next++];
      const translated = await translateChunk(indexes.map((i) => texts[i]), settings);
      indexes.forEach((i, k) => { out[i] = translated[k]; });
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, worker));
  return out;
}

export async function geminiExplain(term, context, englishHint, settings) {
  return generate({
    apiKey: settings.geminiKey,
    model: settings.geminiModel,
    temperature: 0.4,
    prompt: [
      `Explain the English word or phrase "${term}" to an Indian student.`,
      context ? `It appeared in: "${context.slice(0, 400)}". Explain the meaning used there.` : "",
      englishHint ? `Dictionary definition: "${englishHint}".` : "",
      "hindiWord: closest Hindi word in Roman letters. hinglishMeaning: short meaning in casual Hinglish.",
      "hinglishExplanation: 2-3 simple casual Hinglish sentences on when and how it's used.",
      "englishMeaning: simple English definition. example: natural English sentence. exampleHinglish: same sentence in casual Hinglish.",
      "synonyms: up to 5 English synonyms."
    ].filter(Boolean).join("\n"),
    schema: {
      type: "OBJECT",
      properties: {
        hindiWord: { type: "STRING" }, hinglishMeaning: { type: "STRING" }, hinglishExplanation: { type: "STRING" },
        englishMeaning: { type: "STRING" }, example: { type: "STRING" }, exampleHinglish: { type: "STRING" },
        synonyms: { type: "ARRAY", items: { type: "STRING" } }
      },
      required: ["hindiWord", "hinglishMeaning", "hinglishExplanation", "englishMeaning", "example", "exampleHinglish"]
    }
  });
}
