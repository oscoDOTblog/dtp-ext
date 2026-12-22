# Chrome: Chrome Web Store dev releases

Chrome can't self-update extensions installed off-store: unpacked folders and zip → Load-unpacked copies never auto-update. So the auto-updating Chrome channel is the **Chrome Web Store**, with the item kept **unlisted** — installable only through its direct link, never searchable, but it behaves like any store extension: one click to install, updates after that.

Publishing is automated: **every push to `dev` uploads and publishes a new store version**. You do the one-time setup below, install once, and from then on `git push` is the deploy — same as the Firefox flow.

**The two release workflows are independent.** A store failure (missing secrets, review delay, duplicate version) fails only the Chrome run and never blocks the Firefox release, and an AMO failure never blocks the store push. The one shared artifact is the GitHub pre-release, which the Firefox workflow owns; it always carries the newest Chrome zip regardless of store state.

For quick testing without the store, use the README's Setup section (`chrome://extensions` → **Load unpacked**).

## How it works

```
git push (dev)
  └─ .github/workflows/chrome-dev-release.yml   (runs alongside the Firefox workflow, independently)
       1. version = manifest base (x.y.z) + "." + run number  → e.g. 1.2.0.58
       2. web-ext lint, build → dtp-ext-chrome-1.2.0.58.zip
       3. chrome-webstore-upload-cli uploads the zip and submits it for review
       4. CWS review (usually automated) → version goes live on the unlisted page
Installed Chrome
  └─ updates itself from the store once the version is live
```

- **The repo's `manifest.json` keeps the base version** (`1.2.0`), the same convention as the Firefox workflow; the packaged copy gets the 4-part version and nothing is committed back to `dev`.
- **Review gates every version.** The first submission is manual (below); later versions are usually reviewed quickly and automatically, but CWS can occasionally take days (likely triggers here: broad host permissions, the vendored Twitch ad-block engine). The store build goes live only after review — the pre-release zip always has the newest code.
- **The store build and the release zip are stamped independently** (each workflow has its own run numbers), so their last version component may differ. Harmless: both are newer than the base version.
- **Skipped for docs-only pushes** (`docs/**`, `*.md`). Run it manually from **Actions → Chrome dev release → Run workflow**.

## One-time setup

### 1. Create the store item (manual, once)

1. Register as a Chrome Web Store developer at <https://chromewebstore.google.com/devconsole> (one-time $5 fee).
2. Build a zip locally and upload it as a new item:
   ```sh
   npx web-ext build   # → web-ext-artifacts/dtp-ext-<version>.zip
   ```
   Devconsole → **New item** → upload that zip.
3. Fill the required listing fields (short description, category, one screenshot) and the **Privacy practices** tab (single purpose plus a line per permission; the manifest already declares `data_collection_permissions: none`).
4. Set **Visibility → Unlisted**, then **Submit for review**.
5. When it's live, open the item page and copy its URL — it ends in the item's 32-character **extension ID** (also shown in the devconsole URL). Note your **publisher ID** from the devconsole URL or its Settings page.
6. Replace `REPLACE_ME` in the install step below with your real store link so users can reach it from the README.

### 2. Create Google API credentials

Follow the 10-minute guide (with screenshots): <https://github.com/fregante/chrome-webstore-upload-keys>. In short:

1. Create a Google Cloud project at <https://console.developers.google.com/apis/credentials>.
2. Configure the OAuth consent screen, then **Create OAuth client** (type **Desktop app**) — that's your `CLIENT_ID` and `CLIENT_SECRET`.
3. Enable the Chrome Web Store API: <https://console.cloud.google.com/apis/library/chromewebstore.googleapis.com>.
4. Run `npx chrome-webstore-upload-keys`, paste the client ID/secret, approve the browser prompt — it prints the `REFRESH_TOKEN`.

### 3. Add them as GitHub repository secrets

| Name | Value |
|---|---|
| `CWS_CLIENT_ID` | OAuth client ID |
| `CWS_CLIENT_SECRET` | OAuth client secret |
| `CWS_REFRESH_TOKEN` | OAuth refresh token |
| `CWS_EXTENSION_ID` | 32-character item ID from the store link |
| `CWS_PUBLISHER_ID` | Publisher ID from the devconsole |

Or with the GitHub CLI from the repo root (prompts for each value, so nothing lands in shell history):

```sh
gh secret set CWS_CLIENT_ID
gh secret set CWS_CLIENT_SECRET
gh secret set CWS_REFRESH_TOKEN
gh secret set CWS_EXTENSION_ID
gh secret set CWS_PUBLISHER_ID
```

Secrets are never exposed to pull requests from forks, and the workflow only runs for this repository.

### 4. Trigger the first build

Push to `dev`, or run the workflow manually (**Actions → Chrome dev release → Run workflow**, branch `dev`). Each run uploads the stamped zip and submits it for review; approved versions appear on the item page on their own.

### 5. Install once

1. Open the store item link: <https://chromewebstore.google.com/detail/REPLACE_ME>
2. Click **Add to Chrome**.
3. Open a new tab and choose **Keep changes** so the dtp-ext new-tab page applies.

The item stays unlisted; share the same link with anyone (it's linked from the README and every release's notes).

## Updates

Nothing to do: Chrome updates store extensions in the background once a version is live. To force a check: `chrome://extensions` → enable Developer mode → **Update** in the top bar.

## Local publishing (not needed day to day)

Avoid it once CI is running — CI stamps `x.y.z.<run number>`, so it never collides with the base version. If you must publish by hand, from a checkout:

```sh
CLIENT_ID=… CLIENT_SECRET=… REFRESH_TOKEN=… EXTENSION_ID=… PUBLISHER_ID=… \
  npx chrome-webstore-upload-cli --source web-ext-artifacts/dtp-ext-<version>.zip
```

For local testing use the README's Setup steps instead; they don't touch the store.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Workflow fails asking for secrets | Add the five `CWS_*` secrets (step 3). |
| `invalid_grant` / 401 from Google | The refresh token expired or was revoked. Re-run `npx chrome-webstore-upload-keys` and update `CWS_REFRESH_TOKEN`. |
| Publish fails — item/version **in review** | A previous version is still under review and publishing blocks until it's approved. Wait for CWS's email, then push again. |
| Upload fails: **version already exists** | A **Re-run jobs** reuses the run number, so that version was already uploaded. Use **Run workflow** (new run number) or push again. |
| Upload fails: **version must be greater** | Something was uploaded by hand with a higher version. Upload newer versions from the devconsole or wait for CI run numbers to pass it. |
| Item **rejected** in review | Check the devconsole / email for the reason (usually the Privacy practices tab). Fix the listing, then push again. |
| Installed copy doesn't update | The newest version may still be in review — check the item's status in the devconsole. Force a check: `chrome://extensions` → Developer mode → **Update**. |
| Store link 404s | The first review hasn't completed, or visibility was changed. Check the devconsole. |

## How the store flow compares with Firefox

- Firefox signs unlisted `.xpi` builds and self-hosts the update manifest, so updates are near-instant. Chrome has no off-store auto-update, so the store is the channel — every version passes CWS review first.
- The unlisted store link is the Chrome counterpart of installing a signed `.xpi` from Releases: install once, then updates happen automatically.
- The `dtp-ext-chrome-<version>.zip` attached to every pre-release remains for offline/unpacked installs; it never auto-updates.
- Both workflows run on every non-docs push to `dev` and fail independently: one failing never blocks the other.
