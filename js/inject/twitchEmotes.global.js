(() => {
  "use strict";

  const chatInputSelector = '[data-a-target="chat-input"][contenteditable="true"]';
  const sendButtonSelector = '[data-a-target="chat-send-button"]';
  const chatFeedSelector = ".chat-scrollable-area__message-container";
  let pathname = location.pathname;
  let pickerView;
  let chatView;
  let currentCatalog;
  let catalogRequest;
  let nativeObserver = null;

  // Names Twitch rendered as its own emote images in this chat (the alt text
  // of its emote images). Twitch replaces native tokens with images before
  // text reaches our renderer, so a catalog emote sharing such a name can
  // never actually appear — the picker hides those instead of promising
  // something it can't deliver. Grows monotonically per document.
  const nativeNames = new Set();

  function collectNativeNames(root) {
    let added = false;
    for (const img of root.querySelectorAll("img[src*='jtvnw.net/emoticons']")) {
      const alt = img.getAttribute("alt");
      if (alt && !nativeNames.has(alt)) {
        nativeNames.add(alt);
        added = true;
      }
    }
    return added;
  }

  function requestCatalog() {
    if (!catalogRequest) {
      const request = chrome.runtime.sendMessage({ type: "dtp-twitch-emotes-catalog" }).then((response) => {
        if (!response?.ok) throw new Error(response?.error);
        if (catalogRequest === request && pathname === location.pathname) {
          currentCatalog = response;
          chatView?.setEmotes(response.emotes);
        }
        return response;
      }).finally(() => {
        if (catalogRequest === request) catalogRequest = null;
      });
      catalogRequest = request;
    }
    return catalogRequest;
  }

  function mountPicker(editor, sendButton) {
    const controller = new AbortController();
    const { signal } = controller;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dtp-7tv-launcher";
    button.textContent = "7TV";
    button.setAttribute("aria-label", "Chat emotes");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-haspopup", "dialog");

    const picker = document.createElement("section");
    picker.id = "dtp-7tv-picker";
    picker.className = "dtp-7tv-picker";
    picker.popover = "auto";
    picker.setAttribute("role", "dialog");
    picker.setAttribute("aria-labelledby", "dtp-7tv-heading");
    button.popoverTargetElement = picker;
    button.setAttribute("aria-controls", picker.id);

    const header = document.createElement("header");
    header.className = "dtp-7tv-header";
    const heading = document.createElement("h2");
    heading.id = "dtp-7tv-heading";
    heading.textContent = "Chat emotes";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    function dismiss() {
      picker.hidePopover();
      button.focus({ preventScroll: true });
    }
    close.addEventListener("click", dismiss);
    header.append(heading, close);

    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search by emote name";
    search.setAttribute("aria-label", "Search chat emotes");
    search.autofocus = true;
    const status = document.createElement("p");
    status.className = "dtp-7tv-status";
    status.setAttribute("role", "status");
    const results = document.createElement("div");
    results.className = "dtp-7tv-results";
    picker.append(header, search, status, results);

    let emotes;
    let partial = false;
    let savedRange;
    let loadId = 0;

    function rememberSelection() {
      if (document.activeElement !== editor) return;
      const selection = document.getSelection();
      if (!selection.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) savedRange = range.cloneRange();
    }

    function insertEmote(name) {
      if (!editor.isConnected || !editor.isContentEditable) return;
      const range = savedRange && editor.contains(savedRange.commonAncestorContainer)
        ? savedRange.cloneRange()
        : document.createRange();
      if (!editor.contains(range.commonAncestorContainer)) {
        range.selectNodeContents(editor);
        range.collapse(false);
      }
      if (range.endContainer.nodeType === Node.TEXT_NODE &&
          range.endContainer.data[range.endOffset] === " ") {
        range.setEnd(range.endContainer, range.endOffset + 1);
      }

      const before = range.cloneRange();
      before.selectNodeContents(editor);
      before.setEnd(range.startContainer, range.startOffset);
      const after = range.cloneRange();
      after.selectNodeContents(editor);
      after.setStart(range.endContainer, range.endOffset);
      const preceding = before.toString().replaceAll("\uFEFF", "");
      const following = after.toString().replaceAll("\uFEFF", "");
      const prefix = preceding && !/\s$/.test(preceding) ? " " : "";
      const suffix = /^\s/.test(following) ? "" : " ";

      editor.focus({ preventScroll: true });
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      // Native editing updates Slate's model and undo history. Direct DOM text
      // writes don't reliably update the draft Twitch uses when sending a message.
      if (document.execCommand("insertText", false, `${prefix}${name}${suffix}`)) {
        picker.hidePopover();
      } else {
        search.focus({ preventScroll: true });
        status.textContent = "Couldn’t insert the emote in this chat.";
      }
    }

    function renderResults() {
      // Live native-name updates only matter while the picker is open.
      if (!emotes || !picker.matches(":popover-open")) return;
      const query = search.value.trim().toLowerCase();
      const matches = emotes.filter(({ name }) => name.toLowerCase().includes(query));
      const shown = matches.filter((emote) => !nativeNames.has(emote.name));
      results.replaceChildren();
      results.scrollTop = 0;
      const scopeLabel = { Channel: "This channel", Global: "Global" };
      // Channel groups first, 7TV > BetterTTV > FFZ within a scope — the
      // same precedence the renderer resolves names with.
      for (const [scope, source] of [
        ["Channel", "7TV"], ["Channel", "BetterTTV"], ["Channel", "FFZ"],
        ["Global", "7TV"], ["Global", "BetterTTV"], ["Global", "FFZ"],
      ]) {
        const group = shown.filter((emote) => emote.scope === scope && emote.source === source);
        if (!group.length) continue;
        const title = document.createElement("h3");
        title.textContent = `${scopeLabel[scope]} · ${source}`;
        const grid = document.createElement("div");
        grid.className = "dtp-7tv-grid";
        for (const [index, emote] of group.entries()) {
          const option = document.createElement("button");
          option.type = "button";
          option.dataset.dtpEmoteName = emote.name;
          option.title = `${emote.name} · ${emote.source}`;
          const image = document.createElement("img");
          image.alt = "";
          image.src = emote.imageUrl;
          image.loading = index < 12 ? "eager" : "lazy";
          image.decoding = "async";
          image.referrerPolicy = "no-referrer";
          const label = document.createElement("span");
          label.textContent = emote.name;
          option.append(image, label);
          grid.append(option);
        }
        results.append(title, grid);
      }
      const suppressed = matches.length - shown.length;
      if (shown.length) {
        status.textContent = `${shown.length} ${shown.length === 1 ? "emote" : "emotes"}${partial ? " · Some emotes couldn’t load" : ""}`;
      } else if (suppressed) {
        status.textContent = suppressed === 1
          ? "1 matching emote hidden — Twitch renders that name natively."
          : `${suppressed} matching emotes hidden — Twitch renders those names natively.`;
      } else {
        status.textContent = "No matching emotes.";
      }
    }

    async function loadEmotes() {
      const id = ++loadId;
      emotes = null;
      results.replaceChildren();
      status.textContent = "Loading chat emotes…";
      try {
        const response = await requestCatalog();
        if (id !== loadId || signal.aborted) return;
        emotes = response.emotes.toSorted((first, second) => first.name.localeCompare(second.name));
        partial = response.partial;
        renderResults();
      } catch {
        if (id === loadId && !signal.aborted) {
          status.textContent = "Couldn’t load emotes. Reopen the picker to retry.";
        }
      }
    }

    function positionPicker() {
      const anchor = button.getBoundingClientRect();
      const gutter = 8;
      const gap = 6;
      const width = Math.min(320, window.innerWidth - gutter * 2);
      const above = anchor.top - gap - gutter;
      const below = window.innerHeight - anchor.bottom - gap - gutter;
      const openAbove = above >= Math.min(280, below);
      picker.style.left = `${Math.max(gutter, Math.min(anchor.right - width, window.innerWidth - width - gutter))}px`;
      picker.style.maxHeight = `${Math.max(0, openAbove ? above : below)}px`;
      picker.style.top = openAbove ? "auto" : `${anchor.bottom + gap}px`;
      picker.style.bottom = openAbove ? `${window.innerHeight - anchor.top + gap}px` : "auto";
    }

    document.addEventListener("selectionchange", rememberSelection, { signal });
    button.addEventListener("pointerdown", rememberSelection);
    window.addEventListener("resize", () => {
      if (picker.matches(":popover-open")) positionPicker();
    }, { signal });
    picker.addEventListener("beforetoggle", (event) => {
      const opening = event.newState === "open";
      button.setAttribute("aria-expanded", String(opening));
      if (opening) positionPicker();
    });
    picker.addEventListener("toggle", (event) => {
      if (event.newState === "open") {
        search.focus({ preventScroll: true });
        loadEmotes();
      }
    });
    picker.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }
    });
    search.addEventListener("input", renderResults);
    search.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        results.querySelector("button")?.click();
      }
    });
    results.addEventListener("click", (event) => {
      const name = event.target.closest("[data-dtp-emote-name]")?.dataset.dtpEmoteName;
      if (name) insertEmote(name);
    });

    sendButton.before(button);
    document.body.append(picker);
    return {
      editor, sendButton, button,
      refresh: renderResults,
      remove() {
        controller.abort();
        button.remove();
        picker.remove();
      },
    };
  }

  function syncChat() {
    if (pathname !== location.pathname) {
      pathname = location.pathname;
      pickerView?.remove();
      chatView?.remove();
      nativeObserver?.disconnect();
      nativeObserver = null;
      pickerView = null;
      chatView = null;
      currentCatalog = null;
      catalogRequest = null;
    }

    if (!chatView?.container.isConnected) {
      chatView?.remove();
      nativeObserver?.disconnect();
      nativeObserver = null;
      const container = document.querySelector(chatFeedSelector);
      chatView = container ? globalThis.DtpTwitchEmoteChat.mount(container) : null;
      if (chatView) {
        collectNativeNames(container);
        nativeObserver = new MutationObserver(() => {
          if (!collectNativeNames(container)) return;
          pickerView?.refresh?.();
        });
        nativeObserver.observe(container, { childList: true, subtree: true });
        if (currentCatalog) chatView.setEmotes(currentCatalog.emotes);
        // Leave messages as text if the API is down. Opening the picker also
        // requests the catalog, so it can retry without reloading the page.
        requestCatalog().catch(() => {});
      }
    }

    if (!pickerView?.button.isConnected || !pickerView.editor.isConnected || !pickerView.sendButton.isConnected) {
      pickerView?.remove();
      const editor = document.querySelector(chatInputSelector);
      const sendButton = editor?.closest(".chat-input")?.querySelector(sendButtonSelector);
      pickerView = sendButton ? mountPicker(editor, sendButton) : null;
    }
  }

  new MutationObserver(syncChat).observe(document.body, { childList: true, subtree: true });
  syncChat();
})();
