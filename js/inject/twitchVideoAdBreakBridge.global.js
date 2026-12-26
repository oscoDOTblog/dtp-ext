// ISOLATED-world bridge for the MAIN-world ad-break video overlay.
// chrome.storage lives here, not in the page world, so the catalog is read
// here and posted into the page for js/inject/twitchVideoAdBreak.global.js.
(function () {
  "use strict";

  const TYPE = "dtp-twitch-video-catalog";
  let lastPayload = null;

  function post(catalog) {
    if (lastPayload === catalog) return;
    lastPayload = catalog;
    window.postMessage({ type: TYPE, catalog }, window.location.origin);
  }

  function read() {
    chrome.storage.local.get(
      { twitchVideoCatalogState: null, twitchVideoBreakPlayEnabled: true },
      (items) => {
        const entries = items?.twitchVideoCatalogState?.catalog?.entries;
        post(items.twitchVideoBreakPlayEnabled === false ? [] : Array.isArray(entries) ? entries : []);
      }
    );
  }

  // The MAIN-world overlay loads at document_start and may not be listening
  // yet when this bridge posts. Retransmit a few times after load.
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes.twitchVideoCatalogState || changes.twitchVideoBreakPlayEnabled) read();
  });

  // Relay the popup's "preview an ad break" message into the page world,
  // which cannot hear chrome.runtime messages directly.
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "dtp-twitch-ad-break-force") return;
    window.postMessage(
      { type: "dtp-twitch-ad-break-force", force: message.force === true, seconds: message.seconds },
      window.location.origin,
    );
  });

  read();
  for (const delay of [1000, 3000, 6000]) {
    setTimeout(read, delay);
  }
})();
