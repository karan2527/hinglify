import {
  onDeviceStatus, aiTranslateBatch, translatorTranslateBatch, translatorHindi, aiExplain
} from "../utils/ondevice.js";

const actions = {
  status: () => onDeviceStatus(),
  "ai-translate": ({ texts }) => aiTranslateBatch(texts),
  "translator-translate": ({ texts }) => translatorTranslateBatch(texts),
  "translator-hindi": ({ text }) => translatorHindi(text),
  "ai-explain": ({ term, context, englishHint }) => aiExplain(term, context, englishHint)
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "offscreen") return false;
  const action = actions[message.action];
  if (!action) return false;
  Promise.resolve(action(message))
    .then((result) => sendResponse({ result }))
    .catch((error) => sendResponse({ error: error.message || String(error) }));
  return true;
});
