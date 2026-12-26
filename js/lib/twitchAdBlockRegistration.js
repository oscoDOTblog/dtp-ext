import { syncRegisteredContentScript } from "./contentScriptRegistration.js";

const SCRIPT_ID = "dtp-twitch-ad-block";
const TWITCH_MATCHES = ["*://*.twitch.tv/*"];
const ENGINE_FILE = "js/inject/twitchAdBlockEngine.global.js";

export function syncTwitchAdBlockRegistration(enabled) {
  return syncRegisteredContentScript({
    id: SCRIPT_ID,
    enabled: Boolean(enabled),
    definition: {
      js: [ENGINE_FILE, "js/inject/twitchVideoAdBreak.global.js"],
      matches: TWITCH_MATCHES,
      runAt: "document_start",
      world: "MAIN",
      allFrames: true,
      persistAcrossSessions: true,
    },
  });
}

const BRIDGE_ID = "dtp-twitch-video-ad-break-bridge";
const BRIDGE_FILE = "js/inject/twitchVideoAdBreakBridge.global.js";

/** ISOLATED-world companion: posts the stored catalog into the MAIN world. */
export function syncTwitchAdBreakBridgeRegistration(enabled) {
  return syncRegisteredContentScript({
    id: BRIDGE_ID,
    enabled: Boolean(enabled),
    definition: {
      js: [BRIDGE_FILE],
      matches: TWITCH_MATCHES,
      runAt: "document_idle",
      world: "ISOLATED",
      allFrames: true,
      persistAcrossSessions: true,
    },
  });
}
