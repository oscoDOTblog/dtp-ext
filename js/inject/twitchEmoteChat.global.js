(() => {
  "use strict";

  const textSelector = '[data-a-target="chat-message-text"]';
  const bodySelector = '[data-a-target="chat-line-message-body"]';
  const sourceAttribute = "data-dtp-7tv-chat-source";

  function createEmoteLayer(emote, separator) {
    const layer = document.createElement("span");
    layer.className = "dtp-7tv-chat-layer";
    layer.title = `${emote.name} · ${emote.source ?? "7TV"}`;

    // Keep the original name in the accessibility tree and in copied chat text.
    const code = document.createElement("span");
    code.className = "dtp-7tv-chat-code";
    code.textContent = separator + emote.name;

    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.draggable = false;
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      const stack = layer.parentElement;
      stack?.replaceWith(stack.textContent);
    }, { once: true });

    if (emote.animatedUrl !== emote.imageUrl) {
      const picture = document.createElement("picture");
      const animated = document.createElement("source");
      animated.media = "(prefers-reduced-motion: no-preference)";
      animated.srcset = emote.animatedUrl;
      picture.append(animated, img);
      layer.append(code, picture);
    } else {
      layer.append(code, img);
    }
    img.src = emote.imageUrl;
    return layer;
  }

  function renderText(text, emotes) {
    const replacement = document.createElement("span");
    let stack;
    let space;
    let hasEmotes = false;

    for (const token of text.match(/\s+|\S+/g) ?? []) {
      const emote = emotes.get(token);
      if (!emote) {
        const node = document.createTextNode(token);
        replacement.append(node);
        space = token.trim() ? null : node;
        if (!space) stack = null;
        continue;
      }

      hasEmotes = true;
      const isOverlay = emote.overlay && Boolean(stack);
      const layer = createEmoteLayer(emote, isOverlay ? space?.data ?? "" : "");
      if (isOverlay) {
        space?.remove();
        layer.classList.add("dtp-7tv-chat-overlay");
      } else {
        stack = document.createElement("span");
        stack.className = "dtp-7tv-chat-stack";
        replacement.append(stack);
      }
      stack.append(layer);
      space = null;
    }

    return hasEmotes ? replacement : null;
  }

  function mountChat(container) {
    let emotes = new Map();
    const rendered = new Map();

    function restore(source) {
      rendered.get(source)?.replacement.remove();
      rendered.delete(source);
      source.removeAttribute(sourceAttribute);
    }

    function updateFragment(source) {
      const previous = rendered.get(source);
      if (!container.contains(source) || !source.closest(bodySelector) ||
          source.closest("a, button") || source.childElementCount || source.hidden) {
        if (previous) restore(source);
        return;
      }

      const text = source.textContent;
      if (previous?.text === text && previous.replacement === source.nextSibling) return;
      if (previous) restore(source);
      const replacement = renderText(text, emotes);
      if (!replacement) return;

      // Leave React's text and elements in place. The sibling is ours to remove
      // when Twitch edits, recycles, or removes the message.
      source.after(replacement);
      source.setAttribute(sourceAttribute, "");
      rendered.set(source, { text, replacement });
    }

    const observer = new MutationObserver((mutations) => {
      if (!emotes.size) return;
      const changed = new Set();
      for (const { target, addedNodes, removedNodes } of mutations) {
        const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
        const fragment = element?.closest(textSelector);
        if (fragment) changed.add(fragment);
        for (const nodes of [addedNodes, removedNodes]) {
          for (const node of nodes) {
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            if (node.matches(textSelector)) changed.add(node);
            for (const child of node.querySelectorAll(textSelector)) changed.add(child);
          }
        }
      }
      for (const source of changed) updateFragment(source);
    });
    observer.observe(container, {
      childList: true,
      characterData: true,
      attributeFilter: ["hidden"],
      subtree: true,
    });

    return {
      container,
      setEmotes(list) {
        const next = new Map(list.map((emote) => [emote.name, emote]));
        if (emotes.size === next.size && list.every((emote) => {
          const current = emotes.get(emote.name);
          return current?.imageUrl === emote.imageUrl && current.animatedUrl === emote.animatedUrl &&
            current.overlay === emote.overlay;
        })) return;

        emotes = next;
        for (const source of rendered.keys()) restore(source);
        if (emotes.size) {
          for (const source of container.querySelectorAll(textSelector)) updateFragment(source);
        }
      },
      remove() {
        observer.disconnect();
        for (const source of rendered.keys()) restore(source);
      },
    };
  }

  globalThis.DtpTwitchEmoteChat = { mount: mountChat };
})();
