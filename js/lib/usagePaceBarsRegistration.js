import { syncRegisteredContentScript } from "./contentScriptRegistration.js";

export const USAGE_PACE_BARS_KEY = "usagePaceBarsEnabled";

const SCRIPT_ID = "dtp-usage-pace-bars";
const MATCHES = [
  "https://chatgpt.com/*",
  "https://opencode.ai/*",
  "https://*.opencode.ai/*",
];

export async function getUsagePaceBarsEnabled() {
  const settings = await chrome.storage.local.get(USAGE_PACE_BARS_KEY);
  // On by default (same pattern as Emoji Autocomplete / Copy Section / YouTube Playlist).
  return settings[USAGE_PACE_BARS_KEY] !== false;
}

export function syncUsagePaceBarsRegistration(enabled) {
  return syncRegisteredContentScript({
    id: SCRIPT_ID,
    enabled: Boolean(enabled),
    definition: {
      matches: MATCHES,
      js: [
        "js/inject/usagePaceMath.global.js",
        "js/inject/usagePaceBars.global.js",
      ],
      css: ["css/usagePaceBars.css"],
      runAt: "document_idle",
      world: "ISOLATED",
      allFrames: false,
      persistAcrossSessions: true,
    },
  });
}

export function syncUsagePaceBarsFromStorage() {
  return navigator.locks.request(USAGE_PACE_BARS_KEY, async () => {
    await syncUsagePaceBarsRegistration(await getUsagePaceBarsEnabled());
  });
}

export function setUsagePaceBarsEnabled(enabled) {
  const next = Boolean(enabled);
  return navigator.locks.request(USAGE_PACE_BARS_KEY, async () => {
    const previous = await getUsagePaceBarsEnabled();
    await chrome.storage.local.set({ [USAGE_PACE_BARS_KEY]: next });
    try {
      await syncUsagePaceBarsRegistration(next);
    } catch (error) {
      await chrome.storage.local.set({ [USAGE_PACE_BARS_KEY]: previous });
      throw error;
    }
  });
}
