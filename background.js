import { syncTwitchAdBlockRegistration, syncTwitchAdBreakBridgeRegistration } from "./js/lib/twitchAdBlockRegistration.js";
import {
  getTwitchAdBlockEnabled,
  setTwitchAdBlockEnabled,
} from "./js/lib/twitchAdBlockSettings.js";
import {
  checkTwitchVideoCatalogRefresh,
  resumeTwitchVideoCatalogRefresh,
  startTwitchVideoCatalogRefresh,
  TWITCH_VIDEO_CATALOG_ALARM,
} from "./js/lib/twitchVideoCatalog.js";
import { getTwitchEmoteCatalog } from "./js/lib/twitchEmoteCatalog.js";
import {
  getTwitchEmotesEnabled,
  setTwitchEmotesEnabled,
  syncTwitchEmoteRegistration,
  TWITCH_EMOTES_KEY,
} from "./js/lib/twitchEmoteRegistration.js";
import { syncEmojiAutocompleteRegistration } from "./js/lib/emojiAutocompleteRegistration.js";
import { getEmojiAutocompleteEnabled } from "./js/lib/emojiAutocompleteSettings.js";
import { syncBandcampStreamerRegistration } from "./js/lib/bandcampStreamerRegistration.js";
import { getBandcampStreamerEnabled } from "./js/lib/bandcampStreamerSettings.js";
import {
  syncYoutubeWatchPlaylistFromStorage,
  YOUTUBE_WATCH_PLAYLIST_KEY,
} from "./js/lib/youtubeWatchPlaylistRegistration.js";
import {
  syncUsagePaceBarsFromStorage,
  USAGE_PACE_BARS_KEY,
} from "./js/lib/usagePaceBarsRegistration.js";
import { downloadBandcampTrack, stageBandcampTrack, downloadBandcampZip } from "./js/lib/bandcampDownload.js";
import {
  COPY_SECTION_CSS_FILE,
  COPY_SECTION_ENGINE_FILE,
  COPY_SECTION_MENU_MODES,
  syncCopySectionRegistration,
} from "./js/lib/copySectionRegistration.js";
import {
  getCopySectionEnabled,
  getCopySectionFormat,
} from "./js/lib/copySectionSettings.js";
import { ALARM_NAME, SETTINGS_KEY } from "./js/lib/videodlCookieSettings.js";
import {
  syncVideodlCookieAlarm,
  syncVideodlCookies,
} from "./js/lib/videodlCookieSync.js";

const FORM_INJECT_ENGINE_FILE = "js/inject/formInjectEngine.global.js";

function createTwitchSettingSync(getEnabled, setEnabled, register) {
  let pending = Promise.resolve();
  return (requestedEnabled) => {
    const sync = pending.then(async () => {
      const savedEnabled = await getEnabled();
      const enabled = requestedEnabled ?? savedEnabled;
      await register(enabled);

      if (enabled !== savedEnabled) {
        try {
          await setEnabled(enabled);
        } catch (err) {
          await register(savedEnabled).catch((rollbackError) => {
            console.error("Twitch content script registration rollback failed:", rollbackError);
          });
          throw err;
        }
      }
      return enabled;
    });
    pending = sync.catch(() => {});
    return sync;
  };
}

const syncTwitchAdBlock = createTwitchSettingSync(
  getTwitchAdBlockEnabled, setTwitchAdBlockEnabled, syncTwitchAdBlockRegistration
);
const syncTwitchAdBreakBridge = createTwitchSettingSync(
  getTwitchAdBlockEnabled, setTwitchAdBlockEnabled, syncTwitchAdBreakBridgeRegistration
);
const syncTwitchEmotes = createTwitchSettingSync(
  getTwitchEmotesEnabled, setTwitchEmotesEnabled, syncTwitchEmoteRegistration
);

async function syncEmojiAutocompleteFromStorage() {
  const enabled = await getEmojiAutocompleteEnabled();
  await syncEmojiAutocompleteRegistration(enabled);
}

async function syncBandcampStreamerFromStorage() {
  const enabled = await getBandcampStreamerEnabled();
  await syncBandcampStreamerRegistration(enabled);
}

async function syncCopySectionFromStorage() {
  const enabled = await getCopySectionEnabled();
  await syncCopySectionRegistration(enabled);
}

async function syncAllContentScriptsFromStorage() {
  await Promise.all([
    syncTwitchAdBlock(),
    syncTwitchAdBreakBridge(),
    syncTwitchEmotes(),
    syncEmojiAutocompleteFromStorage(),
    syncCopySectionFromStorage(),
    syncBandcampStreamerFromStorage(),
    syncYoutubeWatchPlaylistFromStorage(),
    syncUsagePaceBarsFromStorage(),
  ]);
}

function resumeTwitchCatalog() {
  resumeTwitchVideoCatalogRefresh().catch((err) => {
    console.error("Twitch video catalog startup sync failed:", err);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  resumeTwitchCatalog();
  syncAllContentScriptsFromStorage().catch((err) => {
    console.error("Content script install sync failed:", err);
  });
  syncVideodlCookieAlarm().catch((err) => {
    console.error("VideoDL cookie alarm install sync failed:", err);
  });
});

chrome.runtime.onStartup.addListener(() => {
  resumeTwitchCatalog();
  syncAllContentScriptsFromStorage().catch((err) => {
    console.error("Content script startup sync failed:", err);
  });
  syncVideodlCookieAlarm().catch((err) => {
    console.error("VideoDL cookie alarm startup sync failed:", err);
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (changes.twitchAdBlockEnabled) {
    syncTwitchAdBlock().catch((err) => {
      console.error("Twitch Ad Block storage sync failed:", err);
    });
  }

  if (changes[TWITCH_EMOTES_KEY]) {
    syncTwitchEmotes().catch((err) => {
      console.error("Twitch Emotes storage sync failed:", err);
    });
  }

  if (changes.emojiAutocompleteEnabled) {
    const enabled = changes.emojiAutocompleteEnabled.newValue !== false;
    syncEmojiAutocompleteRegistration(enabled).catch((err) => {
      console.error("Emoji autocomplete storage sync failed:", err);
    });
  }

  if (changes.copySectionEnabled) {
    const enabled = changes.copySectionEnabled.newValue !== false;
    syncCopySectionRegistration(enabled).catch((err) => {
      console.error("Copy Section storage sync failed:", err);
    });
  }

  if (changes.bandcampStreamerEnabled) {
    const enabled = changes.bandcampStreamerEnabled.newValue === true;
    syncBandcampStreamerRegistration(enabled).catch((err) => {
      console.error("Bandcamp Streamer storage sync failed:", err);
    });
  }

  if (changes[YOUTUBE_WATCH_PLAYLIST_KEY]) {
    syncYoutubeWatchPlaylistFromStorage().catch((err) => {
      console.error("YouTube playlist storage sync failed:", err);
    });
  }

  if (changes[USAGE_PACE_BARS_KEY]) {
    syncUsagePaceBarsFromStorage().catch((err) => {
      console.error("Usage pace bars storage sync failed:", err);
    });
  }

  if (changes[SETTINGS_KEY]) {
    syncVideodlCookieAlarm().catch((err) => {
      console.error("VideoDL cookie alarm storage sync failed:", err);
    });
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === TWITCH_VIDEO_CATALOG_ALARM) {
    checkTwitchVideoCatalogRefresh().catch((err) => {
      console.error("Twitch video catalog refresh failed:", err);
    });
    return;
  }
  if (alarm?.name !== ALARM_NAME) {
    return;
  }
  syncVideodlCookies({ requestPermission: false }).catch((err) => {
    console.error("VideoDL cookie auto-sync failed:", err?.message || err);
  });
});

async function runCopySectionInTab(tabId, frameId, mode) {
  const format = await getCopySectionFormat();
  const target =
    typeof frameId === "number" ? { tabId, frameIds: [frameId] } : { tabId };

  await chrome.scripting
    .insertCSS({ target, files: [COPY_SECTION_CSS_FILE] })
    .catch(() => {});

  await chrome.scripting.executeScript({
    target,
    files: [COPY_SECTION_ENGINE_FILE],
  });

  await chrome.scripting.executeScript({
    target,
    func: (payload) => {
      const engine = globalThis.DtpCopySectionEngine;
      if (!engine) {
        throw new Error("Copy Section engine failed to load.");
      }
      return engine.run(payload);
    },
    args: [{ mode, format, copyInPage: true }],
  });
}

chrome.contextMenus?.onClicked?.addListener((info, tab) => {
  const mode = COPY_SECTION_MENU_MODES[info.menuItemId];
  if (!mode || !tab?.id) {
    return;
  }

  runCopySectionInTab(tab.id, info.frameId, mode).catch((err) => {
    console.error("Copy Section failed:", err);
  });
});

async function forceTwitchAdBreakPreview(message) {
  const tabs = await chrome.tabs.query({ url: ["*://*.twitch.tv/*"] });
  const target = tabs.find((tab) => tab.active) ?? tabs[0];
  if (!target) {
    throw new Error("No Twitch tab is open. Open a Twitch stream and try again.");
  }
  try {
    await chrome.tabs.sendMessage(target.id, {
      type: "dtp-twitch-ad-break-force",
      force: message.force !== false,
      seconds: Math.min(300, Math.max(30, Math.round(Number(message.seconds) || 90))),
    });
  } catch {
    throw new Error("Could not reach that Twitch tab. Enable the Twitch Ad Block and reload the tab.");
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "dtp-twitch-video-catalog-start" || message?.type === "dtp-twitch-video-catalog-check") {
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return;
    const operation = message.type === "dtp-twitch-video-catalog-start"
      ? startTwitchVideoCatalogRefresh(message.channelUrl)
      : checkTwitchVideoCatalogRefresh();
    operation.then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err?.message || String(err) })
    );
    return true;
  }
  if (message?.type === "dtp-twitch-ad-break-force") {
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return;
    forceTwitchAdBreakPreview(message).then(
      (response) => sendResponse(response),
      (err) => sendResponse({ ok: false, error: err?.message || String(err) })
    );
    return true;
  }
  if (message?.type === "dtp-bandcamp-download") {
    downloadBandcampTrack(message, sender).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err.message })
    );
    return true;
  }

  // Album ZIP flow: stage one tagged track (returns a blob URL, no
  // download), then zip the staged set into a single download.
  if (message?.type === "dtp-bandcamp-stage-mp3") {
    stageBandcampTrack(message, sender).then(
      (url) => sendResponse({ ok: true, url }),
      (err) => sendResponse({ ok: false, error: err.message })
    );
    return true;
  }

  if (message?.type === "dtp-bandcamp-download-zip") {
    downloadBandcampZip(message, sender).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ ok: false, error: err.message })
    );
    return true;
  }

  // Byte-progress pings from the offscreen document during album staging,
  // forwarded to the tab that requested the download.
  if (message?.type === "dtp-bandcamp-stage-progress") {
    if (message.tabId) {
      chrome.tabs.sendMessage(message.tabId, message).catch(() => {});
    }
    sendResponse({ ok: true });
    return;
  }

  if (message?.type === "dtp-ping") {
    sendResponse({ ok: true });
    return;
  }

  if (message?.type === "dtp-twitch-adblock-sync" || message?.type === "dtp-twitch-emotes-sync") {
    const sync = message.type === "dtp-twitch-emotes-sync" ? syncTwitchEmotes : syncTwitchAdBlock;
    const requestedEnabled =
      typeof message.enabled === "boolean" ? message.enabled : undefined;
    sync(requestedEnabled).then(
      (enabled) => {
        // The ad-break bridge mirrors the blocker's registration, not its script.
        const response = { ok: true, enabled };
        if (message.type === "dtp-twitch-adblock-sync") {
          syncTwitchAdBreakBridge(enabled).catch((err) => {
            console.error("Twitch ad break bridge sync failed:", err);
          });
        }
        sendResponse(response);
      },
      (err) => sendResponse({ ok: false, error: err?.message || String(err) })
    );
    return true;
  }

  if (message?.type === "dtp-twitch-emotes-catalog") {
    getTwitchEmoteCatalog(sender).then(
      (catalog) => sendResponse({ ok: true, ...catalog }),
      (err) => sendResponse({ ok: false, error: err?.message || String(err) })
    );
    return true;
  }

  if (message?.type === "dtp-emoji-autocomplete-sync") {
    (async () => {
      try {
        const enabled =
          typeof message.enabled === "boolean"
            ? message.enabled
            : await getEmojiAutocompleteEnabled();
        await syncEmojiAutocompleteRegistration(enabled);
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || String(err),
        });
      }
    })();

    return true;
  }

  if (message?.type === "dtp-bandcamp-streamer-sync") {
    (async () => {
      try {
        const enabled =
          typeof message.enabled === "boolean"
            ? message.enabled
            : await getBandcampStreamerEnabled();
        await syncBandcampStreamerRegistration(enabled);
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || String(err),
        });
      }
    })();

    return true;
  }

  if (message?.type === "dtp-copy-section-sync") {
    (async () => {
      try {
        const enabled =
          typeof message.enabled === "boolean"
            ? message.enabled
            : await getCopySectionEnabled();
        await syncCopySectionRegistration(enabled);
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || String(err),
        });
      }
    })();

    return true;
  }

  if (message?.type === "dtp-videodl-cookies-sync") {
    (async () => {
      try {
        const result = await syncVideodlCookies({ requestPermission: false });
        sendResponse({ ok: true, ...result });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || String(err),
        });
      }
    })();

    return true;
  }

  if (message?.type === "dtp-videodl-cookies-alarm-sync") {
    (async () => {
      try {
        await syncVideodlCookieAlarm();
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || String(err),
        });
      }
    })();

    return true;
  }

  if (message?.type !== "dtp-form-inject") {
    return;
  }

  const { tabId, options } = message;

  if (!tabId) {
    sendResponse({ ok: false, error: "Missing tab id." });
    return;
  }

  if (!chrome.scripting?.executeScript) {
    sendResponse({
      ok: false,
      error: "chrome.scripting is unavailable in the background worker.",
    });
    return;
  }

  (async () => {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [FORM_INJECT_ENGINE_FILE],
      });

      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: (payload) => {
          const engine = globalThis.DtpFormInjectEngine;
          if (!engine) {
            throw new Error("Form Inject engine failed to load.");
          }
          return engine.fillForms(payload);
        },
        args: [options],
      });

      if (!results?.length) {
        sendResponse({ ok: false, error: "Form Inject returned no result." });
        return;
      }

      if (results[0].error) {
        sendResponse({
          ok: false,
          error: results[0].error.message || "Form Inject failed on this page.",
        });
        return;
      }

      sendResponse({ ok: true, result: results[0].result });
    } catch (err) {
      sendResponse({
        ok: false,
        error: err?.message || String(err),
      });
    }
  })();

  return true;
});

chrome.tabs.onCreated.addListener(function (tab) {
  if (!tab.url) {
    chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
      if (tabId === tab.id && changeInfo.url) {
        console.log("Updated tab URL:", changeInfo.url);
        if (changeInfo.url.startsWith("chrome://startpageshared/")) {
          chrome.tabs.update(tab.id, { url: "tab_override.html" });
        }
      }
    });
  }
});
