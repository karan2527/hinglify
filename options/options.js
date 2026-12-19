import { MESSAGES } from "../utils/constants.js";
import { applyTheme, getTheme, setTheme } from "../utils/theme.js";
import { getSettings, updateSettings } from "../utils/settings.js";
import { onDeviceStatus, setUpOnDevice } from "../utils/ondevice.js";

const $ = (selector) => document.querySelector(selector);
const status = $("#status");
const themeToggle = $("#theme-toggle");
const setStatus = (message) => { status.textContent = message; };

const STATE_TEXT = {
  available: "Ready",
  downloadable: "Download needed",
  downloading: "Downloading…",
  unavailable: "Not supported here"
};

function setThemeButton(theme) {
  themeToggle.textContent = theme === "dark" ? "☀" : "☾";
  themeToggle.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
}

async function showEngineStatus() {
  const result = await onDeviceStatus();
  for (const key of ["ai", "translator"]) {
    const chip = document.querySelector(`[data-status="${key}"]`);
    const state = String(result[key]);
    chip.dataset.state = state;
    chip.textContent = STATE_TEXT[state] || state;
  }
  const needsDownload = [result.ai, result.translator].some((s) => s === "downloadable" || s === "downloading");
  $("#setup").hidden = !needsDownload;
  return result;
}

function renderSites(sites) {
  const list = $("#sites");
  list.replaceChildren(...sites.map((site) => {
    const li = document.createElement("li");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.addEventListener("click", async () => {
      const next = await chrome.runtime.sendMessage({ type: MESSAGES.SET_SITE_ALWAYS, hostname: site, on: false });
      renderSites(next.alwaysSites);
    });
    li.append(site, remove);
    return li;
  }));
  $("#no-sites").hidden = sites.length > 0;
}

async function init() {
  const theme = await getTheme();
  applyTheme(theme);
  setThemeButton(theme);
  const settings = await getSettings();
  const radio = document.querySelector(`input[name="engine"][value="${settings.engine}"]`);
  if (radio) radio.checked = true;
  $("#bubble").checked = settings.selectionBubble;
  $("#everywhere").checked = settings.everywhere && await chrome.permissions.contains({ origins: ["<all_urls>"] });
  renderSites(settings.alwaysSites);
  $("#gemini-key").value = settings.geminiKey;
  showKeyState(settings.geminiKey);
  await showEngineStatus();
}

function showKeyState(key) {
  const chip = $("#gemini-chip");
  chip.textContent = key ? "Key saved" : "No key yet";
  chip.dataset.state = key ? "available" : "unavailable";
}

$("#save-key").addEventListener("click", async () => {
  const key = $("#gemini-key").value.trim();
  await updateSettings({ geminiKey: key });
  showKeyState(key);
  if (!key) return setStatus("Key removed.");
  setStatus("Key saved. Testing…");
  try {
    const response = await chrome.runtime.sendMessage({ type: MESSAGES.TRANSLATE, texts: ["From this we understand that the model works."] });
    if (response?.error) throw new Error(response.error);
    setStatus(`Working (${response.engine}): ${response.texts[0]}`);
  } catch (error) { setStatus(`Error: ${error.message}`); }
});

document.querySelectorAll('input[name="engine"]').forEach((input) => {
  input.addEventListener("change", async () => {
    await updateSettings({ engine: input.value });
    setStatus("Saved.");
  });
});

$("#bubble").addEventListener("change", (event) => updateSettings({ selectionBubble: event.target.checked }));

$("#everywhere").addEventListener("change", async (event) => {
  const on = event.target.checked;
  if (on) {
    const granted = await chrome.permissions.request({ origins: ["<all_urls>"] }).catch(() => false);
    if (!granted) { event.target.checked = false; return setStatus("Access to all sites was not granted."); }
  } else {
    await chrome.permissions.remove({ origins: ["<all_urls>"] }).catch(() => {});
  }
  await updateSettings({ everywhere: on });
  await chrome.runtime.sendMessage({ type: MESSAGES.SYNC_EVERYWHERE });
  setStatus(on ? "The meaning bubble now works on every site (reload open tabs)." : "Turned off for other sites.");
});

$("#setup").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  setStatus("Starting download… keep this tab open.");
  const progress = {};
  const results = await setUpOnDevice((label, percent) => {
    progress[label] = percent;
    setStatus(Object.entries(progress).map(([name, value]) => `${name}: ${value}%`).join("\n"));
  });
  setStatus(`On-device AI: ${results.ai}\nHindi translator: ${results.translator}`);
  button.disabled = false;
  await showEngineStatus();
});

$("#test").addEventListener("click", async () => {
  setStatus("Testing…");
  try {
    const response = await chrome.runtime.sendMessage({ type: MESSAGES.TRANSLATE, texts: ["From this we understand that the model works."] });
    if (response?.error) throw new Error(response.error);
    setStatus(`Result (${response.engine}): ${response.texts[0]}`);
  } catch (error) { setStatus(`Error: ${error.message}`); }
});

$("#clear-cache").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: MESSAGES.CLEAR_CACHE });
  setStatus("Saved translations cleared.");
});

themeToggle.addEventListener("click", async () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  await setTheme(next);
  applyTheme(next);
  setThemeButton(next);
});

init().catch((error) => setStatus(`Error: ${error.message}`));
