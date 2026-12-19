# Hinglify plan

## 1. Which translation option is best (free and long term)

| Option | Cost | Quality of Hinglish | Limits | Privacy | Long-term risk |
|---|---|---|---|---|---|
| **Chrome built-in Prompt API (Gemini Nano)** | Free | Best: natural, code-mixed Hinglish; can also explain words | None (runs locally) | Text never leaves the device | Low: shipped in Chrome stable for extensions since Chrome 138 |
| Chrome built-in Translator API (en → hi) + local romanizer | Free | Good, but formal Hindi ("upyog" not "use") | None | On device | Low |
| englishtohinglish.com free API | Free, no key | Good Hinglish | 30 req/min, 2,000 chars/request | Text sent to their server | Medium: a small third-party service could change terms or shut down |
| Sarvam AI / Reverie / Google Cloud | Paid after free credits | Good | Credits | Server | Costs money at scale |
| Self-hosted AI4Bharat IndicTrans2 + IndicXlit (open source) | Free software, you pay hosting | Good Hindi, then transliterate | Your server | Your server | Low, but you maintain a server |

**Update (v0.3):** the free cloud API turned out slow (30 requests/minute means big pages take minutes) and its Hinglish is too formal. Hinglify now supports **Google Gemini with the user's own free key** (`gemini-flash-lite-latest`): it converts up to 40 text blocks per request, 4 requests at a time, in a casual WhatsApp-style Hinglish. With a key, Auto uses Gemini first. Free-tier caveat: Google may use the text sent to improve its products.

**Original recommendation:** use Chrome's built-in on-device AI as the main engine, with the free englishtohinglish.com API as the fallback for computers that can't run it, and Chrome's offline Translator as the last resort. That is what the **Auto** engine does now. It costs nothing, has no rate limits for most users, keeps text private, and doesn't depend on any single small company.

Hardware note: Gemini Nano needs Windows 10/11, macOS 13+, Linux or a Chromebook Plus, about 22 GB free disk, and a GPU with more than 4 GB VRAM (or 16 GB RAM and 4+ CPU cores). The Translator API works on more machines. If your users mostly have low-end laptops or phones, the cloud fallback will do most of the work, so keep the cache and rate limiter.

## 2. Architecture

```
popup / options ──► service worker ──► engine.js ──┬─► offscreen doc ─► Prompt API (Gemini Nano)
                         ▲                         │                 └► Translator API + devanagari-to-roman
content script ──────────┘                         ├─► engines/cloud.js ─► englishtohinglish.com
 (page conversion, pill,                           ├─► cache.js (chrome.storage.local, 1,500 entries)
  meaning bubble + card)                           └─► dictionaryapi.dev (English meanings)
```

- Built-in AI APIs are not available in service workers, so they run in an **offscreen document**.
- The first model download needs a click, so Settings has **Download on-device engines**.
- The content script is injected only when needed (`activeTab`), so the extension installs without the scary "read all your data on all websites" warning. "Work on every website" and "Always on for this site" ask for access only when the user turns them on.
- All page UI lives in a closed **shadow root**, so websites can't break its styles and it never gets translated.

## 3. What was built (v0.2.0)

1. **Engines**: Auto / On-device AI / Chrome offline translator / Free cloud API, with automatic fallback and a persistent cache.
2. **Whole-page Hinglish**: one toggle, visible text first, live content handled, original restored perfectly. Floating pill with progress, **Original ↔ Hinglish** compare, and off button. Skips code, inputs, already-Hindi text, URLs.
3. **Word meaning**: select → **✦ Meaning** bubble → glass card with Hindi word (Roman + Devanagari), Hinglish meaning and explanation, English definition, part of speech, examples in both languages, pronunciation audio, similar words, copy. Also via right-click menu, `Alt+M`, and the search box in the popup. With on-device AI it explains the meaning **in the sentence where you found the word**.
4. **Selection → Hinglish** for a single sentence.
5. **Always on for this site**, and **work on every website** for the bubble.
6. **Glass UI**: frosted cards, animated gradient orbs, light/dark themes, in popup, settings and on-page card.

## 4. How to test

1. `chrome://extensions` → Developer mode → Load unpacked → this folder (reload after each pull).
2. Open `tests/test-page.html` (allow file URLs in the extension's details) or any article (Wikipedia is good).
3. Toggle Hinglish mode in the popup; check the pill, **Original** button, and that inputs, code and Hindi text stay unchanged.
4. Select a word → **✦ Meaning**. Try right-click → *Hinglify: meaning*, and `Alt+M`.
5. Settings → **Test translation** shows which engine answered. Try each engine.
6. On a capable machine: Settings → **Download on-device engines**, then check `chrome://on-device-internals`.
7. Debug: the service worker console (extensions page → "service worker") and the page console.

## 5. More feature ideas (roadmap)

**Next (v0.3, small and high value)**
- Hover a converted sentence to see the original in a tooltip.
- **Word book**: save looked-up words, review them later, export to CSV/Anki.
- Read aloud (Text-to-Speech in Hinglish/Hindi voice using `chrome.tts`).
- Style slider: "Light Hinglish" (mostly English) ↔ "Full Hinglish" ↔ "Hindi (Devanagari)".
- Exclude sites list and "never translate this element" picker.
- Translate image alt text and page title.

**Later (v0.4+)**
- **Summarize this page in Hinglish** (Chrome Summarizer API + Prompt API).
- **Explain like I'm 10** for hard paragraphs, and "simplify this sentence".
- YouTube captions in Hinglish.
- Reverse mode: Hinglish/Hindi → English for typing in forms (Gmail, WhatsApp Web).
- Daily "word of the day" notification from the word book, with a streak.
- Quiz mode from saved words.
- PDF support (Chrome PDF viewer text layer).
- Other mixes: Tanglish, Benglish, Marathi-English, using the same pipeline.

**Quality and release**
- Unit tests for `devanagari-to-roman.js` and the engine chain (Vitest), Playwright UI tests with a mocked backend.
- ESLint + Prettier, GitHub Actions to lint and zip a release.
- Store listing: privacy policy (explain the cloud API), screenshots, promo tile.

## 6. Commit messages for this update

Push in this order (run from the repository folder):

```bash
git add background/engine.js background/engines/cloud.js background/cache.js offscreen/ utils/ondevice.js utils/devanagari-to-roman.js utils/constants.js utils/settings.js
git rm background/translator.js
git commit -m "feat(engine): add on-device AI, offline translator and free API with automatic fallback" -m "Use Chrome's built-in Prompt API (Gemini Nano) for natural Hinglish, Chrome's Translator API with a local Devanagari-to-Roman converter, and englishtohinglish.com as fallbacks. Add a persistent translation cache and user settings."

git add content/content.js background/service-worker.js manifest.json
git commit -m "feat: whole-page Hinglish toggle and select-a-word meaning in Hinglish and English" -m "Add compare-with-original pill, meaning bubble and card, selection-to-Hinglish, context menus, Alt+M shortcut, always-on sites and optional all-sites mode. Skip already-Hindi text and fix the missing removeMeaningUi crash."

git add popup/ options/ utils/glass.css
git commit -m "feat(ui): redesign popup and settings with a modern glass look" -m "Frosted cards, animated gradient background, light and dark themes, engine picker with on-device status, word lookup in the popup and always-on site list."

git add README.md docs/PLAN.md
git commit -m "docs: update README and add roadmap with engine comparison"

git push
```
