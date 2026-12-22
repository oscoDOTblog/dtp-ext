import {
  formatVendoredDate,
  TWITCH_AD_BLOCK_RELEASES_URL,
  VENDORED_DATE,
  VENDORED_VERSION,
} from "./lib/twitchAdBlockMeta.js";
import { getTwitchAdBlockEnabled } from "./lib/twitchAdBlockSettings.js";
import { checkForVaftUpdate } from "./lib/twitchAdBlockUpdateClient.js";
import { getTwitchEmotesEnabled } from "./lib/twitchEmoteRegistration.js";
import { mountTwitchVideoCatalogPanel } from "./twitchVideoCatalogPanel.js";

async function syncTwitchSetting(type, enabled) {
  const response = await chrome.runtime.sendMessage({ type, enabled });
  if (!response?.ok) {
    throw new Error(response?.error || "Could not save Twitch setting.");
  }
  return response.enabled;
}

function mountTwitchEmotesToggle(panel, showToast) {
  const row = document.createElement("label");
  row.className = "branding-enable-row";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.className = "branding-enable-input";
  input.id = "twitch-emotes-enabled";
  input.disabled = true;
  const label = document.createElement("span");
  label.textContent = "Enable chat emotes";
  row.append(input, label);

  const description = document.createElement("p");
  description.className = "tool-form-desc";
  description.textContent = "Show 7TV, BetterTTV, and FFZ emotes in Twitch chat and add a picker beside Chat.";
  panel.append(row, description);

  input.addEventListener("change", async () => {
    const enabled = input.checked;
    input.disabled = true;
    try {
      input.checked = await syncTwitchSetting("dtp-twitch-emotes-sync", enabled);
      showToast("Chat emotes setting saved. Reload open Twitch chats.");
    } catch (err) {
      input.checked = await getTwitchEmotesEnabled().catch(() => !enabled);
      showToast(err.message, true);
    } finally {
      input.disabled = false;
    }
  });

  getTwitchEmotesEnabled().then((enabled) => {
    input.checked = enabled;
    input.disabled = false;
  }).catch(() => {
    description.textContent = "Could not load the chat emotes setting. Reopen the popup to retry.";
  });
}

export function mountTwitchAdBlockTool(container, { showToast }) {
  const panel = document.createElement("div");
  panel.className = "tool-form-panel";

  const desc = document.createElement("p");
  desc.className = "tool-form-desc";
  desc.textContent =
    "Uses vaft to block live, replay, and overlay ads on Twitch. Video may go blank during an ad break if Twitch offers no clean stream. May conflict with the official 7TV extension, Purple AdBlock, or TTV-AB.";

  const enableRow = document.createElement("label");
  enableRow.className = "branding-enable-row";

  const enableInput = document.createElement("input");
  enableInput.type = "checkbox";
  enableInput.className = "branding-enable-input";
  enableInput.id = "twitch-ad-block-enabled";
  enableInput.disabled = true;

  const enableLabel = document.createElement("span");
  enableLabel.textContent = "Block Twitch ads";

  enableRow.append(enableInput, enableLabel);

  const videoRow = document.createElement("label");
  videoRow.className = "branding-enable-row";
  const videoInput = document.createElement("input");
  videoInput.type = "checkbox";
  videoInput.className = "branding-enable-input";
  videoInput.id = "twitch-video-catalog-play";
  videoInput.disabled = true;
  const videoLabel = document.createElement("span");
  videoLabel.textContent = "Play YouTube during blank ad breaks";
  videoRow.append(videoInput, videoLabel);

  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.className = "tool-btn";
  previewBtn.textContent = "Preview ad break (30s)";
  let isPreviewing = false;

  const statusEl = document.createElement("p");
  statusEl.className = "tool-form-desc twitch-ad-block-status";
  statusEl.textContent = "Loading Twitch Ad Block setting…";

  const updateStatusEl = document.createElement("p");
  updateStatusEl.className = "tool-form-desc twitch-ad-block-update-status";
  updateStatusEl.hidden = true;

  const footer = document.createElement("div");
  footer.className = "twitch-ad-block-footer";

  const versionEl = document.createElement("p");
  versionEl.className = "twitch-ad-block-meta";
  versionEl.textContent = `Engine: vaft ${VENDORED_VERSION}`;

  const updatedEl = document.createElement("p");
  updatedEl.className = "twitch-ad-block-meta";
  updatedEl.textContent = `Last updated: ${formatVendoredDate(VENDORED_DATE)}`;

  const upstreamLink = document.createElement("a");
  upstreamLink.className = "twitch-ad-block-link";
  upstreamLink.href = TWITCH_AD_BLOCK_RELEASES_URL;
  upstreamLink.target = "_blank";
  upstreamLink.rel = "noopener noreferrer";
  upstreamLink.textContent = "View releases";

  const checkBtn = document.createElement("button");
  checkBtn.type = "button";
  checkBtn.className = "tool-btn";
  checkBtn.textContent = "Check for updates";

  footer.append(versionEl, updatedEl, upstreamLink, checkBtn);

  const note = document.createElement("p");
  note.className = "tool-form-desc twitch-ad-block-note";
  note.textContent =
    "Ad blocking may violate Twitch ToS. Twitch Turbo is the official ad-free option.";

  panel.append(desc, enableRow, videoRow, previewBtn, statusEl, updateStatusEl, footer, note);
  mountTwitchEmotesToggle(panel, showToast);
  const unmountCatalog = mountTwitchVideoCatalogPanel(panel, showToast);
  container.appendChild(panel);

  let isSaving = false;
  let isChecking = false;

  function setStatus(enabled) {
    enableInput.checked = enabled;
    statusEl.textContent = enabled
      ? "Enabled — reload open streams and pages with Twitch embeds to apply."
      : "Disabled — reload open streams and pages with Twitch embeds to stop blocking.";
  }

  const VIDEO_PLAY_KEY = "twitchVideoBreakPlayEnabled";

  async function getVideoBreakPlayEnabled() {
    const settings = await chrome.storage.local.get({ [VIDEO_PLAY_KEY]: true });
    return settings[VIDEO_PLAY_KEY] !== false;
  }

  function setVideoBreakPlayEnabled(enabled) {
    return chrome.storage.local.set({ [VIDEO_PLAY_KEY]: enabled });
  }

  getVideoBreakPlayEnabled().then((enabled) => {
    videoInput.checked = enabled;
    videoInput.disabled = false;
  }).catch(() => {
    videoInput.disabled = false;
  });

  videoInput.addEventListener("change", async () => {
    const enabled = videoInput.checked;
    videoInput.disabled = true;
    try {
      await setVideoBreakPlayEnabled(enabled);
      showToast("Reload open Twitch streams to apply.");
    } catch (err) {
      videoInput.checked = !enabled;
      showToast(err?.message || "Could not save the ad-break video setting.", true);
    } finally {
      videoInput.disabled = false;
    }
  });

  previewBtn.addEventListener("click", async () => {
    if (isPreviewing) {
      isPreviewing = false;
      previewBtn.disabled = true;
      try {
        const response = await chrome.runtime.sendMessage({
          type: "dtp-twitch-ad-break-force",
          force: false,
        });
        if (!response?.ok) throw new Error(response?.error || "Could not stop the preview.");
        previewBtn.textContent = "Preview ad break (30s)";
        showToast("Preview stopped.");
      } catch (err) {
        isPreviewing = true;
        showToast(err?.message || "Could not stop the preview.", true);
      } finally {
        previewBtn.disabled = false;
      }
      return;
    }

    previewBtn.disabled = true;
    try {
      const blockerEnabled = await getTwitchAdBlockEnabled().catch(() => false);
      if (!blockerEnabled) {
        throw new Error("Enable “Block Twitch ads” first, then reload your Twitch tabs.");
      }
      if (!videoInput.checked) {
        throw new Error("Enable “Play YouTube during blank ad breaks” first.");
      }
      const { twitchVideoCatalogState } = await chrome.storage.local.get("twitchVideoCatalogState");
      if (!twitchVideoCatalogState?.catalog?.entries?.length) {
        throw new Error("Refresh the video catalog first — there is nothing to play.");
      }
      const response = await chrome.runtime.sendMessage({
        type: "dtp-twitch-ad-break-force",
        force: true,
        seconds: 30,
      });
      if (!response?.ok) throw new Error(response?.error || "Could not start the preview.");
      isPreviewing = true;
      previewBtn.textContent = "Stop preview";
      showToast("Previewing a 30-second ad break on your Twitch tab.");
    } catch (err) {
      showToast(err?.message || "Could not start the preview.", true);
    } finally {
      previewBtn.disabled = false;
    }
  });

  async function applyEnabled(enabled) {
    isSaving = true;
    enableInput.disabled = true;

    try {
      const savedEnabled = await syncTwitchSetting("dtp-twitch-adblock-sync", enabled);
      setStatus(savedEnabled);
      showToast(savedEnabled ? "Twitch Ad Block enabled." : "Twitch Ad Block disabled.");
    } catch (err) {
      const savedEnabled = await getTwitchAdBlockEnabled().catch(() => !enabled);
      setStatus(savedEnabled);
      showToast(err?.message || "Could not change Twitch Ad Block setting.", true);
    } finally {
      isSaving = false;
      enableInput.disabled = false;
    }
  }

  enableInput.addEventListener("change", () => {
    if (isSaving) {
      return;
    }
    applyEnabled(enableInput.checked);
  });

  checkBtn.addEventListener("click", async () => {
    if (isChecking) {
      return;
    }

    isChecking = true;
    checkBtn.disabled = true;
    checkBtn.textContent = "Checking…";
    updateStatusEl.hidden = true;
    updateStatusEl.textContent = "";

    try {
      const result = await checkForVaftUpdate();

      if (result.isNewer) {
        const releaseLink = upstreamLink.cloneNode();
        releaseLink.href = result.releaseUrl;
        releaseLink.textContent = result.latest;
        updateStatusEl.replaceChildren(
          "Upstream update available: ",
          releaseLink,
          ". Update dtp-ext when it ships this version."
        );
        updateStatusEl.hidden = false;
        showToast(`Update available: ${result.latest}`);
        return;
      }

      showToast(`You're on the latest (${result.current}).`);
    } catch (err) {
      showToast(err?.message || "Could not check for updates.", true);
    } finally {
      isChecking = false;
      checkBtn.disabled = false;
      checkBtn.textContent = "Check for updates";
    }
  });

  getTwitchAdBlockEnabled()
    .then((enabled) => {
      setStatus(enabled);
      enableInput.disabled = false;
    })
    .catch(() => {
      statusEl.textContent = "Could not load the setting. Reopen the popup to retry.";
    });

  return unmountCatalog;
}
