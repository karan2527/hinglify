import { DEFAULTS, ENGINES } from "../utils/constants.js";
import { getSettings } from "../utils/settings.js";
import { cloudTranslate, cloudTranslateBatch } from "./engines/cloud.js";
import { geminiTranslateBatch, geminiExplain } from "./engines/gemini.js";
import { cacheGet, cacheSet } from "./cache.js";

let creatingOffscreen = null;

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument?.()) return;
  creatingOffscreen ||= chrome.offscreen.createDocument({
    url: "offscreen/offscreen.html",
    reasons: ["DOM_PARSER"],
    justification: "Runs Chrome's built-in on-device AI (Prompt and Translator APIs), which service workers cannot use."
  }).finally(() => { creatingOffscreen = null; });
  await creatingOffscreen;
}

async function offscreen(action, payload = {}) {
  await ensureOffscreen();
  const response = await chrome.runtime.sendMessage({ target: "offscreen", action, ...payload });
  if (!response) throw new Error("The on-device engine did not answer.");
  if (response.error) throw new Error(response.error);
  return response.result;
}

export async function onDeviceStatus() {
  try {
    return await offscreen("status");
  } catch {
    return { ai: "unavailable", translator: "unavailable" };
  }
}

/** Which engines to try, in order, for the user's setting. */
async function engineChain() {
  const settings = await getSettings();
  const { engine } = settings;
  const hasGemini = Boolean(settings.geminiKey);
  if (engine === ENGINES.CLOUD) return [ENGINES.CLOUD];
  if (engine === ENGINES.GEMINI) return hasGemini ? [ENGINES.GEMINI, ENGINES.CLOUD] : [ENGINES.CLOUD];
  const status = await onDeviceStatus();
  const ready = (state) => state === "available";
  if (engine === ENGINES.AI) return ready(status.ai) ? [ENGINES.AI, ENGINES.CLOUD] : [ENGINES.CLOUD];
  if (engine === ENGINES.CHROME_TRANSLATOR) {
    return ready(status.translator) ? [ENGINES.CHROME_TRANSLATOR, ENGINES.CLOUD] : [ENGINES.CLOUD];
  }
  // Auto: fastest natural Hinglish first, then on-device AI, the free API, and the offline translator.
  const chain = [];
  if (hasGemini) chain.push(ENGINES.GEMINI);
  if (ready(status.ai)) chain.push(ENGINES.AI);
  chain.push(ENGINES.CLOUD);
  if (ready(status.translator)) chain.push(ENGINES.CHROME_TRANSLATOR);
  return chain;
}

export async function activeEngine() {
  return (await engineChain())[0];
}

const runners = {
  [ENGINES.GEMINI]: async (texts) => geminiTranslateBatch(texts, await getSettings()),
  [ENGINES.AI]: (texts) => offscreen("ai-translate", { texts }),
  [ENGINES.CHROME_TRANSLATOR]: (texts) => offscreen("translator-translate", { texts }),
  [ENGINES.CLOUD]: (texts) => cloudTranslateBatch(texts)
};

/** Translate strings in order. Uses the cache, then falls through the engine chain. */
export async function translateBatch(texts) {
  if (!Array.isArray(texts) || texts.some((text) => typeof text !== "string")) {
    throw new TypeError("Translation input must be an array of strings.");
  }
  const chain = await engineChain();
  const unique = [...new Set(texts)];
  const done = new Map();
  // Only reuse saved results from the preferred engine, so a better engine replaces older, weaker output.
  for (const text of unique) {
    const hit = await cacheGet(chain[0], text);
    if (hit !== undefined) done.set(text, hit);
  }
  let pending = unique.filter((text) => !done.has(text));
  let lastError = null;
  let usedEngine = done.size ? chain[0] : null;
  for (const engine of chain) {
    if (!pending.length) break;
    try {
      const results = await runners[engine](pending);
      for (let index = 0; index < pending.length; index += 1) {
        const value = typeof results[index] === "string" && results[index].trim() ? results[index] : null;
        if (value) {
          done.set(pending[index], value);
          await cacheSet(engine, pending[index], value);
        }
      }
      if (pending.some((text) => done.has(text))) usedEngine ||= engine;
      pending = pending.filter((text) => !done.has(text));
    } catch (error) {
      lastError = error;
      console.warn(`Hinglify engine ${engine} failed:`, error.message);
    }
  }
  if (pending.length) throw lastError || new Error("No translation engine could translate this text.");
  return { texts: texts.map((text) => done.get(text)), engine: usedEngine || chain[0] };
}

async function dictionary(word) {
  try {
    const response = await fetch(DEFAULTS.dictionaryUrl + encodeURIComponent(word.toLowerCase()));
    if (!response.ok) return null;
    const [entry] = await response.json();
    if (!entry) return null;
    const audio = entry.phonetics?.find((p) => p.audio)?.audio || "";
    const phonetic = entry.phonetic || entry.phonetics?.find((p) => p.text)?.text || "";
    const meanings = (entry.meanings || []).slice(0, 3).map((meaning) => ({
      partOfSpeech: meaning.partOfSpeech,
      definitions: meaning.definitions.slice(0, 2).map((d) => ({ definition: d.definition, example: d.example || "" }))
    }));
    const synonyms = [...new Set((entry.meanings || []).flatMap((m) => [
      ...(m.synonyms || []), ...m.definitions.flatMap((d) => d.synonyms || [])
    ]))].slice(0, 6);
    return { phonetic, audio, meanings, synonyms };
  } catch {
    return null;
  }
}

/**
 * Meaning of a selected word or phrase, in English and Hinglish.
 * English comes from the free dictionary API; Hinglish from on-device AI when ready,
 * otherwise from the free translation API (or Chrome's offline translator).
 */
export async function lookup(rawTerm, context = "") {
  const term = String(rawTerm || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!term) throw new Error("Select a word first.");
  const isWord = term.split(" ").length <= 3;
  const english = isWord ? await dictionary(term) : null;
  const firstDefinition = english?.meanings?.[0]?.definitions?.[0]?.definition || "";
  const result = {
    term,
    phonetic: english?.phonetic || "",
    audio: english?.audio || "",
    meanings: english?.meanings || [],
    synonyms: english?.synonyms || [],
    hinglish: null,
    source: []
  };
  if (english) result.source.push("Free Dictionary API");

  const settings = await getSettings();
  const { engine } = settings;
  const useGemini = settings.geminiKey && [ENGINES.AUTO, ENGINES.GEMINI].includes(engine);
  const status = useGemini ? { ai: "unavailable", translator: "unavailable" } : await onDeviceStatus();
  if (useGemini || (status.ai === "available" && engine !== ENGINES.CLOUD)) {
    try {
      const ai = useGemini
        ? await geminiExplain(term, context, firstDefinition, settings)
        : await offscreen("ai-explain", { term, context, englishHint: firstDefinition });
      result.hinglish = {
        hindiWord: ai.hindiWord, meaning: ai.hinglishMeaning, explanation: ai.hinglishExplanation,
        example: ai.example, exampleHinglish: ai.exampleHinglish
      };
      result.englishSimple = ai.englishMeaning;
      if (!result.synonyms.length) result.synonyms = ai.synonyms || [];
      result.source.push(useGemini ? "Gemini" : "On-device AI");
      return result;
    } catch (error) {
      console.warn("Hinglify AI explain failed:", error.message);
    }
  }

  const hinglish = {};
  try {
    const hindi = await cloudTranslate(term, "en-to-hi");
    hinglish.hindiWord = hindi.roman;
    hinglish.devanagari = hindi.devanagari;
    if (firstDefinition) hinglish.explanation = (await cloudTranslate(firstDefinition)).roman;
    else hinglish.meaning = (await cloudTranslate(term)).roman;
    const example = english?.meanings?.flatMap((m) => m.definitions).find((d) => d.example)?.example;
    if (example) {
      hinglish.example = example;
      hinglish.exampleHinglish = (await cloudTranslate(example)).roman;
    }
    result.source.push("englishtohinglish.com");
  } catch (error) {
    if (status.translator === "available") {
      const hindi = await offscreen("translator-hindi", { text: term });
      hinglish.hindiWord = hindi.roman;
      hinglish.devanagari = hindi.devanagari;
      if (firstDefinition) hinglish.explanation = (await offscreen("translator-hindi", { text: firstDefinition })).roman;
      result.source.push("Chrome offline translator");
    } else if (!english) {
      throw new Error(`Could not find a meaning: ${error.message}`);
    }
  }
  result.hinglish = Object.keys(hinglish).length ? hinglish : null;
  return result;
}
