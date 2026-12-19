import { DEFAULTS } from "../utils/constants.js";

// Translations survive service-worker restarts, so repeat visits cost no API calls.
const KEY = "translationCache";
let memory = null;
let saveTimer = null;

async function load() {
  if (memory) return memory;
  const result = await chrome.storage.local.get(KEY);
  memory = new Map(Object.entries(result[KEY] || {}));
  return memory;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    while (memory.size > DEFAULTS.cacheMaxEntries) memory.delete(memory.keys().next().value);
    await chrome.storage.local.set({ [KEY]: Object.fromEntries(memory) });
  }, 1000);
}

export async function cacheGet(engine, text) {
  return (await load()).get(`${engine}|${text}`);
}

export async function cacheSet(engine, text, value) {
  const map = await load();
  const key = `${engine}|${text}`;
  map.delete(key);
  map.set(key, value);
  scheduleSave();
}

export async function cacheClear() {
  memory = new Map();
  await chrome.storage.local.remove(KEY);
}
