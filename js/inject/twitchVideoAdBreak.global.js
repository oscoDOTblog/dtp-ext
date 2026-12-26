(() => {
  "use strict";

  const signals = () => window.DtpTwitchAdBreakSignals || [];
  let catalog = window.DtpTwitchVideoCatalog || [];
  let overlay;
  let picker;
  let closeBtn;
  let hideBtn;
  let showBtn;
  let index = 0;
  let active = false;
  let forced = null; // seconds while a preview break forced from the popup is up
  let shown = null; // { video, seconds, endsAt } while an overlay is up, for remounts
  let dismissed = false; // the user quit this break; don't re-show until it ends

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
      dismissed = false;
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

  // Belt and braces for autoplay: mute=1&autoplay=1 in the embed URL usually
  // suffices, but the IFrame API mute+playVideo commands make muted autoplay
  // reliable even when the URL params are ignored. The player isn't ready
  // until YouTube posts onReady, so kick on that event plus timed fallbacks.
  // Kicks are invalidated by hideOverlay so they never restart a video that
  // was already dismissed.
  let kickToken = 0;
  let lastPlayerState = null; // last playerState reported by the embed's API
  let playPoller = null;

  function stopPlayPolling() {
    if (playPoller) {
      clearInterval(playPoller);
      playPoller = null;
    }
  }

  // Keep nudging the embed until it actually plays: browsers refuse
  // autoplay for unfocused/hidden documents and the player API only wakes
  // up some time after load, so a single kick isn't enough. Polls the
  // player state and re-sends mute+playVideo until it is playing.
  function startPlayPolling(token) {
    stopPlayPolling();
    let attempts = 0;
    playPoller = setInterval(() => {
      if (token !== kickToken || ++attempts > 45) return stopPlayPolling();
      const win = picker?.contentWindow;
      if (!win || !picker.src.includes("youtube.com/embed/")) return stopPlayPolling();
      if (lastPlayerState === 1 || lastPlayerState === 3) return stopPlayPolling();
      win.postMessage(JSON.stringify({ event: "listening", id: "dtp", channel: "widget" }), "*");
      win.postMessage(JSON.stringify({ event: "command", func: "getPlayerState", args: [] }), "*");
      kickPlayback(token); // mute+playVideo only while playback hasn't started
    }, 1500);
  }

  function kickPlayback(token) {
    if (token !== kickToken) return;
    // Never touch a playing player: re-sending mute would silence a video
    // the user unmuted. The mute command is only needed to unlock autoplay
    // before playback starts.
    if (lastPlayerState === 1 || lastPlayerState === 3) return;
    const win = picker?.contentWindow;
    if (!win || !picker.src.includes("youtube.com/embed/")) return;
    win.postMessage(JSON.stringify({ event: "command", func: "mute", args: [] }), "*");
    win.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*");
  }

  const apiListener = (event) => {
    if (event.origin !== "https://www.youtube.com") return;
    if (event.source !== picker?.contentWindow) return;
    let data; try { data = JSON.parse(event.data); } catch { return; }
    if (data?.event === "onReady") kickPlayback(kickToken);
    const state = data?.info?.playerState;
    if (typeof state === "number") lastPlayerState = state;
  };
  window.addEventListener("message", apiListener);

  // Browsers refuse autoplay in hidden documents — and the denial is sticky
  // for the iframe's lifetime. Clicking the popup hides this tab, so the
  // embed must NOT load until the tab is visible again; load it on
  // visibilitychange and kick playback once the YouTube API reports ready.
  let pendingVideoUrl = null;

  const visibilityKick = () => {
    if (document.hidden || !active) return;
    if (pendingVideoUrl) {
      picker.src = pendingVideoUrl;
      pendingVideoUrl = null;
      startPlayPolling(++kickToken);
    } else {
      kickPlayback(kickToken);
      startPlayPolling(kickToken);
    }
  };
  document.addEventListener("visibilitychange", visibilityKick);
  window.addEventListener("focus", visibilityKick);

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
        ".dtp-ad-break-panel{position:absolute;top:64px;left:12px;z-index:1;display:flex;flex-direction:column;align-items:flex-start;gap:5px;max-width:min(420px,calc(100% - 24px));color:#efeff1;text-align:left;font:12px/1.5 system-ui;background:rgba(0,0,0,.7);padding:10px 12px;border-radius:8px}",
        ".dtp-ad-break-panel[hidden]{display:none}",
        ".dtp-ad-break-panel a{color:#bf94ff}",
        ".dtp-ad-break-close,.dtp-ad-break-hide{background:rgba(255,255,255,.08);color:#efeff1;border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:4px 12px;font:12px/1.4 system-ui;cursor:pointer}",
        ".dtp-ad-break-close:hover,.dtp-ad-break-hide:hover{background:rgba(255,255,255,.15)}",
        ".dtp-ad-break-actions{display:flex;gap:6px}",
        // Collapsed state: while the info panel is hidden, this chip is the
        // only control left on the overlay.
        ".dtp-ad-break-show{position:absolute;top:64px;left:12px;z-index:1;background:rgba(0,0,0,.7);color:#efeff1;border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:4px 12px;font:12px/1.4 system-ui;cursor:pointer}",
        ".dtp-ad-break-show:hover{background:rgba(255,255,255,.15)}",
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
    closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "dtp-ad-break-close";
    closeBtn.textContent = "✕ Stop";
    closeBtn.setAttribute("aria-label", "Stop the ad-break video");
    closeBtn.addEventListener("click", userQuit);
    hideBtn = document.createElement("button");
    hideBtn.type = "button";
    hideBtn.className = "dtp-ad-break-hide";
    hideBtn.textContent = "Hide";
    hideBtn.setAttribute("aria-label", "Hide the ad-break info panel");
    hideBtn.addEventListener("click", hidePanel);
    showBtn = document.createElement("button");
    showBtn.type = "button";
    showBtn.className = "dtp-ad-break-show";
    showBtn.textContent = "Show";
    showBtn.setAttribute("aria-label", "Show the ad-break info panel");
    showBtn.hidden = true;
    showBtn.addEventListener("click", showPanel);
    overlay.appendChild(picker);
    overlay.appendChild(showBtn);
    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }
    container.appendChild(overlay);
    ensureStyle();
    return true;
  }

  function userQuit() {
    // The user dismissed this break: keep it hidden even while vaft keeps
    // reporting ads, until the stream actually resumes (or a new preview).
    dismissed = true;
    forced = null;
    if (active) hideOverlay();
  }

  function updateCountdown() {
    if (!shown || !overlay?.isConnected) return;
    const left = Math.max(0, Math.ceil((shown.endsAt - Date.now()) / 1000));
    const el = overlay.querySelector(".dtp-ad-break-count");
    if (left === 0) {
      if (forced != null) {
        forced = null;
        hideOverlay();
      } else if (el?.parentElement) {
        el.parentElement.textContent = "Waiting for the stream to resume…";
      }
      return;
    }
    if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  }

  // Collapse the info panel (explanation, link, countdown, buttons) while
  // the video keeps covering the break: only the Show chip remains. The
  // countdown keeps ticking while hidden because the panel stays in the DOM.
  function hidePanel() {
    if (!active) return;
    const panel = overlay?.querySelector(".dtp-ad-break-panel");
    if (panel) panel.hidden = true;
    if (showBtn) showBtn.hidden = false;
  }

  function showPanel() {
    const panel = overlay?.querySelector(".dtp-ad-break-panel");
    if (panel) panel.hidden = false;
    if (showBtn) showBtn.hidden = true;
  }

  function showOverlay(video, seconds) {
    const timer = document.createElement("div");
    timer.className = "dtp-ad-break-timer";
    timer.replaceChildren(
      `Starting at ${Math.floor(video.start / 60)}:${String(video.start % 60).padStart(2, "0")} — `,
      Object.assign(document.createElement("span"), { className: "dtp-ad-break-count" }),
      " left",
    );
    // Info panel sits in the overlay's top-left corner: break message, link,
    // live countdown, and Hide + ✕ Stop beneath it.
    const actions = document.createElement("div");
    actions.className = "dtp-ad-break-actions";
    actions.append(hideBtn, closeBtn);
    const panel = document.createElement("div");
    panel.className = "dtp-ad-break-panel";
    panel.replaceChildren(
      "Playing a random video from your saved catalog until the stream resumes.",
      Object.assign(document.createElement("a"), { href: `https://www.youtube.com/watch?v=${video.id}&t=${video.start}s`, target: "_blank", rel: "noopener", textContent: "Open on YouTube" }),
      timer,
      actions,
    );
    // replaceChildren detaches the picker; re-append and reveal it here so
    // the video actually plays. A fresh break always starts with the panel
    // visible, even if the previous one was collapsed.
    overlay.replaceChildren(panel, picker, showBtn);
    panel.hidden = false;
    showBtn.hidden = true;
    const url = `https://www.youtube.com/embed/${video.id}?start=${video.start}&autoplay=1&mute=1&playsinline=1&rel=0&iv_load_policy=3&modestbranding=1&enablejsapi=1`;
    picker.hidden = false;
    if (document.hidden) {
      // Tab is in the background (e.g. the popup is open): defer the load,
      // visibilityKick starts it when the tab is visible again.
      pendingVideoUrl = url;
    } else {
      picker.src = url;
      startPlayPolling(++kickToken);
    }
    overlay.hidden = false;
    active = true;
    shown = { video, seconds, endsAt: Date.now() + seconds * 1000 };
    updateCountdown();
  }

  function hideOverlay() {
    kickToken++; // invalidate pending autoplay kicks
    stopPlayPolling();
    pendingVideoUrl = null;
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
        dismissed = false;
        if (!forced && active) hideOverlay();
        continue;
      }
      if (active || forced || dismissed || !catalog.length) continue;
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
    // Event-independent safety net: flush a deferred embed load as soon as
    // the document is visible (visibilitychange can be missed across
    // focus quirks).
    if (active && pendingVideoUrl && !document.hidden) {
      picker.src = pendingVideoUrl;
      pendingVideoUrl = null;
      startPlayPolling(++kickToken);
    }
    updateCountdown();
    observeSignals();
  }, 500);
})();
