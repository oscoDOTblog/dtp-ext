import {
  DEFAULT_TWITCH_VIDEO_CHANNEL,
  getTwitchVideoCatalogState,
  TWITCH_VIDEO_CATALOG_KEY,
} from "./lib/twitchVideoCatalog.js";

export function mountTwitchVideoCatalogPanel(panel, showToast) {
  const form = document.createElement("form");
  form.className = "twitch-video-catalog";

  const label = document.createElement("label");
  label.className = "tool-label";
  label.htmlFor = "twitch-video-channel";
  label.textContent = "YouTube channel for blank ad breaks";
  const input = document.createElement("input");
  input.className = "tool-input";
  input.id = label.htmlFor;
  input.type = "url";
  input.maxLength = 512;
  input.required = true;
  input.value = DEFAULT_TWITCH_VIDEO_CHANNEL;

  const button = document.createElement("button");
  button.className = "tool-btn";
  button.type = "submit";
  const status = document.createElement("p");
  status.className = "tool-form-desc";
  status.setAttribute("role", "status");
  form.append(label, input, button, status);
  panel.append(form);

  let state;
  let starting = false;
  let checking = false;
  let disposed = false;
  let poll;

  async function check() {
    if (checking) return;
    checking = true;
    try {
      await chrome.runtime.sendMessage({ type: "dtp-twitch-video-catalog-check" });
    } catch {
      // The background alarm also checks the job when the popup is closed.
    } finally {
      checking = false;
    }
  }

  function update() {
    const running = starting || Boolean(state?.refresh);
    input.disabled = !state || running;
    button.disabled = input.disabled;
    button.textContent = running ? "Refreshing video catalog…" : "Refresh video catalog";

    const catalog = state?.catalog;
    const count = catalog?.entries.length ?? 0;
    const summary = catalog
      ? `${count.toLocaleString()} ${count === 1 ? "video" : "videos"} saved · ${new Date(catalog.refreshedAt).toLocaleString()}`
      : "No videos saved yet.";
    status.textContent = !state ? "Loading catalog…" : summary;
    if (running) status.textContent += " VideoDL is reading the channel.";
    if (state?.error) status.textContent += ` ${state.error}`;

    if (state?.refresh && !poll) {
      poll = setInterval(check, 2500);
    } else if (!state?.refresh && poll) {
      clearInterval(poll);
      poll = null;
    }
  }

  function onStorageChanged(changes, area) {
    if (area !== "local" || !changes[TWITCH_VIDEO_CATALOG_KEY]) return;
    const next = changes[TWITCH_VIDEO_CATALOG_KEY].newValue ?? {};
    if (!state || next.catalog?.refreshedAt !== state.catalog?.refreshedAt) {
      input.value = next.catalog?.channelUrl ?? DEFAULT_TWITCH_VIDEO_CHANNEL;
    }
    state = next;
    update();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    starting = true;
    update();
    try {
      const response = await chrome.runtime.sendMessage({
        type: "dtp-twitch-video-catalog-start",
        channelUrl: input.value,
      });
      if (!response?.ok) throw new Error(response?.error || "Could not start the refresh.");
    } catch (err) {
      if (!disposed) showToast(err.message, true);
    } finally {
      starting = false;
      if (!disposed) update();
    }
  });

  chrome.storage.onChanged.addListener(onStorageChanged);
  update();
  getTwitchVideoCatalogState().then((loaded) => {
    if (disposed || state) return;
    state = loaded;
    input.value = loaded.refresh?.channelUrl ?? loaded.catalog?.channelUrl ?? DEFAULT_TWITCH_VIDEO_CHANNEL;
    update();
  }).catch(() => {
    if (!disposed) status.textContent = "Couldn’t read the saved catalog. Reopen the popup to retry.";
  });

  return () => {
    disposed = true;
    clearInterval(poll);
    chrome.storage.onChanged.removeListener(onStorageChanged);
  };
}
