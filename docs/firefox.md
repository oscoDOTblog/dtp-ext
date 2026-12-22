# Firefox: unlisted builds and automated dev releases

Release Firefox only keeps **signed** add-ons installed. An **unlisted** add-on is signed by Mozilla but never appears on addons.mozilla.org (AMO): you get a `.xpi` file and install it yourself. Review is automated, so signing normally takes seconds to a couple of minutes.

Signing is automated: **every push to `dev` produces a signed build**, publishes it as a GitHub pre-release, and installed copies update themselves. You do the one-time setup below, install once, and from then on `git push` is the deploy.

For quick testing without signing, see [Firefox in the README](../README.md#firefox) (`about:debugging` temporary load or `npx web-ext run`).

## How it works

```
git push (dev)
  └─ .github/workflows/firefox-dev-release.yml
       1. version  = manifest base (x.y.z) + "." + run number  → e.g. 1.2.0.57
       2. web-ext lint, build (Chrome zip), sign --channel=unlisted
       3. GitHub pre-release v1.2.0.57 with dtp-ext-1.2.0.57.xpi + dtp-ext-chrome-1.2.0.57.zip
       4. updates.json on the `updates` branch → points at the new .xpi
Installed Firefox
  └─ polls browser_specific_settings.gecko.update_url (≈ daily) → upgrades in place
```

- **The repo's `manifest.json` keeps the base version** (`1.2.0`). CI writes the 4-part version into the packaged copy only, so nothing is committed back to `dev`. Edit the base by hand for real version bumps (`1.2.0` → `1.3.0`); keep it `x.y.z` or the workflow fails.
- **Skipped for docs-only pushes** (`docs/**`, `*.md`). Run it manually from **Actions → Firefox dev release → Run workflow**.
- **Releases are public** (the repo is public). Anyone with an installed copy gets the same updates.

## One-time setup

### 1. Create an AMO developer account

1. Go to <https://addons.mozilla.org/developers/> and sign in with a Mozilla account (or create one).
2. Accept the developer agreement when prompted the first time you open the Developer Hub.

### 2. Create API credentials

1. Open <https://addons.mozilla.org/developers/addon/api/key/> (**Developer Hub → Tools → Manage API Keys**).
2. Click **Generate new credentials**.
3. Copy both values:
   - **JWT issuer** → API key (looks like `user:12345678:123`)
   - **JWT secret** → API secret (a long hex string; shown once)

### 3. Add them as GitHub repository secrets

On GitHub: **Settings → Secrets and variables → Actions → New repository secret**, add:

| Name | Value |
|---|---|
| `WEB_EXT_API_KEY` | JWT issuer |
| `WEB_EXT_API_SECRET` | JWT secret |

Or with the GitHub CLI from the repo root (prompts for each value, so nothing lands in shell history):

```sh
gh secret set WEB_EXT_API_KEY
gh secret set WEB_EXT_API_SECRET
```

Secrets are never exposed to pull requests from forks, and the workflow only runs for this repository.

### 4. Trigger the first build

Push to `dev`, or run the workflow manually (**Actions → Firefox dev release → Run workflow**, branch `dev`). The first successful run:

- registers the add-on ID `dtp-ext@dtp-ext` (`browser_specific_settings.gecko.id`) to your AMO account. **Never change this ID**, or Firefox treats later builds as a different add-on;
- creates the `updates` branch holding `updates.json`.

**Moving from `dtp-os@dtp-os`:** builds up to `v1.2.0.23` used that ID, and Firefox sees this as a separate add-on. Install the new `.xpi` once, then remove the old add-on. Settings and wallpapers don't carry over, so copy anything you want to keep first.

### 5. Install once

**Firefox desktop**

1. Open the repo's **Releases** page and download `dtp-ext-<version>.xpi` from the newest pre-release.
2. Drag it onto a Firefox window, **or** open `about:addons` → gear icon → **Install Add-on From File…**, and approve the permissions prompt.
3. Open a new tab and choose **Keep changes** so the dtp-ext new-tab page applies.
4. In `about:addons` → **dtp-ext** → **Permissions**, confirm access to all websites is on (needed for Copy Section, Emoji Autocomplete, Bandcamp, Twitch, and YouTube tools).

**Firefox for Android** (142+)

1. Download the same `.xpi` on the phone.
2. **Settings → About Firefox**, tap the Firefox logo 5 times to unlock the debug menu, go back to Settings, and use **Install extension from file**. If that option is missing on your release channel, use Firefox Nightly.
3. Android has no new-tab override or right-click menus; the popup opens as a tab (full tab height) under **⋮ menu → Extensions → dtp-ext**. The YouTube watch-page panel is on by default and targets the desktop site, so on Android use **Request desktop site** on the YouTube tab.

**Chrome** now has its own auto-updating channel: every push to `dev` also publishes an unlisted Chrome Web Store build — see [docs/chrome.md](chrome.md). Loading the repo folder unpacked or unzipping `dtp-ext-chrome-<version>.zip` from a release still works, but those copies never auto-update.

## Updates

After the first install there's nothing to do: Firefox checks `update_url` about once a day. To pull the newest build immediately: `about:addons` → gear icon → **Check for Updates**.

To confirm what's live, open the raw update manifest:
<https://raw.githubusercontent.com/oscoDOTblog/dtp-ext/updates/updates.json> (GitHub caches this for a few minutes).

## Local signing (not needed day to day)

Avoid it once CI is running. A locally signed build uses the repo's base version (`1.2.0`), which is *lower* than CI's `1.2.0.N`, and AMO rejects version numbers it has already seen. For local testing use `npx web-ext run` instead. If you ever must sign by hand, export the same credentials as `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET` in your shell and run `npx web-ext sign --channel=unlisted`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Sign step times out / version **awaiting review** | AMO flagged the build for manual review (most likely trigger: the vendored Twitch ad-block engine). Wait for AMO's email. That run's release isn't published; the next push produces a new version. |
| `Version … already exists` after **Re-run jobs** | A re-run reuses the same run number, so the version was already signed. Use **Run workflow** (new run number) or push again. |
| Workflow fails on "manifest.json version must be x.y.z" | Keep `version` in `manifest.json` to three parts; CI adds the fourth. |
| Workflow fails asking for secrets | Add `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET` (step 3). |
| Unauthorized / 401 from AMO | Regenerate credentials on AMO and update both secrets. |
| `Duplicate add-on ID found` | The `gecko.id` is taken by another account. Change it once (e.g. `dtp-ext@<your-handle>`) in `manifest.json` and keep it from then on. |
| Installed copy doesn't update | Check `about:addons` → **Check for Updates**, and that the installed version is lower than `updates.json`'s. Builds installed before `update_url` was added never auto-update; reinstall once from a release. |
| "This add-on could not be installed because it has not been verified" | You installed an unsigned zip (e.g. the Chrome zip, or `web-ext build`). Use the signed `.xpi`. |

## How the Firefox build differs from Chrome

The same folder serves both browsers:

- **Background:** Chrome reads `background.service_worker`; Firefox reads `background.scripts` (a DOM-backed event page).
- **Bandcamp MP3 tagging / album ZIP:** Chrome uses an offscreen document; Firefox loads `bandcamp-download.html` in a hidden iframe on the background page (`js/lib/bandcampDownload.js`).
- **Optional cookies permission:** requested synchronously from the click so Firefox keeps the user gesture (`js/lib/videodlCookieSync.js`).
- **Firefox-only manifest keys** (`browser_specific_settings`: add-on ID, minimum versions, `update_url`, data-collection declaration) are ignored by Chrome.
