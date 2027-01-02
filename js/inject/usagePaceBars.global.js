/**
 * dtp-ext Usage Pace Bars — Claude-style elapsed "Now" markers, pace coloring,
 * absolute reset clock times, and pace tooltips for ChatGPT and OpenCode Go.
 *
 * Expects globalThis.DtpUsagePaceMath from usagePaceMath.global.js.
 */
(function () {
  "use strict";

  if (globalThis.__DTP_USAGE_PACE_BARS__) {
    return;
  }
  globalThis.__DTP_USAGE_PACE_BARS__ = true;

  const STORAGE_KEY = "usagePaceBarsEnabled";
  const WORKDAYS_STORAGE_KEY = "usagePaceWorkdaysPerWeek";
  const TICK_INTERVAL_MS = 30 * 1000;
  const MUTATION_DEBOUNCE_MS = 120;
  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "OPTION",
    "PRE",
    "CODE",
    "SVG",
  ]);
  const SKIP_ANCESTOR_SELECTOR = [
    "[data-dtp-usage-widget]",
    "[data-dtp-usage-tooltip-portal]",
    "[contenteditable='true']",
    "[data-message-author-role]",
    "article[data-testid*='conversation-turn']",
    "pre",
    "code",
  ].join(",");

  const math = globalThis.DtpUsagePaceMath;
  if (!math) {
    return;
  }

  function detectSite() {
    if (globalThis.__DTP_USAGE_PACE_FORCE_SITE__) {
      return globalThis.__DTP_USAGE_PACE_FORCE_SITE__;
    }
    const host = (location.hostname || "").toLowerCase();
    if (host === "chatgpt.com" || host.endsWith(".chatgpt.com")) {
      return "chatgpt";
    }
    if (host === "opencode.ai" || host.endsWith(".opencode.ai")) {
      return "opencode";
    }
    if (host === "claude.ai" || host.endsWith(".claude.ai")) {
      return "claude";
    }
    return null;
  }

  const SITE = detectSite();
  if (!SITE) {
    return;
  }

  let enabled = true;
  let workdaysPerWeek = math.DEFAULT_WORKDAYS_PER_WEEK;
  let observer = null;
  let resizeObserver = null;
  let tickTimer = null;
  let scanTimer = null;
  let isMutatingOwnDom = false;
  let tooltipPortal = null;
  let activeTooltipRecord = null;

  /** @type {Map<Element, { rowEl: Element, titleEl: Element, resetEl: Element, percentEl: Element, barEl: Element, widgetEl: HTMLElement, trackWrapEl: HTMLElement, fillEl: HTMLElement, nowLineEl: HTMLElement, nowLabelEl: HTMLElement, windowTitle: string, lastMetrics: any, anchor: { rawResetText: string, observedAtMs: number, parsed: any } | null }>} */
  const recordsByRow = new Map();

  function getRawText(el) {
    if (!el) return "";
    if (!el.querySelector || !el.querySelector("[data-dtp-usage-widget]")) {
      return (el.textContent || "").replace(/\s+/g, " ").trim();
    }
    const clone = el.cloneNode(true);
    clone.querySelectorAll("[data-dtp-usage-widget]").forEach((n) => n.remove());
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function isSkippedNode(node) {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.closest && el.closest(SKIP_ANCESTOR_SELECTOR)) return true;
    return false;
  }

  /**
   * Determine whether the element sits on a dark or light surface so the
   * vertical "Now" marker and tooltip always have crisp contrast.
   */
  function detectSurfaceTheme(el) {
    let curr = el;
    while (curr && curr !== document.documentElement) {
      const style = getComputedStyle(curr);
      const bg = style?.backgroundColor;
      if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
        const match = bg.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)/i);
        if (match) {
          const alpha = match[4] != null ? Number(match[4]) : 1;
          if (alpha > 0.15) {
            const r = Number(match[1]);
            const g = Number(match[2]);
            const b = Number(match[3]);
            const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            return luminance > 0.55 ? "light" : "dark";
          }
        }
      }
      curr = curr.parentElement;
    }

    const docClass = document.documentElement.className || "";
    if (/\blight\b/i.test(docClass) && !/\bdark\b/i.test(docClass)) {
      return "light";
    }
    if (/\bdark\b/i.test(docClass)) {
      return "dark";
    }
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
      const colorScheme = getComputedStyle(document.documentElement)?.colorScheme || "";
      if (colorScheme.includes("light") && !colorScheme.includes("dark")) {
        return "light";
      }
    }
    return "dark";
  }

  /**
   * Find all elements in the document that display a "Resets in ..." / "Resets at ..." string.
   */
  function findResetElements(root) {
    const found = new Set();
    if (!root) return [];

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !/resets?/i.test(node.nodeValue)) {
          return NodeFilter.FILTER_SKIP;
        }
        if (isSkippedNode(node)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let textNode;
    while ((textNode = walker.nextNode())) {
      let candidate = textNode.parentElement;
      let steps = 0;
      while (candidate && candidate !== root && steps < 3) {
        if (isSkippedNode(candidate)) break;
        const text = getRawText(candidate);
        if (text.length > 0 && text.length <= 64 && math.parseResetText(text)) {
          found.add(candidate);
          break;
        }
        candidate = candidate.parentElement;
        steps += 1;
      }
    }

    // Deduplicate nested matches: keep the innermost reset element.
    const list = Array.from(found);
    return list.filter(
      (el) => !list.some((other) => other !== el && el.contains(other))
    );
  }

  function findLeafMatching(container, excludeEl, predicate, maxLen) {
    const matches = [];
    const all = container.querySelectorAll("*");
    for (const el of all) {
      if (el === excludeEl || el.contains(excludeEl) || excludeEl.contains(el)) {
        continue;
      }
      if (el.closest("[data-dtp-usage-widget]")) continue;
      if (SKIP_TAGS.has(el.tagName)) continue;

      const text = getRawText(el);
      if (!text || text.length > maxLen) continue;
      if (predicate(text)) {
        matches.push(el);
      }
    }
    if (!matches.length) return null;

    // Prefer the innermost matching element (closest to the actual text node).
    const innermost = matches.filter(
      (el) => !matches.some((other) => other !== el && el.contains(other))
    );
    return innermost[0] || matches[0];
  }

  function isElementHiddenByStyle(el) {
    const style = getComputedStyle(el);
    return style.display === "none" || style.visibility === "hidden";
  }

  /**
   * Locate the native progress bar inside a single usage row container.
   * Supports ARIA progressbars, <progress>, single track+fill divs (ChatGPT),
   * and multi-segment flex track divs (OpenCode Go), as well as already-hidden
   * native bars tagged during a previous scan.
   */
  function findNativeBar(container, excludeEls) {
    // 1. Already tagged on an earlier pass
    const alreadyTagged = container.querySelector("[data-dtp-usage-native-hidden='bar']");
    if (alreadyTagged && !alreadyTagged.closest("[data-dtp-usage-widget]")) {
      return alreadyTagged;
    }

    // 2. Semantic progressbar
    const semantic = container.querySelector("[role='progressbar'], progress");
    if (semantic && !semantic.closest("[data-dtp-usage-widget]")) {
      // If role="progressbar" is on an inner fill inside a single-purpose track wrapper,
      // prefer the full-width track wrapper.
      const parent = semantic.parentElement;
      if (
        parent &&
        parent !== container &&
        getRawText(parent) === "" &&
        !excludeEls.some((ex) => ex && (parent === ex || parent.contains(ex)))
      ) {
        const pRect = parent.getBoundingClientRect();
        const sRect = semantic.getBoundingClientRect();
        if (
          pRect.height >= 2 &&
          pRect.height <= 24 &&
          pRect.width >= Math.max(80, sRect.width)
        ) {
          return parent;
        }
      }
      return semantic;
    }

    // 3. Structural detection: empty horizontal bar element (width >= 80, height 2..24)
    const candidates = [];
    const all = container.querySelectorAll("div, span");
    for (const el of all) {
      if (el.closest("[data-dtp-usage-widget]")) continue;
      if (excludeEls.some((ex) => ex && (el === ex || el.contains(ex) || ex.contains(el)))) {
        continue;
      }
      if (getRawText(el) !== "") continue;
      if (isElementHiddenByStyle(el)) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 3 || rect.height > 32) continue;
      if (rect.width / rect.height < 4) continue;

      // Require either child bar segment(s) or a visible background fill
      const style = getComputedStyle(el);
      const hasBg =
        style.backgroundColor &&
        style.backgroundColor !== "transparent" &&
        style.backgroundColor !== "rgba(0, 0, 0, 0)";
      const hasChildren = el.children.length > 0;
      if (!hasBg && !hasChildren) continue;

      candidates.push({ el, rect, hasChildren });
    }

    if (!candidates.length) return null;

    // Keep outermost bar containers (avoid selecting an inner fill child when its track matched)
    const outermost = candidates.filter(
      (item) =>
        !candidates.some(
          (other) => other.el !== item.el && other.el.contains(item.el)
        )
    );

    // Prefer bar tracks containing fill/segment children, then widest & bottom-most
    outermost.sort((a, b) => {
      if (a.hasChildren !== b.hasChildren) {
        return a.hasChildren ? -1 : 1;
      }
      if (Math.abs(b.rect.width - a.rect.width) > 10) {
        return b.rect.width - a.rect.width;
      }
      return b.rect.top - a.rect.top;
    });

    return outermost[0]?.el || null;
  }

  /**
   * Find extra Claude-native elements inside a row that must be hidden alongside
   * barEl so our widget replaces them cleanly (native "Now: day X of 7" label
   * and any sibling vertical tick element).
   */
  function findExtraNativeElements(rowEl, barEl, nativeNowEl) {
    const extras = [];
    if (nativeNowEl && nativeNowEl !== barEl) {
      // If nativeNowEl is the sole content inside a wrapper div, hide the wrapper
      // so no blank vertical gap remains below our widget.
      let target = nativeNowEl;
      const parent = nativeNowEl.parentElement;
      if (
        parent &&
        parent !== rowEl &&
        !parent.contains(barEl) &&
        getRawText(parent) === getRawText(nativeNowEl)
      ) {
        target = parent;
      }
      extras.push(target);
    }

    if (SITE === "claude" && barEl?.parentElement) {
      for (const sibling of barEl.parentElement.children) {
        if (
          sibling === barEl ||
          sibling.hasAttribute("data-dtp-usage-widget") ||
          extras.includes(sibling)
        ) {
          continue;
        }
        if (getRawText(sibling) !== "") continue;
        const rect = sibling.getBoundingClientRect();
        if (
          rect.width > 0 &&
          rect.width <= 10 &&
          rect.height >= 8 &&
          rect.height <= 36
        ) {
          extras.push(sibling);
        }
      }
    }

    return extras;
  }

  /**
   * Resolve the window spec for a row (supporting Claude's expanded per-model
   * weekly sub-rows via their native "Now: day X of 7" label or weekday reset).
   */
  function resolveWindowSpec(titleText, nativeNowText, resetText) {
    const fromTitle = math.detectWindowSpec(titleText);
    if (fromTitle) return fromTitle;

    if (nativeNowText) {
      const fromNow = math.detectWindowFromNowText(nativeNowText);
      if (fromNow) return fromNow;
    }

    if (
      SITE === "claude" &&
      /^resets?\s+(?:on\s+)?(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\b/i.test(
        String(resetText || "").trim()
      )
    ) {
      return {
        kind: "weekly",
        unit: "days",
        totalDays: 7,
        totalMs: 7 * math.DAY_MS,
      };
    }

    return null;
  }

  /**
   * Starting from a reset element, find the tightest ancestor representing a
   * single usage-limit row (contains title, percent, bar, and NO other reset element).
   */
  function resolveRowFromReset(resetEl, allResetEls) {
    const resetText = getRawText(resetEl);
    let candidate = resetEl.parentElement;
    for (let depth = 0; depth < 6 && candidate && candidate !== document.body; depth += 1) {
      // Stop if this ancestor spans multiple rows
      const otherResetCount = allResetEls.filter(
        (other) => other !== resetEl && candidate.contains(other)
      ).length;
      if (otherResetCount > 0) {
        break;
      }

      const nativeNowEl =
        SITE === "claude"
          ? findLeafMatching(
              candidate,
              resetEl,
              (text) => /^now:\s+/i.test(text),
              48
            )
          : null;
      const nativeNowText = nativeNowEl ? getRawText(nativeNowEl) : "";

      let titleEl = findLeafMatching(
        candidate,
        resetEl,
        (text) => Boolean(math.detectWindowSpec(text)),
        48
      );

      // On Claude, expanded per-model weekly rows (e.g. "All models", "Sonnet only")
      // may not say "week" in their label; fall back to a short heading when we
      // already know from nativeNowText or weekday reset that this is a weekly row.
      if (
        !titleEl &&
        SITE === "claude" &&
        resolveWindowSpec("", nativeNowText, resetText)
      ) {
        titleEl = findLeafMatching(
          candidate,
          resetEl,
          (text) =>
            !/^now:\s+/i.test(text) &&
            !math.parsePercentText(text) &&
            !/^\d+x$|^up\s+to\s+\d+x$/i.test(text) &&
            /[a-z]{3,}/i.test(text),
          48
        );
      }

      const percentEl = findLeafMatching(
        candidate,
        resetEl,
        (text) => Boolean(math.parsePercentText(text)),
        32
      );

      if (titleEl && percentEl && titleEl !== percentEl) {
        const windowSpec = resolveWindowSpec(
          getRawText(titleEl),
          nativeNowText,
          resetText
        );
        // On Claude, only take over day-based (weekly/monthly) rows so Claude's
        // 5-hour session row (including its 2x split marker) stays native.
        if (!windowSpec || (SITE === "claude" && windowSpec.unit !== "days")) {
          return null;
        }

        const excludeEls = [resetEl, titleEl, percentEl];
        if (nativeNowEl) excludeEls.push(nativeNowEl);
        const barEl = findNativeBar(candidate, excludeEls);
        if (barEl) {
          return {
            rowEl: candidate,
            titleEl,
            resetEl,
            percentEl,
            barEl,
            nativeNowEl,
            extraHiddenEls: findExtraNativeElements(candidate, barEl, nativeNowEl),
          };
        }
      }

      candidate = candidate.parentElement;
    }

    return null;
  }

  function ensureTooltipPortal() {
    if (tooltipPortal && tooltipPortal.isConnected) {
      return tooltipPortal;
    }
    const el = document.createElement("div");
    el.className = "dtp-usage-tooltip";
    el.setAttribute("data-dtp-usage-tooltip-portal", "true");
    el.setAttribute("role", "tooltip");
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
    tooltipPortal = el;
    return el;
  }

  function renderTooltipContents(portal, record) {
    const m = record.lastMetrics;
    if (!m) return;

    portal.setAttribute("data-dtp-usage-tier", m.tier);
    portal.setAttribute("data-dtp-usage-theme", record.widgetEl.getAttribute("data-dtp-usage-theme") || "dark");

    const usedValue =
      SITE === "chatgpt" && m.usedPrefix
        ? `${m.usedDisplay} (${m.leftDisplay} left)`
        : m.usedDisplay;

    const elapsedShort = m.nowLabel.replace(/^Now:\s*/i, "");
    const elapsedValue = `${Math.round(m.elapsedPercent)}% · ${elapsedShort}`;
    const resetValue = `In ${math.formatCompactDuration(m.remainingMs)} · ${m.resetClockLabel}`;

    portal.replaceChildren();

    const header = document.createElement("div");
    header.className = "dtp-usage-tooltip-header";

    const dot = document.createElement("span");
    dot.className = "dtp-usage-tooltip-dot";

    const status = document.createElement("span");
    status.className = "dtp-usage-tooltip-status";
    status.textContent = m.statusLabel;

    const title = document.createElement("span");
    title.className = "dtp-usage-tooltip-window";
    title.textContent = record.windowTitle;

    header.append(dot, status, title);

    const grid = document.createElement("div");
    grid.className = "dtp-usage-tooltip-grid";

    const rows = [
      ["Used", usedValue],
      ["Elapsed", elapsedValue],
      ...(m.scaleLabel ? [["Scale", m.scaleLabel]] : []),
      ["Pace", m.paceText],
      ["Projected", m.projectedText],
      ["Resets", resetValue],
    ];

    for (const [key, val] of rows) {
      const kEl = document.createElement("span");
      kEl.className = "dtp-usage-tooltip-k";
      kEl.textContent = key;

      const vEl = document.createElement("span");
      vEl.className = "dtp-usage-tooltip-v";
      vEl.textContent = val;

      grid.append(kEl, vEl);
    }

    portal.append(header, grid);
  }

  function positionTooltip(portal, record) {
    const trackRect = record.trackWrapEl.getBoundingClientRect();
    const widgetRect = record.widgetEl.getBoundingClientRect();
    const m = record.lastMetrics;
    if (!trackRect.width || !m) return;

    const pad = 12;
    const gap = 10;
    const tipRect = portal.getBoundingClientRect();
    const tipW = tipRect.width || 240;
    const tipH = tipRect.height || 130;

    // Anchor horizontally near the "Now" line, clamped cleanly inside viewport
    const anchorX = trackRect.left + (m.elapsedPercent / 100) * trackRect.width;
    const left = Math.min(
      window.innerWidth - tipW - pad,
      Math.max(pad, anchorX - tipW / 2)
    );

    const spaceAbove = trackRect.top;
    const placeBelow = spaceAbove < tipH + gap + pad;
    const top = placeBelow
      ? Math.min(window.innerHeight - tipH - pad, widgetRect.bottom + gap)
      : Math.max(pad, trackRect.top - tipH - gap);

    portal.style.left = `${Math.round(left)}px`;
    portal.style.top = `${Math.round(top)}px`;
    portal.setAttribute("data-placement", placeBelow ? "bottom" : "top");
  }

  function showTooltip(record) {
    if (!enabled || !record?.lastMetrics) return;
    activeTooltipRecord = record;
    const portal = ensureTooltipPortal();
    renderTooltipContents(portal, record);
    portal.classList.add("is-visible");
    portal.setAttribute("aria-hidden", "false");
    positionTooltip(portal, record);
  }

  function hideTooltip(record) {
    if (record && activeTooltipRecord !== record) return;
    activeTooltipRecord = null;
    if (tooltipPortal) {
      tooltipPortal.classList.remove("is-visible");
      tooltipPortal.setAttribute("aria-hidden", "true");
    }
  }

  function positionNowLabel(record) {
    const m = record.lastMetrics;
    if (!m) return;
    const trackWidth = record.trackWrapEl.clientWidth;
    const labelWidth = record.nowLabelEl.offsetWidth;

    if (trackWidth > 0 && labelWidth > 0) {
      const centerPx = (m.elapsedPercent / 100) * trackWidth;
      const clampedLeft = Math.min(
        Math.max(0, trackWidth - labelWidth),
        Math.max(0, centerPx - labelWidth / 2)
      );
      record.nowLabelEl.style.left = `${clampedLeft}px`;
      record.nowLabelEl.style.transform = "none";
    } else {
      const pct = m.elapsedPercent;
      record.nowLabelEl.style.left = `${pct}%`;
      record.nowLabelEl.style.transform = `translateX(-${pct}%)`;
    }
  }

  function createWidget(record) {
    const widgetEl = document.createElement("div");
    widgetEl.className = "dtp-usage-widget";
    widgetEl.setAttribute("data-dtp-usage-widget", "true");
    widgetEl.setAttribute("data-dtp-usage-site", SITE);

    const trackWrapEl = document.createElement("div");
    trackWrapEl.className = "dtp-usage-track-wrap";
    trackWrapEl.setAttribute("role", "progressbar");
    trackWrapEl.setAttribute("tabindex", "0");
    trackWrapEl.setAttribute("aria-valuemin", "0");
    trackWrapEl.setAttribute("aria-valuemax", "100");

    const trackEl = document.createElement("div");
    trackEl.className = "dtp-usage-track";

    const fillEl = document.createElement("div");
    fillEl.className = "dtp-usage-fill";
    trackEl.appendChild(fillEl);

    const nowLineEl = document.createElement("div");
    nowLineEl.className = "dtp-usage-now-line";
    nowLineEl.setAttribute("aria-hidden", "true");

    trackWrapEl.append(trackEl, nowLineEl);

    const nowRowEl = document.createElement("div");
    nowRowEl.className = "dtp-usage-now-row";

    const nowLabelEl = document.createElement("span");
    nowLabelEl.className = "dtp-usage-now-label";
    nowRowEl.appendChild(nowLabelEl);

    widgetEl.append(trackWrapEl, nowRowEl);

    const onEnter = () => showTooltip(record);
    const onLeave = () => hideTooltip(record);
    trackWrapEl.addEventListener("mouseenter", onEnter);
    trackWrapEl.addEventListener("mouseleave", onLeave);
    trackWrapEl.addEventListener("focus", onEnter);
    trackWrapEl.addEventListener("blur", onLeave);

    record.widgetEl = widgetEl;
    record.trackWrapEl = trackWrapEl;
    record.fillEl = fillEl;
    record.nowLineEl = nowLineEl;
    record.nowLabelEl = nowLabelEl;

    if (resizeObserver) {
      resizeObserver.observe(trackWrapEl);
    }

    return widgetEl;
  }

  function updateRecord(record, nowMs) {
    const titleText = getRawText(record.titleEl);
    const resetText = getRawText(record.resetEl);
    const percentText = getRawText(record.percentEl);
    const nativeNowText = record.nativeNowEl ? getRawText(record.nativeNowEl) : "";

    const windowSpec = resolveWindowSpec(titleText, nativeNowText, resetText);
    const parsedPercent = math.parsePercentText(percentText);
    if (!windowSpec || !parsedPercent) {
      return false;
    }

    // Anchor relative countdowns so the Now line ticks smoothly and the
    // absolute clock time doesn't drift while the page text stays static.
    let anchor = record.anchor;
    if (!anchor || anchor.rawResetText !== resetText) {
      const parsed = math.parseResetText(resetText, nowMs);
      if (!parsed) return false;
      anchor = {
        rawResetText: resetText,
        observedAtMs: nowMs,
        parsed,
      };
      record.anchor = anchor;
    }

    const elapsedSinceObserved = Math.max(0, nowMs - anchor.observedAtMs);
    const effectiveRemainingMs = anchor.parsed.isRelative
      ? Math.max(0, anchor.parsed.remainingMs - elapsedSinceObserved)
      : Math.max(0, anchor.parsed.resetAtMs - nowMs);

    const metrics = math.computePaceMetrics({
      windowSpec,
      usedPercent: parsedPercent.usedPercent,
      remainingMs: effectiveRemainingMs,
      nowMs,
      hasMinutes: anchor.parsed.hasMinutes,
      isRelative: anchor.parsed.isRelative,
      percentMode: parsedPercent.mode,
      workdaysPerWeek,
    });

    record.windowTitle = titleText;
    record.lastMetrics = metrics;

    const theme = detectSurfaceTheme(record.rowEl);

    isMutatingOwnDom = true;
    try {
      // Hide native bar and any extra Claude-native markers/labels non-destructively
      if (record.barEl.getAttribute("data-dtp-usage-native-hidden") !== "bar") {
        record.barEl.setAttribute("data-dtp-usage-native-hidden", "bar");
      }
      if (Array.isArray(record.extraHiddenEls)) {
        for (const extraEl of record.extraHiddenEls) {
          if (extraEl && extraEl.getAttribute("data-dtp-usage-native-hidden") !== "extra") {
            extraEl.setAttribute("data-dtp-usage-native-hidden", "extra");
          }
        }
      }

      if (!record.widgetEl.isConnected || record.barEl.nextElementSibling !== record.widgetEl) {
        record.barEl.insertAdjacentElement("afterend", record.widgetEl);
      }

      record.widgetEl.setAttribute("data-dtp-usage-tier", metrics.tier);
      record.widgetEl.setAttribute("data-dtp-usage-theme", theme);

      record.fillEl.style.width = `${metrics.usedPercent}%`;
      record.nowLineEl.style.left = `${metrics.elapsedPercent}%`;

      if (record.nowLabelEl.textContent !== metrics.nowLabel) {
        record.nowLabelEl.textContent = metrics.nowLabel;
      }

      record.trackWrapEl.setAttribute("aria-valuenow", String(Math.round(metrics.usedPercent)));
      record.trackWrapEl.setAttribute("aria-label", `${titleText} usage`);
      record.trackWrapEl.setAttribute(
        "aria-valuetext",
        `${metrics.usedDisplay} used, ${metrics.nowLabel}, ${metrics.statusLabel}`
      );

      // Enhance reset element with exact clock time via CSS ::after (zero child DOM mutation)
      if (metrics.resetSuffix) {
        if (record.resetEl.getAttribute("data-dtp-usage-reset-abs") !== metrics.resetSuffix) {
          record.resetEl.setAttribute("data-dtp-usage-reset-abs", metrics.resetSuffix);
        }
      } else {
        record.resetEl.removeAttribute("data-dtp-usage-reset-abs");
      }

      // Enhance percent element (flip ChatGPT "% left" -> "80% used · 20% left",
      // and apply pace-tier accent color on both ChatGPT and OpenCode Go)
      record.percentEl.setAttribute("data-dtp-usage-tier", metrics.tier);
      record.percentEl.setAttribute("data-dtp-usage-theme", theme);
      if (parsedPercent.mode === "left") {
        record.percentEl.setAttribute("data-dtp-usage-percent", "left-flipped");
        if (record.percentEl.getAttribute("data-dtp-usage-used-prefix") !== metrics.usedPrefix) {
          record.percentEl.setAttribute("data-dtp-usage-used-prefix", metrics.usedPrefix);
        }
      } else {
        record.percentEl.setAttribute("data-dtp-usage-percent", "used-badge");
        record.percentEl.removeAttribute("data-dtp-usage-used-prefix");
      }

      positionNowLabel(record);

      if (activeTooltipRecord === record && tooltipPortal?.classList.contains("is-visible")) {
        renderTooltipContents(tooltipPortal, record);
        positionTooltip(tooltipPortal, record);
      }
    } finally {
      isMutatingOwnDom = false;
    }

    return true;
  }

  function restoreRecord(record) {
    isMutatingOwnDom = true;
    try {
      if (activeTooltipRecord === record) {
        hideTooltip(record);
      }
      if (resizeObserver && record.trackWrapEl) {
        resizeObserver.unobserve(record.trackWrapEl);
      }
      if (record.barEl) {
        record.barEl.removeAttribute("data-dtp-usage-native-hidden");
      }
      if (Array.isArray(record.extraHiddenEls)) {
        for (const extraEl of record.extraHiddenEls) {
          if (extraEl) {
            extraEl.removeAttribute("data-dtp-usage-native-hidden");
          }
        }
      }
      if (record.resetEl) {
        record.resetEl.removeAttribute("data-dtp-usage-reset-abs");
      }
      if (record.percentEl) {
        record.percentEl.removeAttribute("data-dtp-usage-percent");
        record.percentEl.removeAttribute("data-dtp-usage-used-prefix");
        record.percentEl.removeAttribute("data-dtp-usage-tier");
        record.percentEl.removeAttribute("data-dtp-usage-theme");
      }
      if (record.widgetEl && record.widgetEl.parentNode) {
        record.widgetEl.remove();
      }
    } finally {
      isMutatingOwnDom = false;
    }
  }

  function scanAndEnhance() {
    if (!enabled || !document.body) return;

    const nowMs = Date.now();
    const seenRows = new Set();
    const resetEls = findResetElements(document.body);

    for (const resetEl of resetEls) {
      const resolved = resolveRowFromReset(resetEl, resetEls);
      if (!resolved) continue;

      seenRows.add(resolved.rowEl);
      let record = recordsByRow.get(resolved.rowEl);

      if (
        record &&
        (record.barEl !== resolved.barEl ||
          record.resetEl !== resolved.resetEl ||
          record.percentEl !== resolved.percentEl ||
          record.titleEl !== resolved.titleEl)
      ) {
        restoreRecord(record);
        recordsByRow.delete(resolved.rowEl);
        record = null;
      }

      if (!record) {
        record = {
          ...resolved,
          widgetEl: null,
          trackWrapEl: null,
          fillEl: null,
          nowLineEl: null,
          nowLabelEl: null,
          windowTitle: "",
          lastMetrics: null,
          anchor: null,
        };
        createWidget(record);
        recordsByRow.set(resolved.rowEl, record);
      }

      const ok = updateRecord(record, nowMs);
      if (!ok) {
        restoreRecord(record);
        recordsByRow.delete(resolved.rowEl);
      }
    }

    // Prune rows that are no longer present or no longer valid usage rows
    for (const [rowEl, record] of Array.from(recordsByRow.entries())) {
      if (!seenRows.has(rowEl) || !rowEl.isConnected) {
        restoreRecord(record);
        recordsByRow.delete(rowEl);
      }
    }
  }

  function scheduleScan() {
    if (!enabled || scanTimer !== null) return;
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scanAndEnhance();
    }, MUTATION_DEBOUNCE_MS);
  }

  function handleScroll() {
    if (activeTooltipRecord) {
      hideTooltip(activeTooltipRecord);
    }
  }

  function start() {
    if (observer) return;

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(() => {
        for (const record of recordsByRow.values()) {
          positionNowLabel(record);
        }
      });
    }

    observer = new MutationObserver((mutations) => {
      if (isMutatingOwnDom) return;
      for (const m of mutations) {
        const target = m.target;
        if (
          target?.nodeType === Node.ELEMENT_NODE &&
          (target.closest?.("[data-dtp-usage-widget]") ||
            target.closest?.("[data-dtp-usage-tooltip-portal]"))
        ) {
          continue;
        }
        scheduleScan();
        return;
      }
    });

    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleScroll, { passive: true });

    tickTimer = window.setInterval(() => {
      if (recordsByRow.size > 0) {
        const nowMs = Date.now();
        for (const record of Array.from(recordsByRow.values())) {
          if (!record.rowEl.isConnected) {
            restoreRecord(record);
            recordsByRow.delete(record.rowEl);
          } else {
            updateRecord(record, nowMs);
          }
        }
      }
    }, TICK_INTERVAL_MS);

    scanAndEnhance();
  }

  function stop() {
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
      scanTimer = null;
    }
    if (tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    window.removeEventListener("scroll", handleScroll, true);
    window.removeEventListener("resize", handleScroll);

    for (const record of Array.from(recordsByRow.values())) {
      restoreRecord(record);
    }
    recordsByRow.clear();

    if (tooltipPortal && tooltipPortal.parentNode) {
      tooltipPortal.remove();
      tooltipPortal = null;
    }
    activeTooltipRecord = null;
  }

  // React immediately if the user toggles the setting or workweek scale while tabs are open
  if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;

      if (changes[WORKDAYS_STORAGE_KEY]) {
        const nextWorkdays = math.normalizeWorkdaysPerWeek(
          changes[WORKDAYS_STORAGE_KEY].newValue
        );
        if (nextWorkdays !== workdaysPerWeek) {
          workdaysPerWeek = nextWorkdays;
          if (enabled) {
            scanAndEnhance();
          }
        }
      }

      if (changes[STORAGE_KEY]) {
        const nextEnabled = changes[STORAGE_KEY].newValue !== false;
        if (nextEnabled !== enabled) {
          enabled = nextEnabled;
          if (enabled) {
            start();
          } else {
            stop();
          }
        }
      }
    });
  }

  // Expose test/debug hook without polluting site globals
  globalThis.__DTP_USAGE_PACE_CONTROLLER__ = {
    scan: scanAndEnhance,
    stop,
    start,
    setWorkdaysPerWeek: (days) => {
      workdaysPerWeek = math.normalizeWorkdaysPerWeek(days);
      if (enabled) scanAndEnhance();
    },
    getWorkdaysPerWeek: () => workdaysPerWeek,
    getRecordCount: () => recordsByRow.size,
  };

  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    chrome.storage.local.get(
      {
        [STORAGE_KEY]: true,
        [WORKDAYS_STORAGE_KEY]: math.DEFAULT_WORKDAYS_PER_WEEK,
      },
      (items) => {
        enabled = items[STORAGE_KEY] !== false;
        workdaysPerWeek = math.normalizeWorkdaysPerWeek(
          items[WORKDAYS_STORAGE_KEY]
        );
        if (enabled) {
          start();
        }
      }
    );
  } else {
    start();
  }
})();
