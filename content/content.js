(function () {
  if (typeof window.__hinglifyCleanup === "function") window.__hinglifyCleanup();
  window.__hinglifyLoaded = true;

  const MSG = {
    TRANSLATE: "translate", STATUS: "status", CONTENT_READY: "content-ready", SET_ENABLED: "set-enabled",
    LOOKUP: "lookup", SHOW_MEANING: "show-meaning", GET_STATS: "get-stats", PING: "ping"
  };
  const minimumWords = 4;
  const skippedTags = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA", "INPUT",
    "SELECT", "OPTION", "SVG", "CANVAS", "IFRAME", "KBD", "SAMP"
  ]);
  const originals = new Map();
  const translations = new Map();
  let enabled = false;
  let peeking = false;
  let observer = null;
  let scanTimer = null;
  let translating = false;
  let pendingScan = false;
  let runtimeMessageListener = null;
  let storageListener = null;
  let settings = { selectionBubble: true };
  let theme = "dark";
  let lastEngine = "";

  // ---------- messaging ----------

  function extensionContextAvailable() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  async function sendMessage(message) {
    if (!extensionContextAvailable()) {
      window.__hinglifyCleanup?.();
      return null;
    }
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      if (String(error?.message).includes("Extension context invalidated")) {
        window.__hinglifyCleanup?.();
        return null;
      }
      throw error;
    }
  }

  // ---------- page translation ----------

  const isSkippable = (node) => {
    const parent = node.parentElement;
    if (!parent || skippedTags.has(parent.tagName) ||
      parent.closest("[contenteditable], [translate='no'], .notranslate, #hinglify-root")) return true;
    const text = node.nodeValue || "";
    if (!/[A-Za-z]{2,}/.test(text) || /^[\s\d\W_]+$/.test(text) ||
      /^(https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.)/.test(text.trim())) return true;
    const style = window.getComputedStyle(parent);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return true;
    const prose = text.replace(/(https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+\.\w+/g, " ");
    const devanagari = (prose.match(/[\u0900-\u097F]/g) || []).length;
    const words = prose.trim().match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || [];
    if (devanagari > words.join("").length) return true;
    if (words.length < 2) return true;
    const hasSentencePunctuation = /[.!?。！？]/.test(text.trim());
    return words.length < minimumWords && !hasSentencePunctuation;
  };

  const findNodes = () => {
    const nodes = [];
    if (!document.body) return nodes;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (!originals.has(node) && !isSkippable(node)) nodes.push(node);
    // Visible text first, so the part the reader sees changes quickly.
    const visible = (n) => {
      const rect = n.parentElement.getBoundingClientRect();
      return rect.bottom >= 0 && rect.top <= window.innerHeight;
    };
    return nodes.map((n) => [n, visible(n)]).sort((a, b) => Number(b[1]) - Number(a[1])).map(([n]) => n);
  };

  // Big batches, several in flight at once: the service worker splits them to suit each engine.
  const batches = (nodes) => {
    const result = [];
    let batch = [];
    let characters = 0;
    for (const node of nodes) {
      const size = node.nodeValue.length;
      if (size > 2000) continue;
      if (batch.length && (batch.length >= 40 || characters + size > 6000)) {
        result.push(batch);
        batch = [];
        characters = 0;
      }
      batch.push(node);
      characters += size;
    }
    if (batch.length) result.push(batch);
    return result;
  };

  function applyBatch(batch, texts) {
    batch.forEach((node, index) => {
      if (!enabled || !node.isConnected || typeof texts[index] !== "string") return;
      const original = originals.get(node) ?? node.nodeValue;
      originals.set(node, original);
      const leading = original.match(/^\s*/)[0];
      const trailing = original.match(/\s*$/)[0];
      const translated = `${leading}${texts[index].trim()}${trailing}`;
      translations.set(node, translated);
      if (!peeking) node.nodeValue = translated;
    });
    updatePill();
  }

  async function translateNodes(nodes) {
    if (!enabled || translating || !nodes.length) return;
    translating = true;
    updatePill();
    const queue = batches(nodes);
    let firstError = null;
    async function worker() {
      while (enabled && queue.length) {
        const batch = queue.shift();
        try {
          const response = await sendMessage({ type: MSG.TRANSLATE, texts: batch.map((node) => node.nodeValue) });
          if (!response) { queue.length = 0; return; }
          if (response.error) throw new Error(response.error);
          if (!Array.isArray(response.texts) || response.texts.length !== batch.length) {
            throw new Error("The translation service returned an invalid response.");
          }
          lastEngine = response.engine || lastEngine;
          applyBatch(batch, response.texts);
        } catch (error) {
          firstError ||= error;
        }
      }
    }
    try {
      await Promise.all([worker(), worker(), worker()]);
      if (firstError) throw firstError;
      sendMessage({ type: MSG.STATUS, status: "done", count: translations.size }).catch(() => {});
    } catch (error) {
      showPillError(error.message);
      sendMessage({ type: MSG.STATUS, status: "error", message: error.message }).catch(() => {});
    } finally {
      translating = false;
      updatePill();
      if (pendingScan) {
        pendingScan = false;
        scheduleScan();
      }
    }
  }

  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      if (translating) {
        pendingScan = true;
        return;
      }
      translateNodes(findNodes());
    }, 150);
  }

  function restore() {
    for (const [node, original] of originals) if (node.isConnected) node.nodeValue = original;
    originals.clear();
    translations.clear();
    peeking = false;
    observer?.disconnect();
    observer = null;
  }

  function setPeek(next) {
    peeking = next;
    const source = peeking ? originals : translations;
    for (const [node, value] of source) if (node.isConnected) node.nodeValue = value;
    updatePill();
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (!enabled) {
      restore();
      updatePill();
      return;
    }
    observer ||= new MutationObserver((mutations) => {
      if (mutations.some((mutation) => mutation.addedNodes.length)) scheduleScan();
    });
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    scheduleScan();
    updatePill();
  }

  // ---------- on-page UI (isolated in a shadow root) ----------

  let host = null;
  let shadow = null;
  let pill = null;
  let bubble = null;
  let card = null;
  let pillErrorTimer = null;

  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "class") el.className = value;
      else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else if (value !== undefined && value !== null && value !== false) el.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function ensureUi() {
    if (host?.isConnected) return;
    host = document.createElement("div");
    host.id = "hinglify-root";
    host.className = "notranslate";
    host.setAttribute("translate", "no");
    host.style.cssText = "all:initial;position:fixed;inset:0 auto auto 0;z-index:2147483647;";
    shadow = host.attachShadow({ mode: "closed" });
    shadow.append(h("style", {}, STYLES));
    document.documentElement.append(host);
    applyTheme();
  }

  function applyTheme() {
    if (host) host.dataset.theme = theme;
  }

  function updatePill() {
    if (!enabled) {
      pill?.remove();
      pill = null;
      return;
    }
    ensureUi();
    if (!pill) {
      pill = h("div", { class: "pill glass", role: "status" });
      shadow.append(pill);
    }
    pill.replaceChildren(
      h("span", { class: `dot ${translating ? "busy" : ""}` }),
      h("span", { class: "pill-text" },
        translating ? `Converting… ${translations.size}` : peeking ? "Showing original" : `Hinglish · ${translations.size} blocks`),
      h("button", { class: "pill-btn", type: "button", title: "Compare with the original text", onclick: () => setPeek(!peeking) },
        peeking ? "Hinglish" : "Original"),
      h("button", {
        class: "pill-btn ghost", type: "button", title: "Turn Hinglish off for this page", "aria-label": "Turn off",
        onclick: () => {
          setEnabled(false);
          sendMessage({ type: MSG.SET_ENABLED, enabled: false }).catch(() => {});
        }
      }, "✕")
    );
  }

  function showPillError(message) {
    if (!pill) return;
    clearTimeout(pillErrorTimer);
    pill.classList.add("error");
    pill.querySelector(".pill-text").textContent = message.slice(0, 80);
    pillErrorTimer = setTimeout(() => { pill?.classList.remove("error"); updatePill(); }, 5000);
  }

  // ---------- selection bubble + meaning card ----------

  function selectionInfo() {
    const selection = window.getSelection();
    const text = selection?.toString().trim().replace(/\s+/g, " ") || "";
    if (!text || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const block = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer.parentElement
      : range.commonAncestorContainer;
    if (block?.closest?.("#hinglify-root")) return null;
    const blockText = (block?.closest("p, li, td, h1, h2, h3, h4, blockquote, div") || block)?.textContent || "";
    const at = blockText.indexOf(text);
    const context = at >= 0 ? blockText.slice(Math.max(0, at - 160), at + text.length + 160).trim() : "";
    return { text, rect, context };
  }

  function hideBubble() {
    bubble?.remove();
    bubble = null;
  }

  function hideCard() {
    card?.remove();
    card = null;
  }

  function place(el, rect, { below = true } = {}) {
    const width = el.offsetWidth || 320;
    const height = el.offsetHeight || 40;
    let left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
    let top = below ? rect.bottom + 10 : rect.top - height - 10;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 10);
    if (top < 8) top = Math.min(window.innerHeight - height - 8, rect.bottom + 10);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  function showBubble(info) {
    ensureUi();
    hideBubble();
    const words = info.text.split(" ").length;
    bubble = h("div", { class: "bubble glass" },
      h("button", { type: "button", onclick: () => openCard(info, "meaning") }, "✦ Meaning"),
      words > 1 ? h("button", { type: "button", onclick: () => openCard(info, "translate") }, "Hinglish") : null
    );
    shadow.append(bubble);
    place(bubble, info.rect, { below: false });
  }

  function onMouseUp(event) {
    if (event.composedPath().includes(host)) return;
    setTimeout(() => {
      if (!settings.selectionBubble) return;
      const info = selectionInfo();
      if (!info || info.text.length > 120 || !/[A-Za-z]/.test(info.text)) return hideBubble();
      showBubble(info);
    }, 10);
  }

  function onMouseDown(event) {
    if (host && event.composedPath().includes(host)) return;
    hideBubble();
  }

  function onKeyDown(event) {
    if (event.key === "Escape") { hideBubble(); hideCard(); }
  }

  function skeleton() {
    return h("div", { class: "skeleton" }, h("i"), h("i"), h("i", { class: "short" }));
  }

  function copyButton(getText) {
    return h("button", {
      class: "icon", type: "button", title: "Copy", "aria-label": "Copy",
      onclick: async (event) => {
        try {
          await navigator.clipboard.writeText(getText());
          event.currentTarget.textContent = "✓";
        } catch { /* clipboard blocked by the page */ }
      }
    }, "⧉");
  }

  async function openCard(info, mode) {
    ensureUi();
    hideBubble();
    hideCard();
    const body = h("div", { class: "card-body" }, skeleton());
    const header = h("div", { class: "card-head" },
      h("div", { class: "title" },
        h("span", { class: "eyebrow" }, mode === "translate" ? "HINGLISH" : "MEANING"),
        h("strong", {}, info.text.length > 40 ? `${info.text.slice(0, 40)}…` : info.text),
        h("span", { class: "phonetic" })),
      h("div", { class: "actions" },
        h("button", { class: "icon", type: "button", title: "Close", "aria-label": "Close", onclick: hideCard }, "✕"))
    );
    card = h("div", { class: "card glass", role: "dialog", "aria-label": `Hinglify ${mode}` }, header, body);
    shadow.append(card);
    place(card, info.rect);

    try {
      if (mode === "translate") {
        const response = await sendMessage({ type: MSG.TRANSLATE, texts: [info.text] });
        if (!response) return;
        if (response.error) throw new Error(response.error);
        const text = response.texts[0];
        header.querySelector(".actions").prepend(copyButton(() => text));
        body.replaceChildren(h("p", { class: "big" }, text), h("p", { class: "muted small" }, info.text));
      } else {
        const response = await sendMessage({ type: MSG.LOOKUP, text: info.text, context: info.context });
        if (!response) return;
        if (response.error) throw new Error(response.error);
        renderMeaning(response.meaning, header, body);
      }
    } catch (error) {
      body.replaceChildren(h("p", { class: "error-text" }, error.message));
    }
    if (card) place(card, info.rect);
  }

  function renderMeaning(m, header, body) {
    header.querySelector(".phonetic").textContent = m.phonetic || "";
    const actions = header.querySelector(".actions");
    if (m.audio) {
      actions.prepend(h("button", {
        class: "icon", type: "button", title: "Listen", "aria-label": "Listen",
        onclick: () => new Audio(m.audio).play().catch(() => {})
      }, "🔊"));
    }
    actions.prepend(copyButton(() => [
      m.term,
      m.hinglish?.hindiWord && `Hindi: ${m.hinglish.hindiWord}`,
      m.hinglish?.meaning, m.hinglish?.explanation,
      m.englishSimple || m.meanings?.[0]?.definitions?.[0]?.definition
    ].filter(Boolean).join("\n")));

    const sections = [];
    const hi = m.hinglish;
    if (hi) {
      sections.push(h("section", {},
        h("h4", {}, "🇮🇳 Hinglish mein"),
        hi.hindiWord ? h("div", { class: "chips" },
          h("span", { class: "chip accent" }, hi.hindiWord),
          hi.devanagari ? h("span", { class: "chip" }, hi.devanagari) : null) : null,
        hi.meaning ? h("p", { class: "big" }, hi.meaning) : null,
        hi.explanation ? h("p", {}, hi.explanation) : null,
        hi.exampleHinglish ? h("p", { class: "example" }, `“${hi.exampleHinglish}”`) : null
      ));
    }
    const english = [];
    if (m.englishSimple) english.push(h("p", { class: "big" }, m.englishSimple));
    for (const meaning of m.meanings || []) {
      english.push(h("div", { class: "pos" }, meaning.partOfSpeech));
      for (const d of meaning.definitions) {
        english.push(h("p", {}, d.definition));
        if (d.example) english.push(h("p", { class: "example" }, `“${d.example}”`));
      }
    }
    if (!m.meanings?.length && hi?.example) english.push(h("p", { class: "example" }, `“${hi.example}”`));
    if (english.length) sections.push(h("section", {}, h("h4", {}, "🇬🇧 In English"), english));
    if (m.synonyms?.length) {
      sections.push(h("section", {}, h("h4", {}, "Similar words"),
        h("div", { class: "chips" }, m.synonyms.map((s) => h("span", { class: "chip" }, s)))));
    }
    if (!sections.length) sections.push(h("p", { class: "muted" }, "No meaning found for this selection."));
    sections.push(h("p", { class: "source" }, `Source: ${m.source.join(" + ") || "—"}`));
    body.replaceChildren(...sections);
  }

  function showMeaningFor(text, mode = "meaning") {
    const info = selectionInfo();
    const term = (text || info?.text || "").trim();
    if (!term) return;
    const rect = info?.rect || { left: window.innerWidth / 2 - 10, top: 80, bottom: 90, width: 20 };
    openCard({ text: term, rect, context: info?.context || "" }, mode);
  }

  // ---------- lifecycle ----------

  window.__hinglifyCleanup = () => {
    enabled = false;
    clearTimeout(scanTimer);
    observer?.disconnect();
    host?.remove();
    host = shadow = pill = bubble = card = null;
    document.removeEventListener("mouseup", onMouseUp, true);
    document.removeEventListener("mousedown", onMouseDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    try {
      if (runtimeMessageListener) chrome.runtime.onMessage.removeListener(runtimeMessageListener);
      if (storageListener) chrome.storage.onChanged.removeListener(storageListener);
    } catch { /* extension reloaded */ }
    runtimeMessageListener = null;
    storageListener = null;
    window.__hinglifyCleanup = null;
  };

  if (extensionContextAvailable()) {
    document.addEventListener("mouseup", onMouseUp, true);
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);

    chrome.storage.local.get(["settings", "theme"]).then((stored) => {
      settings = { ...settings, ...(stored.settings || {}) };
      theme = stored.theme === "light" ? "light" : "dark";
      applyTheme();
    }).catch(() => {});
    storageListener = (changes) => {
      if (changes.settings) settings = { ...settings, ...(changes.settings.newValue || {}) };
      if (changes.theme) { theme = changes.theme.newValue === "light" ? "light" : "dark"; applyTheme(); }
      if (!settings.selectionBubble) hideBubble();
    };
    chrome.storage.onChanged.addListener(storageListener);

    runtimeMessageListener = (message, _sender, sendResponse) => {
      if (message.type === MSG.PING) { sendResponse({ pong: true }); return false; }
      if (message.type === MSG.SET_ENABLED) setEnabled(message.enabled);
      if (message.type === MSG.SHOW_MEANING) showMeaningFor(message.text, message.mode);
      if (message.type === MSG.GET_STATS) {
        sendResponse({ enabled, translating, count: translations.size, peeking, engine: lastEngine });
      }
      return false;
    };
    chrome.runtime.onMessage.addListener(runtimeMessageListener);

    chrome.runtime.sendMessage({ type: MSG.CONTENT_READY })
      .then((response) => { if (response?.enabled) setEnabled(true); })
      .catch(() => {});
  }

  const STYLES = `
    :host { --glass: rgba(12, 12, 14, .82); --line: rgba(255,255,255,.12); --text: #f4f4f5; --muted: #a1a1aa;
      --accent: #e4e4e7; --accent2: #a1a1aa; --on-accent: #09090b; --chip: rgba(255,255,255,.07);
      --shadow: 0 18px 50px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.07);
      font: 14px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--text); }
    :host([data-theme="light"]) { --glass: rgba(250,250,250,.82); --line: rgba(0,0,0,.10); --text: #09090b;
      --muted: #52525b; --accent: #18181b; --accent2: #52525b; --on-accent: #fafafa; --chip: rgba(0,0,0,.05);
      --shadow: 0 18px 50px rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.7); }
    * { box-sizing: border-box; }
    .glass { font: 14px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; text-align: left; letter-spacing: normal;
      position: fixed; background: var(--glass); border: 1px solid var(--line); box-shadow: var(--shadow);
      backdrop-filter: blur(18px) saturate(160%); -webkit-backdrop-filter: blur(18px) saturate(160%); color: var(--text); }
    button { font: inherit; color: inherit; cursor: pointer; }
    .pill { right: 18px; bottom: 18px; left: auto; top: auto; display: flex; align-items: center; gap: 8px;
      padding: 6px 6px 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; animation: rise .25s ease; }
    .pill.error { border-color: #f87171aa; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 10px #4ade80; }
    .dot.busy { background: var(--accent); box-shadow: 0 0 10px var(--accent); animation: pulse 1s infinite; }
    .pill-btn { border: 1px solid var(--line); background: var(--chip); border-radius: 999px; padding: 4px 10px; font-size: 11px; font-weight: 700; }
    .pill-btn:hover { border-color: var(--accent); }
    .pill-btn.ghost { padding: 4px 8px; }
    .bubble { display: flex; gap: 4px; padding: 4px; border-radius: 12px; animation: rise .15s ease; }
    .bubble button { border: 0; border-radius: 9px; padding: 6px 10px; font-size: 12px; font-weight: 700;
      background: var(--accent); color: var(--on-accent); }
    .bubble button + button { background: var(--chip); color: var(--text); }
    .card { width: min(360px, calc(100vw - 16px)); max-height: min(440px, calc(100vh - 16px)); display: flex; flex-direction: column;
      border-radius: 18px; overflow: hidden; animation: rise .2s ease; }
    .card::before { content: ""; position: absolute; inset: 0 0 auto 0; height: 1px; background: linear-gradient(90deg, transparent, var(--accent), transparent); }
    .card-head { display: flex; justify-content: space-between; gap: 10px; padding: 14px 14px 10px; border-bottom: 1px solid var(--line); }
    .title { display: flex; flex-direction: column; min-width: 0; }
    .title strong { font-size: 18px; letter-spacing: -.2px; overflow-wrap: anywhere; }
    .eyebrow { font-size: 10px; font-weight: 800; letter-spacing: 1.2px; color: var(--accent); }
    .phonetic { color: var(--muted); font-size: 12px; }
    .actions { display: flex; gap: 4px; align-items: flex-start; }
    .icon { width: 30px; height: 30px; border-radius: 9px; border: 1px solid var(--line); background: var(--chip); font-size: 13px; }
    .icon:hover { border-color: var(--accent); }
    .card-body { padding: 4px 14px 12px; overflow: auto; }
    section { padding: 10px 0; border-bottom: 1px dashed var(--line); }
    section:last-of-type { border-bottom: 0; }
    h4 { margin: 0 0 6px; font-size: 11px; letter-spacing: .8px; text-transform: uppercase; color: var(--muted); }
    p { margin: 4px 0; }
    .big { font-size: 15px; font-weight: 600; }
    .small { font-size: 12px; }
    .muted { color: var(--muted); }
    .example { color: var(--muted); font-style: italic; border-left: 2px solid var(--accent); padding-left: 8px; }
    .pos { display: inline-block; margin-top: 6px; font-size: 11px; font-weight: 700; color: var(--accent2); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 6px; }
    .chip { padding: 3px 9px; border-radius: 999px; background: var(--chip); border: 1px solid var(--line); font-size: 12px; }
    .chip.accent { background: var(--accent); color: var(--on-accent); border: 0; font-weight: 700; }
    .source { font-size: 10px; color: var(--muted); margin-top: 8px; }
    .error-text { color: #fca5a5; }
    .skeleton { padding: 10px 0; display: grid; gap: 8px; }
    .skeleton i { display: block; height: 12px; border-radius: 6px;
      background: linear-gradient(90deg, var(--chip), rgba(255,255,255,.22), var(--chip)); background-size: 200% 100%; animation: shimmer 1.2s infinite; }
    .skeleton i.short { width: 60%; }
    @keyframes shimmer { to { background-position: -200% 0; } }
    @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    @keyframes pulse { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
  `;
})();
