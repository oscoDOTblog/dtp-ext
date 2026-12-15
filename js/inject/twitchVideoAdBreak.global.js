(() => {
  "use strict";

  const signals = () => window.DtpTwitchAdBreakSignals || [];
  let catalog = window.DtpTwitchVideoCatalog || [];
  let overlay;
  let picker;
  let index = 0;
  let active = false;
  let forced = null; // seconds while a preview break forced from the popup is up
  let shown = null; // { video, seconds } while an overlay is up, for remounts

  // chrome.storage is unavailable in the MAIN world. Listen for the catalog
  // that the ISOLATED bridge posts on load.
  const catalogListener = (event) => {
    if (event.data?.type !== "dtp-twitch-video-catalog") return;
    if (event.origin !== window.location.origin) return;
    if (Array.isArray(event.data.catalog)) {
      catalog = event.data.catalog.filter(
        (entry) => typeof entry?.id === "string" && Number.isSafeInteger(entry.durationSeconds) &&
                   entry.durationSeconds > 0 && entry.durationSeconds <= 300,
      ).slice(0, 500);
      window.DtpTwitchVideoCatalog = catalog;
    }
  };
  window.addEventListener("message", catalogListener);
  window.DtpTwitchVideoCatalog = catalog;

  // The popup can preview a break without waiting for a real one. The
  // ISOLATED bridge relays the popup's chrome.runtime message into the page
  // as this postMessage. A forced break stays up (even against vaft's
  // hasAds: false signals) until the popup stops the preview.
  const forceListener = (event) => {
    if (event.data?.type !== "dtp-twitch-ad-break-force") return;
    if (event.origin !== window.location.origin) return;
    if (event.data.force === true) {
      const seconds = Math.min(300, Math.max(30, Math.round(Number(event.data.seconds) || 90)));
      forced = seconds;
      if (active || !catalog.length) return;
      const video = pick(catalog, seconds);
      if (!video) return;
      if (mount()) showOverlay(video, seconds);
    } else {
      forced = null;
      if (active) hideOverlay();
    }
  };
  window.addEventListener("message", forceListener);

  function pick(entries, seconds) {
    if (!entries?.length) return null;
    const fits = entries.filter(entry => entry.durationSeconds + 20 >= seconds);
    const list = fits.length ? fits : entries;
    const entry = list[Math.floor(Math.random() * list.length)];
    const margin = 20;
    const duration = entry.durationSeconds || 60;
    const maxStart = Math.max(0, duration - Math.min(seconds || duration, duration - margin));
    const start = Math.floor(Math.random() * (maxStart + 1));
    return { ...entry, start };
  }

  // Overtake only the stream player: the overlay lives inside Twitch's
  // player container, so chat and navigation stay visible. Top frames only —
  // embeds run their own top frame and would otherwise double up.
  function findPlayerContainer() {
    if (window.top !== window) return null;
    for (const selector of [
      ".video-player__container",
      ".persistent-player",
      "[data-a-player]",
      "#player",
    ]) {
      for (const el of document.querySelectorAll(selector)) {
        if (el.isConnected && el.offsetWidth > 200 && el.offsetHeight > 100) return el;
      }
    }
    return null;
  }

  function ensureStyle() {
    if (document.getElementById("dtp-ad-break-style")) return;
    document.head.appendChild(Object.assign(document.createElement("style"), {
      id: "dtp-ad-break-style",
      textContent: [
        ".dtp-ad-break-video{position:absolute;inset:0;z-index:2147483646;background:#000;overflow:hidden}",
        ".dtp-ad-break-video iframe{position:absolute;inset:0;width:100%;height:100%;border:0}",
        ".dtp-ad-break-caption{position:absolute;left:12px;right:12px;bottom:12px;display:flex;flex-direction:column;align-items:center;gap:4px;color:#efeff1;text-align:center;font:12px/1.5 system-ui;background:rgba(0,0,0,.7);padding:8px 12px;border-radius:8px}",
        ".dtp-ad-break-caption a{color:#bf94ff}",
      ].join(""),
    }));
  }

  function mount() {
    const container = findPlayerContainer();
    if (!container) return false;
    if (overlay?.isConnected && overlay.parentElement === container) return true;
    overlay?.remove();
    overlay = document.createElement("div");
    overlay.className = "dtp-ad-break-video";
    overlay.hidden = true;
    picker = document.createElement("iframe");
    picker.id = "dtp-ad-break-player";
    picker.hidden = true;
    picker.setAttribute("data-dtp-ad-break-ready", "true");
    picker.allow = "autoplay; encrypted-media";
    overlay.appendChild(picker);
    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }
    container.appendChild(overlay);
    ensureStyle();
    return true;
  }

  function showOverlay(video, seconds) {
    const caption = document.createElement("div");
    caption.className = "dtp-ad-break-caption";
    caption.replaceChildren(
      "Playing a random video from your saved catalog until the stream resumes.",
      Object.assign(document.createElement("a"), { href: `https://www.youtube.com/watch?v=${video.id}&t=${video.start}s`, target: "_blank", rel: "noopener", textContent: "Open on YouTube" }),
      Object.assign(document.createElement("em"), { textContent: `Starting at ${Math.floor(video.start / 60)}:${String(video.start % 60).padStart(2, "0")} — about ${Math.ceil(seconds / 60)} min of break left.` }),
    );
    // replaceChildren detaches the picker; re-append and reveal it here so
    // the video actually plays.
    overlay.replaceChildren(caption, picker);
    picker.src = `https://www.youtube.com/embed/${video.id}?start=${video.start}&autoplay=1&mute=1&playsinline=1&rel=0&iv_load_policy=3&modestbranding=1&enablejsapi=1`;
    picker.hidden = false;
    overlay.hidden = false;
    active = true;
    shown = { video, seconds };
  }

  function hideOverlay() {
    picker.src = "about:blank";
    picker.hidden = true;
    overlay.replaceChildren();
    overlay.hidden = true;
    active = false;
    shown = null;
  }

  function observeSignals() {
    while (index < signals().length) {
      const { hasAds, allBackupsAdLaden, isStrippingAdSegments } = signals()[index++];
      if (!hasAds) {
        if (!forced && active) hideOverlay();
        continue;
      }
      if (active || forced || !catalog.length) continue;
      if (allBackupsAdLaden || isStrippingAdSegments) {
        const seconds = 90;
        const video = pick(catalog, seconds);
        if (!video) continue;
        if (mount()) showOverlay(video, seconds);
        break;
      }
    }
  }

  setInterval(() => {
    // SPA navigation replaces the player container; remount while a break
    // (real or forced) is still active.
    if (shown && (!overlay || !overlay.isConnected)) {
      if (mount()) showOverlay(shown.video, shown.seconds);
    }
    observeSignals();
  }, 500);
})();
