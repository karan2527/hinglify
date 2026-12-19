import { MESSAGES, ENGINE_LABELS } from "../utils/constants.js";
import { translateBatch, lookup, onDeviceStatus, activeEngine } from "./engine.js";
import { cacheClear } from "./cache.js";
import { getSettings, updateSettings, hostnameOf } from "../utils/settings.js";
import { getTabState, setTabState, clearTabState } from "../utils/storage.js";

const EVERYWHERE_SCRIPT_ID = "hinglify-everywhere";

const restrictedPage = (url = "") =>
  !/^(https?|file):/.test(url) || /chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(url);

async function sendToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    if (!/Receiving end does not exist|Extension context invalidated|message port closed/.test(String(error?.message))) throw error;
    return null;
  }
}

async function injectContentScript(tab) {
  if (!tab?.id || restrictedPage(tab.url)) {
    throw new Error("This page does not allow extensions to modify its content.");
  }
  const alive = await sendToTab(tab.id, { type: MESSAGES.PING });
  if (alive?.pong) return;
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/content.js"] });
}

async function setEnabled(tab, enabled) {
  if (!tab?.id) throw new Error("No active tab was found.");
  if (restrictedPage(tab.url)) throw new Error("This page does not allow Hinglify.");
  await setTabState(tab.id, enabled);
  if (enabled) await injectContentScript(tab);
  await sendToTab(tab.id, { type: MESSAGES.SET_ENABLED, enabled });
  return { enabled };
}

async function isAlwaysSite(url) {
  const host = hostnameOf(url);
  if (!host) return false;
  const { alwaysSites } = await getSettings();
  return alwaysSites.includes(host);
}

async function showMeaning(tab, text) {
  await injectContentScript(tab);
  await sendToTab(tab.id, { type: MESSAGES.SHOW_MEANING, text });
}

/** Registers or removes the content script that shows the meaning bubble on every site. */
async function syncEverywhere() {
  const { everywhere } = await getSettings();
  const granted = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [EVERYWHERE_SCRIPT_ID] });
  if (everywhere && granted && !existing.length) {
    await chrome.scripting.registerContentScripts([{
      id: EVERYWHERE_SCRIPT_ID, matches: ["<all_urls>"], js: ["content/content.js"], runAt: "document_idle"
    }]);
  } else if ((!everywhere || !granted) && existing.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [EVERYWHERE_SCRIPT_ID] });
  }
  return { everywhere: everywhere && granted };
}

const handlers = {
  async [MESSAGES.GET_STATE](message, sender) {
    const tabId = message.tabId ?? sender.tab?.id;
    const tab = tabId ? await chrome.tabs.get(tabId) : null;
    const settings = await getSettings();
    const host = hostnameOf(tab?.url);
    return {
      enabled: tabId ? await getTabState(tabId) : false,
      supported: !restrictedPage(tab?.url),
      hostname: host,
      alwaysOn: settings.alwaysSites.includes(host),
      settings
    };
  },
  async [MESSAGES.SET_ENABLED](message, sender) {
    const tabId = message.tabId ?? sender.tab?.id;
    return setEnabled(await chrome.tabs.get(tabId), Boolean(message.enabled));
  },
  async [MESSAGES.ENSURE_CONTENT](message) {
    const tab = await chrome.tabs.get(message.tabId);
    if (restrictedPage(tab.url)) return { supported: false };
    await injectContentScript(tab);
    return { supported: true };
  },
  async [MESSAGES.TRANSLATE](message) {
    return translateBatch(message.texts);
  },
  async [MESSAGES.LOOKUP](message) {
    return { meaning: await lookup(message.text, message.context) };
  },
  async [MESSAGES.ENGINE_STATUS]() {
    const [status, active, settings] = await Promise.all([onDeviceStatus(), activeEngine(), getSettings()]);
    return { ...status, active, activeLabel: ENGINE_LABELS[active], selected: settings.engine };
  },
  async [MESSAGES.CONTENT_READY](_message, sender) {
    const tab = sender.tab;
    if (!tab?.id) return { enabled: false };
    let enabled = await getTabState(tab.id);
    if (!enabled && await isAlwaysSite(tab.url)) {
      enabled = true;
      await setTabState(tab.id, true);
    }
    return { enabled, settings: await getSettings() };
  },
  async [MESSAGES.STATUS]() {
    return { received: true };
  },
  async [MESSAGES.SET_SITE_ALWAYS](message) {
    const { alwaysSites } = await getSettings();
    const set = new Set(alwaysSites);
    if (message.on) set.add(message.hostname); else set.delete(message.hostname);
    return updateSettings({ alwaysSites: [...set] });
  },
  async [MESSAGES.SYNC_EVERYWHERE]() {
    return syncEverywhere();
  },
  async [MESSAGES.CLEAR_CACHE]() {
    await cacheClear();
    return { cleared: true };
  }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === "offscreen") return false;
  const handler = handlers[message?.type];
  if (!handler) return false;
  handler(message, sender).then(sendResponse).catch((error) => sendResponse({ error: error.message }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "hinglify-meaning", title: "Hinglify: meaning of “%s”", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "hinglify-translate-selection", title: "Hinglify: convert selection to Hinglish", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "hinglify-toggle-page", title: "Hinglify: toggle Hinglish for this page", contexts: ["page"] });
  });
  syncEverywhere().catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === "hinglify-meaning") await showMeaning(tab, info.selectionText);
    if (info.menuItemId === "hinglify-translate-selection") {
      await injectContentScript(tab);
      await sendToTab(tab.id, { type: MESSAGES.SHOW_MEANING, text: info.selectionText, mode: "translate" });
    }
    if (info.menuItemId === "hinglify-toggle-page") await setEnabled(tab, !(await getTabState(tab.id)));
  } catch (error) {
    console.warn("Hinglify menu action failed:", error.message);
  }
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!tab?.id) return;
  try {
    if (command === "toggle-hinglify") await setEnabled(tab, !(await getTabState(tab.id)));
    if (command === "show-meaning") await showMeaning(tab, "");
  } catch (error) {
    console.warn("Hinglify shortcut failed:", error.message);
  }
});

chrome.permissions.onRemoved.addListener(() => syncEverywhere().catch(() => {}));

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTabState(tabId).catch((error) => console.warn("Could not clear tab state:", error.message));
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab?.url || restrictedPage(tab.url)) return;
  let enabled = await getTabState(tabId);
  if (!enabled && await isAlwaysSite(tab.url)) {
    enabled = true;
    await setTabState(tabId, true);
  }
  if (!enabled) return;
  try {
    await injectContentScript(tab);
    await sendToTab(tabId, { type: MESSAGES.SET_ENABLED, enabled: true });
  } catch {
    // No host access to this page yet (e.g. a new site after navigation). The popup or shortcut can turn it on.
  }
});
