// YouTube's watch-page components live in the main world. Keep their private
// interfaces in the adapter below. The panel never loads or restarts a video
// when the playback order changes.
(() => {
  const NATIVE_PANEL = "ytd-playlist-panel-renderer#playlist";
  const STORAGE_PREFIX = "dtp:youtube-watch-playlist:";
  const byPlaylist = new Map();
  const originalPlaylists = new WeakMap();
  const originalAutoplay = new WeakMap();

  let nativePanel;
  let view;
  let nativeViewRoute;
  let pendingUpdate;

  function route() {
    if (location.pathname !== "/watch") return null;
    const params = new URLSearchParams(location.search);
    const list = params.get("list");
    const video = params.get("v");
    const position = Number(params.get("index"));
    return list && video ? { list, video, position, key: JSON.stringify([list, video, position]) } : null;
  }

  function preference(list) {
    if (!byPlaylist.has(list)) {
      let reversed = false;
      try {
        reversed = sessionStorage.getItem(STORAGE_PREFIX + list) === "reverse";
      } catch {
        // Keep the preference in memory when storage is blocked.
      }
      byPlaylist.set(list, { reversed, collapsed: false });
    }
    return byPlaylist.get(list);
  }

  function setReverse(list, reversed) {
    preference(list).reversed = reversed;
    try {
      if (reversed) sessionStorage.setItem(STORAGE_PREFIX + list, "reverse");
      else sessionStorage.removeItem(STORAGE_PREFIX + list);
    } catch {
      // The in-memory preference still follows watch-page navigation.
    }
  }

  // Watch-page adapter

  function renderer(entry) {
    return entry?.playlistPanelVideoRenderer ||
      entry?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
  }

  function readWatchPlaylist(active) {
    const watch = nativePanel?.closest("ytd-watch-flexy, ytd-watch-grid");
    const results = watch?.data?.contents?.twoColumnWatchNextResults;
    const manager = document.querySelector("yt-playlist-manager");
    const player = watch?.querySelector("ytd-player");
    const updatePlayer = player?.updatePlayerComponents || player?.updatePlayerPlaylist_;
    const livePlaylist = nativePanel?.data;
    const liveAutoplay = manager?.autoplayData ?? results?.autoplay?.autoplay;
    const playlist = originalPlaylists.get(livePlaylist) ?? livePlaylist;
    const autoplay = originalAutoplay.get(liveAutoplay) ?? liveAutoplay;
    if (playlist?.playlistId !== active.list || !Array.isArray(playlist.contents)) return null;

    const rows = playlist.contents.map(renderer).filter(Boolean);
    const current = renderer(playlist.contents[playlist.localCurrentIndex]);
    const index = current?.navigationEndpoint?.watchEndpoint?.index;
    if (current?.videoId !== active.video || !rows.length) return null;
    const duplicate = rows.some((row) => row !== current && row.videoId === active.video);
    if (duplicate && active.position && Number.isInteger(index) && index + 1 !== active.position &&
        livePlaylist.currentIndex + 1 !== active.position) return null;

    const complete = Number.isInteger(playlist.totalVideos) &&
      playlist.totalVideos === rows.length && rows.length === playlist.contents.length &&
      playlist.currentIndex === playlist.localCurrentIndex;
    if (typeof manager?.setPlaylistData !== "function" || typeof updatePlayer !== "function" ||
        !results?.playlist || !results?.autoplay || !Array.isArray(autoplay?.sets)) return null;

    const canReverse = !playlist.isInfinite && rows.length > 1 &&
      Number.isInteger(playlist.currentIndex) &&
      Number.isInteger(index) && index === playlist.currentIndex &&
      autoplay.sets.some((set) => set.mode === "NORMAL") &&
      autoplay.sets.some((set) => set.mode === "LOOP");

    return { playlist, autoplay, rows, current, complete, canReverse, livePlaylist, liveAutoplay,
      results, manager, player, updatePlayer };
  }

  function writePlayback(watch, playlist, autoplay) {
    watch.results.playlist.playlist = playlist;
    watch.results.autoplay.autoplay = autoplay;
    watch.manager.setAutoplayRenderer?.(autoplay);
    watch.manager.autoplayData = autoplay;
    watch.manager.setPlaylistData(playlist);
    watch.updatePlayer.call(watch.player, playlist);
    nativePanel.data = playlist;
    nativePanel.updateData?.(playlist);
  }

  function reverseTargets(set, watch, contents, index) {
    const { playlist, complete } = watch;
    const loop = set.mode === "LOOP";

    function targetAt(step, nativeTarget) {
      for (let i = index + step; i >= 0 && i < contents.length; i += step) {
        const endpoint = renderer(contents[i])?.navigationEndpoint;
        if (endpoint?.watchEndpoint?.playlistId === playlist.playlistId &&
            endpoint.watchEndpoint.videoId) return endpoint;
      }
      if (loop && complete) {
        const ordered = step === 1 ? contents : contents.slice().reverse();
        for (const entry of ordered) {
          const endpoint = renderer(entry)?.navigationEndpoint;
          if (endpoint?.watchEndpoint?.playlistId === playlist.playlistId &&
              endpoint.watchEndpoint.videoId) return endpoint;
        }
      }
      // A window edge is not necessarily a playlist edge. Only trust a native
      // fallback when it actually points in the required direction or wraps.
      const target = nativeTarget?.watchEndpoint;
      if (target?.playlistId !== playlist.playlistId || !target.videoId || !Number.isInteger(target.index)) return;
      const current = playlist.currentIndex;
      if ((current - target.index) * step > 0) return nativeTarget;
      if (loop && (step === 1 ? current === 0 && target.index === playlist.totalVideos - 1
        : current === playlist.totalVideos - 1 && target.index === 0)) return nativeTarget;
    }

    const next = targetAt(1, set.previousButtonVideo);
    const previous = targetAt(-1, set.nextButtonVideo);
    const updated = { ...set };
    delete updated.autoplayVideo;
    delete updated.nextButtonVideo;
    delete updated.previousButtonVideo;
    if (next) {
      updated.autoplayVideo = next;
      updated.nextButtonVideo = next;
    }
    if (previous) updated.previousButtonVideo = previous;
    return updated;
  }

  function applyPlayback(watch, reversed) {
    const alreadyReversed = originalPlaylists.has(watch.livePlaylist);
    if (!reversed) {
      if (alreadyReversed) writePlayback(watch, watch.playlist, watch.autoplay);
      return;
    }
    if (alreadyReversed && originalAutoplay.has(watch.liveAutoplay) &&
        watch.results.playlist.playlist === watch.livePlaylist &&
        watch.manager.getPlaylistData?.() === watch.livePlaylist) return;

    const contents = watch.playlist.contents.filter(renderer).reverse();
    const index = contents.findIndex((entry) => renderer(entry) === watch.current);
    const playlist = { ...watch.playlist, contents, currentIndex: index, localCurrentIndex: index };
    const autoplay = {
      ...watch.autoplay,
      sets: watch.autoplay.sets.map((set) => set.mode === "NORMAL" || set.mode === "LOOP"
        ? reverseTargets(set, watch, contents, index)
        : set),
    };

    originalPlaylists.set(playlist, watch.playlist);
    originalAutoplay.set(autoplay, watch.autoplay);
    try {
      writePlayback(watch, playlist, autoplay);
    } catch (error) {
      writePlayback(watch, watch.playlist, watch.autoplay);
      throw error;
    }
  }

  function nativeControls(watch) {
    const loop = nativePanel.querySelector("ytd-playlist-loop-button-renderer button");
    const shuffle = nativeShuffleControl();
    return {
      loop,
      shuffle,
      loopState: watch.manager?.playlistLoopStateEntity_?.state,
      shuffled: shuffle?.getAttribute("aria-pressed") === "true" ||
        watch.manager?.isShuffleNextPlaylist === true,
    };
  }

  function nativeShuffleControl() {
    return nativePanel?.querySelector("#playlist-action-menu ytd-toggle-button-renderer button");
  }

  function nativeRow(target) {
    const rows = nativePanel?.querySelectorAll("ytd-playlist-panel-video-renderer") ?? [];
    return Array.from(rows).find((row) => {
      const endpoint = row.data?.navigationEndpoint?.watchEndpoint;
      return endpoint && endpoint.videoId === target?.videoId && endpoint.index === target?.index;
    });
  }

  function playlistWatchUrl(target) {
    const params = new URLSearchParams({ v: target.videoId, list: target.playlistId });
    if (Number.isInteger(target.index)) params.set("index", target.index + 1);
    return "/watch?" + params;
  }

  function navigateTo(target) {
    if (!target?.videoId) return;
    const link = nativeRow(target)?.querySelector("a#wc-endpoint");
    if (link) link.click();
    else location.assign(playlistWatchUrl(target));
  }

  function handlePlayerButton(event) {
    const control = event.target.closest?.(".ytp-next-button, .ytp-prev-button");
    const active = route();
    if (!control || !active || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !preference(active.list).reversed) return;

    // The player's links can lag behind the manager, especially after Loop
    // changes at the end of the queue. Read the committed playback targets.
    const watch = readWatchPlaylist(active);
    if (!watch || !originalPlaylists.has(watch.livePlaylist) ||
        !originalAutoplay.has(watch.liveAutoplay)) return;
    const loop = watch.manager.playlistLoopStateEntity_?.state;
    const mode = loop && loop !== "PLAYLIST_LOOP_STATE_NONE" ? "LOOP" : "NORMAL";
    const set = watch.liveAutoplay.sets.find((entry) => entry.mode === mode);
    const key = control.matches(".ytp-next-button") ? "nextButtonVideo" : "previousButtonVideo";
    event.preventDefault();
    event.stopImmediatePropagation();
    navigateTo(set?.[key]?.watchEndpoint);
  }

  // dtp-ext panel

  const loopIcon = "m17 2 4 4-4 4 M3 11v-1a4 4 0 0 1 4-4h14 M7 22l-4-4 4-4 M21 13v1a4 4 0 0 1-4 4H3";
  const icons = {
    loop: loopIcon,
    loopOne: loopIcon + " M11 10h1v4",
    shuffle: "M2 18h1.5a4 4 0 0 0 3.3-1.7l6.1-8.6A4 4 0 0 1 16.2 6H22 M18 2l4 4-4 4 M2 6h1.9a4 4 0 0 1 3.6 2.2 M22 18h-5.9a4 4 0 0 1-3.3-1.8l-.5-.8 M18 14l4 4-4 4",
    reverse: "M8 20V4 M4 8l4-4 4 4 M16 4v16 M12 16l4 4 4-4",
    collapse: "m6 15 6-6 6 6",
    expand: "m6 9 6 6 6-6",
    youtube: "M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z M10 9l5 3-5 3z",
    playlist: "M4 5h16 M4 10h16 M4 15h8 M4 20h8 M16 14l5 3-5 3z",
    more: "M5 12h.01 M12 12h.01 M19 12h.01",
  };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function describeButton(node, label) {
    node.setAttribute("aria-label", label);
    node.title = label;
  }

  function button(icon, label, onClick, className = "") {
    const node = element("button", "dtp-yt-button");
    if (className) node.classList.add(className);
    node.type = "button";
    describeButton(node, label);
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(namespace, "path");
    path.setAttribute("d", icons[icon]);
    svg.append(path);
    node.append(svg);
    node.addEventListener("click", onClick);
    return node;
  }

  function updateButton(node, icon, label) {
    if (node.title === label) return;
    describeButton(node, label);
    node.querySelector("path").setAttribute("d", icons[icon]);
  }

  function text(value) {
    return typeof value === "string" ? value :
      value?.simpleText || value?.runs?.map((run) => run.text).join("") || "";
  }

  function setPressed(control, pressed) {
    control.setAttribute("aria-pressed", String(pressed));
  }

  function activate(control) {
    if (control && !control.disabled && control.getAttribute("aria-disabled") !== "true") {
      control.click();
      schedule();
    }
  }

  function showNative(item) {
    const active = route();
    if (!active) return;
    nativeViewRoute = active.key;
    reconcile();
    if (item) {
      const row = nativeRow(item.navigationEndpoint?.watchEndpoint);
      row?.scrollIntoView({ block: "nearest" });
      const menu = row?.querySelector("ytd-menu-renderer yt-icon-button button");
      menu?.focus();
      menu?.click();
    } else {
      view?.restore.focus();
    }
  }

  function createView(active) {
    const root = element("section", "dtp-yt-playlist");
    root.setAttribute("aria-label", "Playlist");
    const header = element("div", "dtp-yt-header");
    const title = element("h2", "dtp-yt-title");
    const position = element("span", "dtp-yt-position");
    const controls = element("div", "dtp-yt-controls");
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "Playlist controls");
    const handle = {
      root, title, position, key: active.list,
      rows: element("ol", "dtp-yt-rows"),
      mode: element("div", "dtp-yt-mode"),
    };
    const collapse = button("collapse", "Collapse playlist", () => {
      const prefs = preference(active.list);
      prefs.collapsed = !prefs.collapsed;
      reconcile();
    });
    const loop = button("loop", "Loop playlist", () => activate(handle.controls.loop));
    const shuffle = button("shuffle", "Shuffle playlist", () => {
      setReverse(active.list, false);
      reconcile();
      activate(nativeShuffleControl());
    });
    const reverse = button("reverse", "Reverse order", () => {
      const prefs = preference(active.list);
      setReverse(active.list, !prefs.reversed);
      reconcile();
    });
    const native = button("youtube", "Show YouTube playlist controls", () => showNative(), "dtp-yt-native");
    const restore = button("playlist", "Back to dtp-ext playlist", () => {
      nativeViewRoute = null;
      reconcile();
      title.focus();
    });
    title.tabIndex = -1;
    const body = element("div", "dtp-yt-body");
    body.id = "dtp-yt-playlist-body";
    collapse.setAttribute("aria-controls", body.id);
    header.append(title, position, collapse);
    controls.append(loop, shuffle, reverse, native);
    body.append(controls, handle.mode, handle.rows);
    root.append(header, body);
    return Object.assign(handle, { body, collapse, loop, shuffle, reverse, restore });
  }

  function renderRow(item, position, current, list) {
    const row = element("li", "dtp-yt-row");
    const endpoint = item.navigationEndpoint?.watchEndpoint;
    const title = text(item.title) || "Unavailable video";
    const number = element("span", "dtp-yt-row-number", String(position));
    number.setAttribute("aria-hidden", "true");
    const cover = element("span", "dtp-yt-cover");
    const thumbnail = item.thumbnail?.thumbnails?.at(-1)?.url;
    if (thumbnail) {
      const img = element("img", "dtp-yt-thumbnail");
      img.src = thumbnail;
      img.alt = "";
      img.loading = "lazy";
      cover.append(img);
    }
    const length = text(item.lengthText);
    if (length) cover.append(element("span", "dtp-yt-length", length));
    const description = element("span", "dtp-yt-video");
    description.append(element("span", "dtp-yt-video-title", title));
    const channel = text(item.shortBylineText ?? item.longBylineText);
    if (channel) description.append(element("span", "dtp-yt-channel", channel));

    const playable = endpoint?.videoId && endpoint.playlistId === list;
    const link = element(playable ? "a" : "span", "dtp-yt-track");
    if (playable) {
      link.href = playlistWatchUrl(endpoint);
      link.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigateTo(endpoint);
      });
    }
    if (item === current) link.setAttribute("aria-current", "true");
    link.append(number, cover, description);
    row.append(link);
    if (item.menu) {
      const actions = button("more", "Actions for " + title, () => showNative(item), "dtp-yt-actions");
      row.append(actions);
    }
    return row;
  }

  function render(watch, active, reversed, controls) {
    if (view?.key !== active.list) {
      removeView();
      view = createView(active);
    }
    const prefs = preference(active.list);
    const total = watch.playlist.totalVideos || watch.rows.length;
    view.title.textContent = text(watch.playlist.title) || "Playlist";
    const currentPosition = Number.isInteger(watch.playlist.currentIndex)
      ? watch.playlist.currentIndex + 1
      : watch.rows.indexOf(watch.current) + 1;
    view.position.textContent = (reversed ? total - currentPosition + 1 : currentPosition) + " / " + total;
    view.body.hidden = prefs.collapsed;
    updateButton(view.collapse, prefs.collapsed ? "expand" : "collapse",
      prefs.collapsed ? "Expand playlist" : "Collapse playlist");
    view.collapse.setAttribute("aria-expanded", String(!prefs.collapsed));
    view.controls = controls;
    view.loop.hidden = !controls.loop;
    view.shuffle.hidden = !controls.shuffle;
    const loopOne = controls.loopState === "PLAYLIST_LOOP_STATE_ONE";
    updateButton(view.loop, loopOne ? "loopOne" : "loop", loopOne ? "Loop one video" : "Loop playlist");
    setPressed(view.loop, Boolean(controls.loopState && controls.loopState !== "PLAYLIST_LOOP_STATE_NONE"));
    setPressed(view.shuffle, controls.shuffled);
    setPressed(view.reverse, reversed);
    view.reverse.disabled = !watch.canReverse || controls.shuffled;
    view.mode.textContent = controls.shuffled ? "Turn off Shuffle to reverse the playlist." :
      !watch.canReverse && watch.rows.length > 1 ? "Reverse order is unavailable for this playlist." :
      !watch.complete ? watch.rows.length + " of " + total + " videos loaded" : "";
    view.mode.hidden = !view.mode.textContent;

    if (view.playlist !== watch.playlist || view.reversed !== reversed) {
      const rows = reversed ? watch.rows.slice().reverse() : watch.rows;
      const position = reversed ? total - currentPosition + 1 : currentPosition;
      const start = position - rows.indexOf(watch.current);
      const fragment = document.createDocumentFragment();
      rows.forEach((row, index) => fragment.append(renderRow(row, start + index, watch.current, active.list)));
      view.rows.replaceChildren(fragment);
      view.playlist = watch.playlist;
      view.reversed = reversed;
      const currentRow = view.rows.querySelector("[aria-current]");
      requestAnimationFrame(() => {
        if (currentRow?.isConnected) {
          view.rows.scrollTop += currentRow.getBoundingClientRect().top - view.rows.getBoundingClientRect().top;
        }
      });
    }
    if (nativeViewRoute === active.key) {
      nativePanel.removeAttribute("data-dtp-playlist-replaced");
      view.root.remove();
      if (view.restore.previousElementSibling !== nativePanel) nativePanel.after(view.restore);
    } else {
      view.restore.remove();
      if (view.root.previousElementSibling !== nativePanel) nativePanel.after(view.root);
      nativePanel.setAttribute("data-dtp-playlist-replaced", "");
    }
  }

  function removeView() {
    view?.root.remove();
    view?.restore.remove();
    nativePanel?.removeAttribute("data-dtp-playlist-replaced");
    view = null;
  }

  function reconcile() {
    clearTimeout(pendingUpdate);
    pendingUpdate = undefined;
    const active = route();
    const panel = active && [...document.querySelectorAll(NATIVE_PANEL)]
      .find((candidate) => !candidate.closest("ytd-watch-flexy[hidden], ytd-watch-grid[hidden]"));
    if (nativePanel !== panel) {
      removeView();
      nativeObserver.disconnect();
      nativePanel = panel;
      if (panel) nativeObserver.observe(panel, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ["aria-pressed", "aria-label", "is-collapsed"],
      });
    }
    if (!panel) return;

    try {
      const watch = readWatchPlaylist(active);
      if (!watch) {
        removeView();
        return;
      }

      const controls = nativeControls(watch);
      if (controls.shuffled && preference(active.list).reversed) setReverse(active.list, false);
      const reversed = Boolean(watch.canReverse && preference(active.list).reversed);
      applyPlayback(watch, reversed);
      render(watch, active, reversed, controls);
    } catch (error) {
      setReverse(active.list, false);
      removeView();
      console.warn("dtp-ext could not update the YouTube playlist.", error);
    }
  }

  function schedule() {
    // Playlist autoplay can advance while the watch tab is in the background.
    if (pendingUpdate === undefined) pendingUpdate = setTimeout(reconcile, 0);
  }

  const nativeObserver = new MutationObserver(schedule);
  const pageObserver = new MutationObserver(() => {
    if (!nativePanel?.isConnected && route()) schedule();
  });
  pageObserver.observe(document.body, { childList: true, subtree: true });
  for (const event of ["yt-navigate-finish", "yt-page-data-updated", "yt-playlist-data-updated", "yt-player-updated"]) {
    document.addEventListener(event, schedule, true);
  }
  window.addEventListener("popstate", schedule);
  document.addEventListener("click", handlePlayerButton, true);
  schedule();
})();
