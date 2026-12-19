export const MESSAGES = Object.freeze({
  GET_STATE: "get-state",
  SET_ENABLED: "set-enabled",
  TRANSLATE: "translate",
  CONTENT_READY: "content-ready",
  STATUS: "status",
  ENSURE_CONTENT: "ensure-content",
  LOOKUP: "lookup",
  ENGINE_STATUS: "engine-status",
  SHOW_MEANING: "show-meaning",
  GET_STATS: "get-stats",
  PING: "ping",
  SET_SITE_ALWAYS: "set-site-always",
  SYNC_EVERYWHERE: "sync-everywhere",
  CLEAR_CACHE: "clear-cache"
});

export const ENGINES = Object.freeze({
  AUTO: "auto",
  GEMINI: "gemini",
  AI: "ondevice-ai",
  CHROME_TRANSLATOR: "chrome-translator",
  CLOUD: "cloud"
});

export const ENGINE_LABELS = Object.freeze({
  [ENGINES.AUTO]: "Auto",
  [ENGINES.GEMINI]: "Gemini (free key)",
  [ENGINES.AI]: "On-device AI",
  [ENGINES.CHROME_TRANSLATOR]: "Chrome offline translator",
  [ENGINES.CLOUD]: "Free cloud API"
});

export const DEFAULTS = Object.freeze({
  batchMaxItems: 8,
  batchMaxCharacters: 2000,
  minimumWords: 4,
  apiUrl: "https://englishtohinglish.com/api/v1/translate",
  apiMode: "en-to-hinglish",
  dictionaryUrl: "https://api.dictionaryapi.dev/api/v2/entries/en/",
  maxRetries: 2,
  maxRequestsPerMinute: 28,
  cacheMaxEntries: 1500
});

export const DEFAULT_SETTINGS = Object.freeze({
  engine: ENGINES.AUTO,
  selectionBubble: true,
  everywhere: false,
  alwaysSites: [],
  geminiKey: "",
  geminiModel: "gemini-flash-lite-latest"
});
