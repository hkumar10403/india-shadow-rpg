# 1905: Shadow Over British India

A polished, visual-first, playable **2D historical sandbox & power-fantasy RPG** set during the
1905 Bengal Partition / Swadeshi era — entirely client-side, offline-first, and deployable to
any static host (this repo ships as a GitHub Pages app + PWA).

![status](https://img.shields.io/badge/offline--first-PWA-b8862d) ![status](https://img.shields.io/badge/zero%20external%20assets-2a1c10)

## Play

**Live:** `https://hkumar10403.github.io/india-shadow-rpg/`

Works on a 27″ widescreen PC (WASD + mouse) **and** on a Samsung Galaxy M34 5G portrait screen
(touch thumbstick + tap buttons). Install it as an app via the browser's "Add to Home screen".

## Features

- **Character & Power Creator** — name, starting city (Calcutta / Bombay / Delhi / Lahore),
  public cover identity, free-text custom powers & limits, plus quick preset chips.
- **Animated strategic map** — procedural parchment India with glowing city nodes, moving
  steam-train supply routes with smoke, monsoon/dust weather particles, compass rose,
  province-control coloring. All Canvas/SVG — **zero external assets, zero broken links**.
- **Imperial Gazette & CID telegraph** — animated newspaper with typewriter headlines and
  flicker-decoding intercepted telegrams showing how your actions alter 1905 history.
- **Real-time top-down tactical arena** — raid garrisons, ambush supply trains, or take a clash:
  WASD/thumbstick movement, mouse/tap aim, gunfire dodging, floating damage numbers,
  explosions, particle trails and screen shake.
- **Four arena powers** — 💥 Shockwave, 🌀 Shadow Dash, ⚡ Energy Blast, 👁 Aura Fear (keys 1–4 or tap buttons).
- **AI Game Master (optional)** — connect your own **NVIDIA NIM** key (Settings ⚙; default model
  `qwen/qwen4-35b-a3b`, editable). The key is stored **only in browser localStorage** and is
  never present in any repository file.
- **Built-in offline rule-based Game Master** — the campaign is 100 % playable with no key and
  no internet; NIM failures fall back automatically.
- **World engine** — live Date, Province Control, Imperial Heat (0–100), Public Myth/Fear,
  Treasury, and delayed historical chain-reaction seeds that ripple across turns.
- **Shadow Butler auto-play** — give your butler a goal ("Expand our secret wealth quietly",
  "Sabotage British railways in Bengal") and watch it execute 1–5 turns with a clean
  *Butler's Report*.
- **Web Audio sound engine** — synthesized ambient period score (tanpura drone + raga plucks),
  telegraph clicks, steam whistles, gunfire, explosions and power blasts. Mute toggle persisted.
- **3 localStorage save slots** + 1-click **Export/Import save codes** to move a campaign
  between your PC and phone.

## File layout

| File | Purpose |
|---|---|
| `index.html` | All screens: creator, map, gazette, arena overlay, modals |
| `styles.css` | Vintage brass-and-parchment UI, responsive PC + phone layouts |
| `game.js` | Map renderer, turn pipeline, tactical arena, butler, saves, input |
| `ai-engine.js` | NVIDIA NIM client + offline rule-based fallback Game Master |
| `audio.js` | Web Audio synthesis engine (music + SFX), mute persistence |
| `manifest.json` / `sw.js` | PWA manifest + offline service-worker cache |
| `icons/` | Generated app icons (Pillow, see `tools/make_icons.py`) |
| `tools/verify.mjs` | Automated checks: DOM-id cross-check, asset links, API-key scan |
| `tools/smoke.mjs` | Headless smoke test of the offline Game Master & save codec |

## Run the checks

```sh
node --check game.js && node --check ai-engine.js && node --check audio.js && node --check sw.js
node tools/verify.mjs
node tools/smoke.mjs
```

## AI setup (optional)

1. Open the game → ⚙ Settings.
2. Paste your NVIDIA NIM API key (`nvapi-…`). It is written **only** to this browser's
   localStorage — never to any file in this repository.
3. Adjust model / base URL if you wish (defaults: `qwen/qwen4-35b-a3b` @
   `https://integrate.api.nvidia.com/v1`) and press **Test Connection**.

Without a key, everything still works via the built-in offline engine.

## License

Code: MIT. All art, music and text are generated procedurally at runtime — no third-party
assets are bundled or fetched.