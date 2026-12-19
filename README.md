<div align="center">

<img src="icons/icon128.png" width="84" alt="Hinglify logo">

# Hinglify

**Read any English webpage in casual Hinglish, and understand any word in one click.**

*"From this we understand that…" → "Iss se hum ye samajhte hain ki…"*

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-black?logo=googlechrome&logoColor=white)
![Version](https://img.shields.io/badge/version-0.3.0-555)
![Free](https://img.shields.io/badge/cost-free-333)

</div>

---

## Features

- **One-click Hinglish mode**: Converts the whole page into chat-style Hinglish while links, buttons, forms and layout keep working. Content that loads later (infinite scroll, SPAs) is converted too.
- **Compare with original**: A floating glass pill shows progress and flips between Hinglish and the original English.
- **Word meaning**: Select a word → **Meaning**. Get the Hindi word (Roman + Devanagari), a Hinglish explanation, the English definition, examples in both languages, pronunciation and similar words.
- **Selection to Hinglish**: Convert just one selected sentence.
- **Always on for a site**: Chosen sites are converted automatically on every visit.
- **Fast**: Large batches sent in parallel, text you can see first, and saved translations so revisits are instant.
- **Smart engine choice**: Gemini (free key) → Chrome's on-device AI → free cloud API → Chrome's offline translator, with automatic fallback.
- **Black glass UI**: Frosted black and grey design, with a light theme too.

## Screenshots

<table>
<tr>
<td width="50%"><b>Before</b><br><img src="docs/screenshots/before.png" alt="Page in English"></td>
<td width="50%"><b>After: Hinglish mode</b><br><img src="docs/screenshots/page-hinglish.png" alt="Page in Hinglish"></td>
</tr>
<tr>
<td colspan="2"><b>Select a word → meaning in Hinglish and English</b><br><img src="docs/screenshots/meaning-card.png" alt="Meaning card"></td>
</tr>
</table>

<table>
<tr>
<td align="center"><b>Popup (dark)</b><br><img src="docs/screenshots/popup-dark.png" width="260" alt="Popup dark"></td>
<td align="center"><b>Popup (light)</b><br><img src="docs/screenshots/popup-light.png" width="260" alt="Popup light"></td>
<td align="center"><b>Settings</b><br><img src="docs/screenshots/settings.png" width="300" alt="Settings"></td>
</tr>
</table>

## Installation

1. Clone the repo:
   ```bash
   git clone https://github.com/karan2527/hinglify.git
   ```
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Pin Hinglify to the toolbar.

### Recommended: add a free Gemini key (for speed and natural Hinglish)

1. Create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Open Hinglify **Settings**, paste the key and click **Save key**. A test sentence confirms it works.

Without a key, Hinglify still works using the free cloud API, but it is slower (30 requests/minute) and more formal.

## Usage

| Action | How |
|---|---|
| Toggle Hinglish for the page | Popup switch, `Alt + H`, or right-click → *Hinglify: toggle Hinglish* |
| Meaning of a word | Select it → **Meaning**, `Alt + M`, or right-click → *Hinglify: meaning* |
| Convert one sentence | Select it → **Hinglish** |
| Look up any word | Type it in the popup's **Word meaning** box |
| Compare with English | **Original** button on the floating pill |

Shortcuts can be changed at `chrome://extensions/shortcuts`.

## Translation engines

| Engine | Speed | Hinglish style | Notes |
|---|---|---|---|
| **Gemini** (free key) | Fastest | Casual, natural | Recommended. Free tier: Google may use the text you send to improve its products. |
| **On-device AI** (Gemini Nano) | Fast | Natural | Free, private, offline. Needs Chrome 138+ and a capable PC. Download it from Settings. |
| **Free cloud API** ([englishtohinglish.com](https://englishtohinglish.com/free-api)) | Slow | Formal | No key needed. 30 requests/minute. |
| **Chrome offline translator** | Fast | Formal Hindi in Roman letters | Last-resort fallback, romanized on your device. |

**Auto** (the default) picks the best one that's available and falls back automatically if one fails.

## Project structure

```text
hinglify/
├── manifest.json
├── background/
│   ├── service-worker.js     # messages, context menus, shortcuts, tab state
│   ├── engine.js             # engine chain + word lookup
│   ├── cache.js              # saved translations
│   └── engines/
│       ├── gemini.js         # Gemini API (batched, parallel)
│       └── cloud.js          # englishtohinglish.com client
├── content/content.js        # page conversion, pill, meaning bubble and card
├── offscreen/                # runs Chrome's built-in AI
├── popup/                    # toolbar popup
├── options/                  # settings page
├── utils/                    # settings, theme, glass.css, Hinglish style prompt, Devanagari → Roman
└── docs/                     # PLAN.md and screenshots
```

## Privacy

- No account, no tracking, no ads. Settings and your Gemini key stay in your browser.
- Page text goes only to the engine you use: Google (Gemini), englishtohinglish.com (cloud API), or nowhere (on-device engines).
- Word definitions come from the [Free Dictionary API](https://dictionaryapi.dev/).
- Hinglify only reads a page after you turn it on, use a shortcut or the right-click menu, or allow "work on every site" in Settings.

## Roadmap

See [docs/PLAN.md](docs/PLAN.md) for the design notes and upcoming ideas (word book, read aloud, page summary in Hinglish).

## Contributing

Issues and pull requests are welcome. Fork the repo, create a branch, and open a PR.
