import { MESSAGES, ENGINE_LABELS } from "../utils/constants.js";
import { applyTheme, getTheme, setTheme } from "../utils/theme.js";
import { updateSettings } from "../utils/settings.js";

const $ = (selector) => document.querySelector(selector);
const toggle = $("#toggle");
const status = $("#status");
const headerStatus = $("#header-status");
const themeToggle = $("#theme-toggle");
const progress = $("#progress");
const count = $("#count");
const engineChip = $("#engine-chip");
const bubbleToggle = $("#bubble-toggle");
const siteToggle = $("#site-toggle");
const lookupForm = $("#lookup-form");
const lookupInput = $("#lookup-input");
const lookupResult = $("#lookup-result");
let tabId;
let hostname = "";
let statsTimer = null;

function showStatus(text, kind = "") {
  status.textContent = text;
  headerStatus.textContent = text;
  headerStatus.title = text;
  headerStatus.className = `status-pill ${kind}`;
}
function showError(error) {
  showStatus(`Error: ${error}`, "error");
  progress.hidden = true;
}

function setThemeButton(theme) {
  themeToggle.textContent = theme === "dark" ? "☀" : "☾";
  themeToggle.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
}

async function refreshStats() {
  if (!tabId) return;
  const stats = await chrome.tabs.sendMessage(tabId, { type: MESSAGES.GET_STATS }).catch(() => null);
  if (!stats) return;
  count.textContent = `${stats.count} block${stats.count === 1 ? "" : "s"} converted`;
  progress.hidden = !stats.translating;
  if (stats.enabled) showStatus(stats.translating ? "Converting…" : stats.peeking ? "Showing original" : "On", stats.translating ? "" : "active");
  if (stats.engine) engineChip.textContent = `Engine: ${ENGINE_LABELS[stats.engine] || stats.engine}`;
}

async function refreshEngine() {
  const engine = await chrome.runtime.sendMessage({ type: MESSAGES.ENGINE_STATUS }).catch(() => null);
  if (!engine || engine.error) return;
  const label = engine.selected === "auto" ? `Auto · ${engine.activeLabel}` : engine.activeLabel;
  engineChip.textContent = `Engine: ${label}`;
  engineChip.title = `On-device AI: ${engine.ai} · Offline translator: ${engine.translator}`;
}

async function init() {
  const theme = await getTheme();
  applyTheme(theme);
  setThemeButton(theme);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id;
  const state = await chrome.runtime.sendMessage({ type: MESSAGES.GET_STATE, tabId });
  if (state?.error) throw new Error(state.error);
  hostname = state.hostname;
  toggle.checked = Boolean(state.enabled);
  bubbleToggle.checked = state.settings.selectionBubble;
  $("#speed-hint").hidden = Boolean(state.settings.geminiKey) || !["auto", "gemini"].includes(state.settings.engine);
  siteToggle.checked = state.alwaysOn;
  $("#site-name").textContent = hostname || "this site";
  if (!state.supported) {
    toggle.disabled = true;
    siteToggle.disabled = true;
    $("#hero-copy").textContent = "Chrome doesn't let extensions change this page. Open a normal website to use Hinglify.";
    showStatus("Not supported");
  } else {
    showStatus(toggle.checked ? "On" : "Idle", toggle.checked ? "active" : "");
    // Load the content script so the selection bubble works on this tab right away.
    chrome.runtime.sendMessage({ type: MESSAGES.ENSURE_CONTENT, tabId }).catch(() => {});
  }
  refreshEngine();
  refreshStats();
  statsTimer = setInterval(refreshStats, 700);
}

toggle.addEventListener("change", async () => {
  toggle.disabled = true;
  showStatus(toggle.checked ? "Starting…" : "Restoring…");
  progress.hidden = !toggle.checked;
  try {
    const response = await chrome.runtime.sendMessage({ type: MESSAGES.SET_ENABLED, tabId, enabled: toggle.checked });
    if (response?.error) { toggle.checked = !toggle.checked; return showError(response.error); }
    showStatus(toggle.checked ? "On" : "Idle", toggle.checked ? "active" : "");
    if (!toggle.checked) count.textContent = "0 blocks converted";
  } catch (error) {
    toggle.checked = !toggle.checked;
    showError(error.message);
  } finally {
    toggle.disabled = false;
  }
});

bubbleToggle.addEventListener("change", () => updateSettings({ selectionBubble: bubbleToggle.checked }));

siteToggle.addEventListener("change", async () => {
  const on = siteToggle.checked;
  if (on) {
    // Needs access to this site so Hinglify can convert it on every visit.
    const granted = await chrome.permissions.request({ origins: [`*://${hostname}/*`] }).catch(() => false);
    if (!granted) { siteToggle.checked = false; return showError("Site access was not granted."); }
  }
  await chrome.runtime.sendMessage({ type: MESSAGES.SET_SITE_ALWAYS, hostname, on });
  if (on && !toggle.checked) { toggle.checked = true; toggle.dispatchEvent(new Event("change")); }
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderMeaning(m) {
  const parts = [el("h3", "", m.term)];
  if (m.phonetic) parts.push(el("span", "muted", m.phonetic));
  const hi = m.hinglish;
  if (hi) {
    parts.push(el("h4", "", "Hinglish mein"));
    if (hi.hindiWord) {
      const chips = el("p");
      chips.append(el("span", "chip accent", hi.hindiWord));
      if (hi.devanagari) chips.append(" ", el("span", "chip", hi.devanagari));
      parts.push(chips);
    }
    if (hi.meaning) parts.push(el("p", "", hi.meaning));
    if (hi.explanation) parts.push(el("p", "", hi.explanation));
    if (hi.exampleHinglish) parts.push(el("p", "example", `“${hi.exampleHinglish}”`));
  }
  const def = m.englishSimple || m.meanings?.[0]?.definitions?.[0]?.definition;
  if (def) {
    parts.push(el("h4", "", `In English${m.meanings?.[0] ? ` · ${m.meanings[0].partOfSpeech}` : ""}`));
    parts.push(el("p", "", def));
    const example = m.meanings?.[0]?.definitions?.find((d) => d.example)?.example || hi?.example;
    if (example) parts.push(el("p", "example", `“${example}”`));
  }
  if (m.synonyms?.length) parts.push(el("h4", "", "Similar"), el("p", "", m.synonyms.join(", ")));
  if (parts.length === 1) parts.push(el("p", "", "No meaning found."));
  lookupResult.replaceChildren(...parts);
}

lookupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = lookupInput.value.trim();
  if (!text) return;
  const button = lookupForm.querySelector("button");
  button.disabled = true;
  lookupResult.hidden = false;
  lookupResult.replaceChildren(el("p", "muted", "Samjha raha hoon… (explaining)"));
  try {
    const response = await chrome.runtime.sendMessage({ type: MESSAGES.LOOKUP, text });
    if (response?.error) throw new Error(response.error);
    renderMeaning(response.meaning);
  } catch (error) {
    lookupResult.replaceChildren(el("p", "error", error.message));
  } finally {
    button.disabled = false;
  }
});

themeToggle.addEventListener("click", async () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  await setTheme(next);
  applyTheme(next);
  setThemeButton(next);
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type !== MESSAGES.STATUS) return;
  if (message.status === "error") showError(message.message);
  if (message.status === "done") refreshStats();
});
$("#speed-hint").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("#settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
window.addEventListener("pagehide", () => clearInterval(statsTimer));
init().catch((error) => showError(error.message));
