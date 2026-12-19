# Hinglify

Hinglify is a Chrome extension that turns English webpages into natural **Hinglish** (Hindi written in Roman letters, mixed with everyday English), and explains any word you select in **Hinglish and English**.

## Features

- **Hinglish mode**: one toggle converts the whole page and keeps its layout, links and forms working. New content (infinite scroll, SPAs) is converted too.
- **Compare with the original**: a floating glass pill shows progress and lets you flip between Hinglish and the original text.
- **Word meaning**: select a word and click **✦ Meaning** (or right-click → *Hinglify: meaning*, or press `Alt+M`). You get the closest Hindi word, a Hinglish explanation, the English definition, examples, pronunciation and similar words.
- **Selection to Hinglish**: select a sentence and click **Hinglish** to convert just that part.
- **Always on for a site**: convert chosen sites automatically on every visit.
- **Free engines with automatic fallback**:
  0. Google Gemini with your own free API key: fastest, most natural casual Hinglish ("iss se hum ye samajhte hain ki…"), a whole page in seconds.
  1. Chrome's built-in on-device AI (Gemini Nano): best quality, free, private, offline, no limits.
  2. The free englishtohinglish.com API: no key, works on any computer (30 requests/minute).
  3. Chrome's built-in offline Translator (English → Hindi), romanized locally.
- Saved translations, so pages you revisit don't use API calls again.
- Black and grey glass UI with dark and light themes. Shortcuts: `Alt+H` (toggle page), `Alt+M` (meaning).

## Installation

1. Clone this repository: `git clone https://github.com/USERNAME/hinglify.git`
2. Open `chrome://extensions/` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Pin Hinglify, open any site, click the icon and switch on **Hinglish mode**.
5. Recommended: get a free key at https://aistudio.google.com/apikey, paste it in **Settings → Gemini API key** and click **Save key**.
6. Optional, for offline use: open **Settings** and click **Download on-device engines** (needs Chrome 138+ and a capable computer).

## Project structure

```text
hinglify/
├── manifest.json
├── background/
│   ├── service-worker.js   # messages, context menus, shortcuts, tab state
│   ├── engine.js           # engine chain, word lookup
│   ├── cache.js            # persistent translation cache
│   └── engines/cloud.js    # englishtohinglish.com client with rate limiting
├── offscreen/              # runs Chrome's built-in AI (not available in service workers)
├── content/content.js      # page conversion, pill, meaning bubble and card
├── popup/                  # toolbar popup
├── options/                # settings page
├── utils/                  # constants, settings, theme, glass.css, on-device AI, Devanagari → Roman
├── docs/PLAN.md            # roadmap and design notes
└── tests/test-page.html
```

## Services used

- [Chrome built-in AI](https://developer.chrome.com/docs/ai/built-in-apis) (Prompt API, Translator API): on your device.
- [EnglishToHinglish free API](https://englishtohinglish.com/free-api): page text you convert is sent there when this engine is used.
- [Free Dictionary API](https://dictionaryapi.dev/): English definitions for selected words.

## Contributing

Suggestions and pull requests are welcome.
