# dtp-ext

Manifest V3 extension for Chromium browsers and Firefox: custom new-tab home plus a toolbar popup of browser tools. Forked from [buildspace-os](https://github.com/buildspace/buildspace-os), with Opera/shared-start-page fixes and a growing tool set.

No build step — load the folder unpacked. Cursor skills for UI guidance live under `.cursor/skills/` (`coss`, `coss-particles`, `frontend-design`); styling stays vanilla CSS via `css/tokens.css`.

## Features

### New tab

- **Embedded site** — Full-viewport iframe home (default: buildspace.so/home)
- **Wallpaper mode** — Local JPEG/PNG/WebP backgrounds (IndexedDB, max 50 × 5 MB)
- **Shuffle** — Random wallpaper per new tab; shuffle button re-rolls on the current tab
- **Branding** — Custom app name and rotating greetings (JSON array, or 105 built-ins)
- **Settings modal** — Gear panel for display mode, wallpapers, branding, Form Inject profiles, emoji autocomplete, and Copy Section
- **Emoji Autocomplete** — On by default: type `:smile` in page `input`/`textarea` fields for emoji suggestions (toggle in Settings)
- **Copy Section** — On by default: a floating copy button on every page, plus right-click **dtp-ext → Copy this section / Copy main content / Copy whole page** (toggles and button corner in Settings)

### Toolbar tools

Click the extension icon for the tool launcher (favorites pin tools to the top):

| Tool | What it does |
|------|----------------|
| **Copy Section** | Copy a page region as Markdown or plain text; also via right-click or the in-page button |
| **Emojis** | Searchable emoji grid; click to copy |
| **YouTube Playlist** | Generate uploads playlist links and enable the custom watch-page panel with reverse playback |
| **Video Downloader** | Paste a social URL; download via sway-sls Lambda + signed S3 |
| **Cloudflare Docker** | `docker run …` → insert `-d --restart unless-stopped` |
| **Currency Converter** | Live ECB rates via Frankfurter |
| **Points Conversion** | Loyalty points → USD estimate (cents-per-mile valuations) |
| **Form Inject** | Scan/fill form fields on the active tab with mock profiles & presets |
| **Twitch Ad Block** | Optional in-stream/overlay blocking on `*.twitch.tv` (vendored [vaft](https://github.com/ryanbr/TwitchAdSolutions)); opt-in 7TV emotes in chat + picker; optional YouTube over blank ad breaks from a catalog refreshed via VideoDL |
| **VideoDL Cookies** | Push YouTube cookies from this Chrome profile to VideoDL (hosted `https://videodl.waifu.bond/api` by default, or loopback `127.0.0.1:8545`); optional 6-hour auto-sync |
| **Bandcamp Streamer** | Continuous streaming from Bandcamp feeds, collections, wishlists, and artist pages; remappable hotkeys |

**Colors** is listed as coming soon.

To use reverse playback, open **YouTube Playlist** in the toolbar or new-tab Settings and refresh any open YouTube tabs — **Custom YouTube playlist panel** is on by default. **Reverse order** appears on desktop playlist watch pages; on Android, use **Request desktop site** on the YouTube tab (mobile `m.youtube.com` is not supported yet).

### Other

- Opera / Chromium shared start page (`chrome://startpageshared/…`) redirected to the new-tab page
- Tool settings live inside their popup panels (Form Inject profiles, Emoji Autocomplete, Copy Section, YouTube Playlist, Bandcamp Streamer), plus a **Settings** tool for branding — important on Firefox Android, where the new-tab settings modal is unreachable
- Wallpapers and settings stay on-device (`IndexedDB` / `chrome.storage.local`)

## Setup

Takes about two minutes. No coding required. Just want the extension, not the repo? Grab `dtp-ext-chrome-<version>.zip` from the newest [pre-release](https://github.com/oscoDOTblog/dtp-ext/releases) and start at step 2 — or install once from the Chrome Web Store ([Chrome](#chrome)).

### 1. Download

Clone or download this repo and unzip if needed. The folder must contain `manifest.json`.

### 2. Turn on Developer mode

In your browser, open **Extensions** (e.g. `chrome://extensions`), then enable **Developer mode**.

### 3. Load the extension

Choose **Load unpacked** and select the `dtp-ext` folder.

### 4. Open a new tab

When Chrome warns that the page was changed by the extension, **keep** the change or the new-tab override will not apply.

Click the toolbar icon to open the tool list.

## Docs

- [Architecture](docs/architecture.md) — internals, permissions, layout
- [Wallpapers](docs/wallpapers.md) — upload, shuffle, limits
- [Firefox](docs/firefox.md) — automated dev releases, one-time signing setup, desktop/Android install
- [Chrome](docs/chrome.md) — automated dev releases to the Chrome Web Store, one-time setup, install link
- [Wishlist](docs/wishlist.md) — planned work

## Firefox

The same folder loads in Firefox 140+ — one `manifest.json` serves both browsers (Chrome reads `background.service_worker`, Firefox reads `background.scripts`). Bandcamp MP3 tagging/ZIP runs in a hidden iframe on Firefox's background page instead of Chrome's offscreen document.

### Quick load (temporary)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json` in this folder.
3. Open a new tab and choose **Keep changes** when Firefox asks about the new-tab page.

Temporary add-ons are removed when Firefox quits; click **Reload** on that page after editing code.

### Dev loop with web-ext

```sh
npx web-ext run      # launches a fresh Firefox profile with the extension, auto-reloads on save
npx web-ext lint     # validates the manifest/code for Firefox
```

### Permanent install (auto-updating)

Every push to `dev` signs an unlisted build and publishes it as a GitHub pre-release ([workflow](.github/workflows/firefox-dev-release.yml)). Install the newest `dtp-ext-<version>.xpi` from **Releases** once (drag it onto Firefox); after that Firefox updates itself. One-time AMO/secrets setup and Android install: [docs/firefox.md](docs/firefox.md).

### Firefox notes

- If a tool doesn't inject on some site, check `about:addons` → dtp-ext → **Permissions** and allow access to all websites.
- Granting the optional **cookies** permission (VideoDL Cookies) can close the popup when Firefox shows its prompt; reopen it and click again — the grant sticks.
- `browser_specific_settings.gecko.data_collection_permissions` declares `none` (data only goes to your own endpoints / loopback). Revisit it before any public AMO listing.

## Chrome

Unpacked copies (the Setup steps above) are the developer flow: they never auto-update and need Developer mode on. For everyone else, every push to `dev` also publishes an unlisted Chrome Web Store build ([workflow](.github/workflows/chrome-dev-release.yml)):

1. Open the unlisted store link from [docs/chrome.md](docs/chrome.md) and click **Add to Chrome**.
2. Done — installed copies update themselves with every push, like the Firefox flow.

Prefer no store? Download `dtp-ext-chrome-<version>.zip` from the newest [pre-release](https://github.com/oscoDOTblog/dtp-ext/releases), unzip, and **Load unpacked** in `chrome://extensions`.

The two release workflows run independently: a store failure never blocks the Firefox release, and vice versa. One-time store/API setup and troubleshooting: [docs/chrome.md](docs/chrome.md).

## Browser support

Works on Chrome, Edge, and other Chromium browsers (including Opera via the shared-start redirect), and Firefox 140+ (see [Firefox](#firefox)).
