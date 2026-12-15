(() => {
  "use strict";

  const signals = () => window.DtpTwitchAdBreakSignals || [];
  let catalog = window.DtpTwitchVideoCatalog || [];
  let overlay;
  let picker;
  let index = 0;
  let active = false;
  let forced = null; // seconds while a preview break forced from the popup is up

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
      mount();
      if (overlay) showOverlay(video, seconds);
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

  function showOverlay(video, seconds) {
    // Re-append the picker: replaceChildren detaches it, and mount() leaves
    // it hidden until a break actually starts.
    overlay.replaceChildren(
      "Playing a random video from your saved catalog until the stream resumes.",
      Object.assign(document.createElement("br")),
      Object.assign(document.createElement("a"), { href: `https://www.youtube.com/watch?v=${video.id}&t=${video.start}s`, target: "_blank", rel: "noopener", textContent: "Open on YouTube" }),
      Object.assign(document.createElement("br")),
      Object.assign(document.createElement("em"), { textContent: `Starting at ${Math.floor(video.start / 60)}:${String(video.start % 60).padStart(2, "0")} — about ${Math.ceil(seconds / 60)} min of break left.` }),
      picker,
    );
    picker.src = `https://www.youtube.com/embed/${video.id}?start=${video.start}&autoplay=1&mute=1&playsinline=1&rel=0&iv_load_policy=3&modestbranding=1&enablejsapi=1`;
    picker.hidden = false;
    overlay.hidden = false;
    active = true;
  }

  function hideOverlay() {
    picker.src = "about:blank";
    picker.hidden = true;
    overlay.replaceChildren();
    overlay.hidden = true;
    active = false;
  }

  function mount() {
    if (overlay?.isConnected) return;
    const target = document.body;
    if (!target) return;
    overlay = document.createElement("div");
    overlay.className = "dtp-ad-break-video";
    overlay.hidden = true;
    picker = document.createElement("iframe");
    picker.id = "dtp-ad-break-player";
    picker.hidden = true;
    picker.setAttribute("data-dtp-ad-break-ready", "true");
    picker.allow = "autoplay; encrypted-media";
    overlay.appendChild(picker);
    target.appendChild(overlay);
    if (!document.getElementById("dtp-ad-break-style")) {
      document.head.appendChild(Object.assign(document.createElement("style"), {
        id: "dtp-ad-break-style",
        textContent: ".dtp-ad-break-video{position:fixed;inset:0;z-index:2147483646;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#efeff1;text-align:center;gap:8px;font:14px/1.4 system-ui}.dtp-ad-break-video iframe{width:min(640px,90vw);height:min(360px,60vh);border:0}",
      }));
    }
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
        mount();
        if (!overlay) continue;
        showOverlay(video, seconds);
        break;
      }
    }
  }

  setInterval(observeSignals, 500);
})();
