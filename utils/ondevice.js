/**
 * Chrome's built-in, on-device AI (free, offline, no rate limits).
 *  - Prompt API (Gemini Nano): natural, code-mixed Hinglish and word explanations.
 *  - Translator API: English -> Hindi, then romanized locally into Hinglish spelling.
 * Works in extension pages (popup, options, offscreen document), not in the service worker.
 */
import { devanagariToRoman } from "./devanagari-to-roman.js";

export const LM_OPTIONS = Object.freeze({
  expectedInputs: [{ type: "text", languages: ["en"] }],
  expectedOutputs: [{ type: "text", languages: ["en"] }]
});
const TRANSLATOR_OPTIONS = Object.freeze({ sourceLanguage: "en", targetLanguage: "hi" });

const HINGLISH_SYSTEM_PROMPT = [
  "You convert English text into natural, everyday Hinglish: Hindi written in Roman (Latin) letters,",
  "mixed with common English words the way young Indians text and talk.",
  "Example: \"Please save your work before closing the app.\" -> \"Please app band karne se pehle apna kaam save kar lo.\"",
  "Keep names, brands, numbers, URLs, code and technical terms unchanged.",
  "Never use Devanagari script. Never add explanations. Keep the meaning and tone exactly."
].join(" ");

let baseSession = null;
let translator = null;

const hasLanguageModel = () => typeof self.LanguageModel !== "undefined";
const hasTranslator = () => typeof self.Translator !== "undefined";

export async function onDeviceStatus() {
  const ai = hasLanguageModel()
    ? await self.LanguageModel.availability(LM_OPTIONS).catch(() => "unavailable")
    : "unavailable";
  const translatorState = hasTranslator()
    ? await self.Translator.availability(TRANSLATOR_OPTIONS).catch(() => "unavailable")
    : "unavailable";
  return { ai, translator: translatorState };
}

/** Download the models. Must be called from a click (user activation). */
export async function setUpOnDevice(onProgress = () => {}) {
  const monitor = (label) => (m) => m.addEventListener("downloadprogress", (event) => {
    onProgress(label, Math.round((event.loaded || 0) * 100));
  });
  const results = {};
  if (hasLanguageModel()) {
    try {
      baseSession = await createSession(monitor("On-device AI"));
      results.ai = "available";
    } catch (error) { results.ai = `failed: ${error.message}`; }
  } else results.ai = "unavailable";
  if (hasTranslator()) {
    try {
      translator = await self.Translator.create({ ...TRANSLATOR_OPTIONS, monitor: monitor("Hindi translator") });
      results.translator = "available";
    } catch (error) { results.translator = `failed: ${error.message}`; }
  } else results.translator = "unavailable";
  return results;
}

function createSession(monitor) {
  return self.LanguageModel.create({
    ...LM_OPTIONS,
    ...(monitor ? { monitor } : {}),
    initialPrompts: [{ role: "system", content: HINGLISH_SYSTEM_PROMPT }]
  });
}

async function freshSession() {
  baseSession ||= await createSession();
  return baseSession.clone();
}

/** Natural Hinglish via Gemini Nano. Returns an array with one string per input. */
export async function aiTranslateBatch(texts) {
  const session = await freshSession();
  try {
    const schema = { type: "array", items: { type: "string" }, minItems: texts.length, maxItems: texts.length };
    const raw = await session.prompt(
      `Convert each item of this JSON array to Hinglish. Reply with a JSON array of the same length and order.\n${JSON.stringify(texts)}`,
      { responseConstraint: schema }
    );
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === texts.length && parsed.every((t) => typeof t === "string")) {
      return parsed;
    }
  } catch {
    // fall through to one-by-one
  } finally {
    session.destroy?.();
  }
  const results = [];
  for (const text of texts) {
    const single = await freshSession();
    try { results.push((await single.prompt(`Convert to Hinglish:\n${text}`)).trim()); }
    finally { single.destroy?.(); }
  }
  return results;
}

/** Hindi via Chrome's offline translator, then romanized. */
export async function translatorTranslateBatch(texts) {
  translator ||= await self.Translator.create(TRANSLATOR_OPTIONS);
  const out = [];
  for (const text of texts) out.push(devanagariToRoman(await translator.translate(text)));
  return out;
}

export async function translatorHindi(text) {
  translator ||= await self.Translator.create(TRANSLATOR_OPTIONS);
  const devanagari = await translator.translate(text);
  return { devanagari, roman: devanagariToRoman(devanagari) };
}

/** A friendly bilingual explanation of a word or phrase, using its sentence for context. */
export async function aiExplain(term, context = "", englishHint = "") {
  const session = await freshSession();
  try {
    const schema = {
      type: "object",
      properties: {
        hindiWord: { type: "string" },
        hinglishMeaning: { type: "string" },
        hinglishExplanation: { type: "string" },
        englishMeaning: { type: "string" },
        example: { type: "string" },
        exampleHinglish: { type: "string" },
        synonyms: { type: "array", items: { type: "string" }, maxItems: 5 }
      },
      required: ["hindiWord", "hinglishMeaning", "hinglishExplanation", "englishMeaning", "example", "exampleHinglish"]
    };
    const prompt = [
      `Explain the English word or phrase "${term}" to an Indian student.`,
      context ? `It appeared in this sentence: "${context.slice(0, 400)}". Explain the meaning used there.` : "",
      englishHint ? `Dictionary definition: "${englishHint}".` : "",
      "hindiWord: the closest Hindi word written in Roman letters.",
      "hinglishMeaning: a short meaning in Hinglish (Roman letters).",
      "hinglishExplanation: 2-3 simple sentences in Hinglish explaining when and how it is used.",
      "englishMeaning: a clear, simple English definition.",
      "example: one natural English example sentence. exampleHinglish: the same sentence in Hinglish.",
      "synonyms: up to 5 English synonyms."
    ].filter(Boolean).join("\n");
    return JSON.parse(await session.prompt(prompt, { responseConstraint: schema }));
  } finally {
    session.destroy?.();
  }
}
