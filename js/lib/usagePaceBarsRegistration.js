import { syncRegisteredContentScript } from "./contentScriptRegistration.js";

export const USAGE_PACE_BARS_KEY = "usagePaceBarsEnabled";
export const USAGE_PACE_WORKDAYS_KEY = "usagePaceWorkdaysPerWeek";
export const DEFAULT_USAGE_PACE_WORKDAYS = 5;

export const USAGE_PACE_WORKDAYS_OPTIONS = [
  { value: "4", label: "4d", ariaLabel: "4 active days per week (Mon to Thu)" },
  { value: "5", label: "5d", ariaLabel: "5 active days per week (Mon to Fri, skip weekends)" },
  { value: "6", label: "6d", ariaLabel: "6 active days per week (Mon to Sat)" },
  { value: "7", label: "7d", ariaLabel: "7 days per week (all calendar days)" },
];

const SCRIPT_ID = "dtp-usage-pace-bars";
const MATCHES = [
  "https://chatgpt.com/*",
  "https://opencode.ai/*",
  "https://*.opencode.ai/*",
  "https://claude.ai/*",
];

export function normalizeUsagePaceWorkdays(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_USAGE_PACE_WORKDAYS;
  return Math.min(7, Math.max(1, Math.round(num)));
}

export async function getUsagePaceBarsEnabled() {
  const settings = await chrome.storage.local.get(USAGE_PACE_BARS_KEY);
  // On by default (same pattern as Emoji Autocomplete / Copy Section / YouTube Playlist).
  return settings[USAGE_PACE_BARS_KEY] !== false;
}

export async function getUsagePaceWorkdaysPerWeek() {
  const settings = await chrome.storage.local.get(USAGE_PACE_WORKDAYS_KEY);
  if (settings[USAGE_PACE_WORKDAYS_KEY] === undefined) {
    return DEFAULT_USAGE_PACE_WORKDAYS;
  }
  return normalizeUsagePaceWorkdays(settings[USAGE_PACE_WORKDAYS_KEY]);
}

export async function setUsagePaceWorkdaysPerWeek(days) {
  const normalized = normalizeUsagePaceWorkdays(days);
  await chrome.storage.local.set({ [USAGE_PACE_WORKDAYS_KEY]: normalized });
  return normalized;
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
