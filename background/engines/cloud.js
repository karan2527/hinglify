import { DEFAULTS } from "../../utils/constants.js";

// Free public API: https://englishtohinglish.com/free-api (no key, 30 req/min, 2,000 chars/request).
const requestTimes = [];

/**
 * Translate one string. Returns { roman, devanagari }.
 * mode: "en-to-hinglish" (default) or "en-to-hi" (pure Hindi, gives both scripts).
 */
export async function cloudTranslate(text, mode = DEFAULTS.apiMode) {
  if (text.length > DEFAULTS.batchMaxCharacters) {
    throw new Error("A text block is longer than the API's 2,000-character limit.");
  }

  for (let attempt = 0; attempt <= DEFAULTS.maxRetries; attempt += 1) {
    await waitForRateLimit();
    let response;
    try {
      response = await fetch(DEFAULTS.apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, mode })
      });
    } catch {
      if (attempt === DEFAULTS.maxRetries) throw new Error("Could not reach the translation service.");
      await delay(500 * 2 ** attempt);
      continue;
    }

    const body = await response.json().catch(() => null);
    if (response.ok && body?.success && typeof body.data?.roman === "string") {
      return { roman: body.data.roman, devanagari: body.data.devanagari || "" };
    }

    if (response.status === 429 && attempt < DEFAULTS.maxRetries) {
      const seconds = Number(body?.retryAfterSeconds || body?.meta?.rateLimitResetSeconds || 2);
      await delay(Math.min(seconds * 1000, 65000));
      continue;
    }
    if (response.status === 400) throw new Error(body?.message || "The translation request was invalid.");
    if (response.status >= 500 && attempt < DEFAULTS.maxRetries) {
      await delay(1000 * 2 ** attempt);
      continue;
    }
    if (response.status === 429) throw new Error("The free API limit was reached. Try again in a minute.");
    if (response.status >= 500) throw new Error("The translation service is temporarily unavailable.");
    throw new Error(body?.message || body?.error || "The translation service returned an unexpected response.");
  }
  throw new Error("Translation failed after retries.");
}

export async function cloudTranslateBatch(texts) {
  const results = [];
  for (let index = 0; index < texts.length; index += DEFAULTS.batchMaxItems) {
    const group = texts.slice(index, index + DEFAULTS.batchMaxItems);
    const translated = await Promise.all(group.map((text) => cloudTranslate(text)));
    results.push(...translated.map((item) => item.roman));
  }
  return results;
}

async function waitForRateLimit() {
  const now = Date.now();
  while (requestTimes[0] && requestTimes[0] <= now - 60000) requestTimes.shift();
  const windowWait = requestTimes.length >= DEFAULTS.maxRequestsPerMinute
    ? Math.max(0, requestTimes[0] + 60000 - now)
    : 0;
  await delay(windowWait);
  requestTimes.push(Date.now());
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
