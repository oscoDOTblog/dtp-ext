import { syncRegisteredContentScript } from "./contentScriptRegistration.js";

export const YOUTUBE_WATCH_PLAYLIST_KEY = "youtubeWatchPlaylistEnabled";

export async function getYoutubeWatchPlaylistEnabled() {
  const settings = await chrome.storage.local.get(YOUTUBE_WATCH_PLAYLIST_KEY);
  // On by default (same pattern as emoji autocomplete / Copy Section).
  return settings[YOUTUBE_WATCH_PLAYLIST_KEY] !== false;
}

function syncYoutubeWatchPlaylistRegistration(enabled) {
  return syncRegisteredContentScript({
    id: "dtp-youtube-watch-playlist",
    enabled,
    definition: {
      matches: ["https://www.youtube.com/*"],
      js: ["js/inject/youtubeWatchPlaylist.global.js"],
      css: ["css/youtubeWatchPlaylist.css"],
      runAt: "document_idle",
      world: "MAIN",
      allFrames: false,
      persistAcrossSessions: true,
    },
  });
}

export function syncYoutubeWatchPlaylistFromStorage() {
  return navigator.locks.request(YOUTUBE_WATCH_PLAYLIST_KEY, async () => {
    await syncYoutubeWatchPlaylistRegistration(await getYoutubeWatchPlaylistEnabled());
  });
}

export function setYoutubeWatchPlaylistEnabled(enabled) {
  return navigator.locks.request(YOUTUBE_WATCH_PLAYLIST_KEY, async () => {
    const previous = await getYoutubeWatchPlaylistEnabled();
    // Persist first so the worker can finish registration if the popup closes.
    await chrome.storage.local.set({ [YOUTUBE_WATCH_PLAYLIST_KEY]: enabled });
    try {
      await syncYoutubeWatchPlaylistRegistration(enabled);
    } catch (error) {
      await chrome.storage.local.set({ [YOUTUBE_WATCH_PLAYLIST_KEY]: previous });
      throw error;
    }
  });
}
