import { syncRegisteredContentScript } from "./contentScriptRegistration.js";

export const TWITCH_EMOTES_KEY = "twitchEmotesEnabled";

export async function getTwitchEmotesEnabled() {
  const settings = await chrome.storage.local.get({ [TWITCH_EMOTES_KEY]: false });
  return settings[TWITCH_EMOTES_KEY] === true;
}

export function setTwitchEmotesEnabled(enabled) {
  return chrome.storage.local.set({ [TWITCH_EMOTES_KEY]: enabled });
}

export function syncTwitchEmoteRegistration(enabled) {
  return syncRegisteredContentScript({
    id: "dtp-twitch-emotes",
    enabled,
    definition: {
      matches: ["https://www.twitch.tv/*", "https://twitch.tv/*"],
      js: ["js/inject/twitchEmoteChat.global.js", "js/inject/twitchEmotes.global.js"],
      css: ["css/twitchEmotes.css"],
      world: "ISOLATED",
      runAt: "document_idle",
      allFrames: true,
      persistAcrossSessions: true,
    },
  });
}
