/**
 * Pure pace math, duration parsing, and formatting for Usage Pace Bars.
 * Loaded before js/inject/usagePaceBars.global.js in the ISOLATED world,
 * and also exportable in Node for unit testing.
 */
(function (root) {
  "use strict";

  const MINUTE_MS = 60 * 1000;
  const HOUR_MS = 60 * MINUTE_MS;
  const DAY_MS = 24 * HOUR_MS;
  const DEFAULT_WORKDAYS_PER_WEEK = 5;

  const WORKDAY_PRESETS = {
    4: { days: new Set([1, 2, 3, 4]), label: "4d/wk (Mon–Thu)" },
    5: { days: new Set([1, 2, 3, 4, 5]), label: "5d/wk (Mon–Fri)" },
    6: { days: new Set([1, 2, 3, 4, 5, 6]), label: "6d/wk (Mon–Sat)" },
    7: { days: new Set([0, 1, 2, 3, 4, 5, 6]), label: "7d/wk (All days)" },
  };

  const WEEKDAYS = {
    sun: 0,
    sunday: 0,
    mon: 1,
    monday: 1,
    tue: 2,
    tues: 2,
    tuesday: 2,
    wed: 3,
    wednesday: 3,
    thu: 4,
    thur: 4,
    thurs: 4,
    thursday: 4,
    fri: 5,
    friday: 5,
    sat: 6,
    saturday: 6,
  };

  const MONTHS = {
    jan: 0,
    january: 0,
    feb: 1,
    february: 1,
    mar: 2,
    march: 2,
    apr: 3,
    april: 3,
    may: 4,
    jun: 5,
    june: 5,
    jul: 6,
    july: 6,
    aug: 7,
    august: 7,
    sep: 8,
    sept: 8,
    september: 8,
    oct: 9,
    october: 9,
    nov: 10,
    november: 10,
    dec: 11,
    december: 11,
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizeWorkdaysPerWeek(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return DEFAULT_WORKDAYS_PER_WEEK;
    return clamp(Math.round(num), 1, 7);
  }

  function getActiveWeekdayInfo(workdaysPerWeek) {
    const count = normalizeWorkdaysPerWeek(workdaysPerWeek);
    if (WORKDAY_PRESETS[count]) {
      return { count, ...WORKDAY_PRESETS[count] };
    }
    const days = new Set();
    for (let d = 1; d <= count; d += 1) {
      days.add(d % 7);
    }
    return { count, days, label: `${count}d/wk` };
  }

  /**
   * Count exact milliseconds between startMs and endMs that fall on local
   * calendar days present in activeDaysSet (0 = Sun .. 6 = Sat). DST-safe.
   */
  function computeActiveMsBetween(startMs, endMs, activeDaysSet) {
    if (endMs <= startMs) return 0;
    if (!activeDaysSet || activeDaysSet.size >= 7) {
      return endMs - startMs;
    }

    let total = 0;
    let cursor = startMs;
    while (cursor < endMs) {
      const d = new Date(cursor);
      const nextMidnight = new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate() + 1,
        0,
        0,
        0,
        0
      ).getTime();
      const segEnd = nextMidnight > cursor ? Math.min(endMs, nextMidnight) : endMs;
      if (activeDaysSet.has(d.getDay())) {
        total += segEnd - cursor;
      }
      cursor = segEnd;
    }
    return total;
  }

  /**
   * Detect the quota window duration from a row heading like:
   * - "5-hour limit", "5-hour window", "Current session"
   * - "Weekly limit", "Weekly", "7-day limit", "This week"
   * - "Monthly", "Monthly limit", "30-day limit"
   * - "Daily limit", "24-hour limit"
   */
  /**
   * Detect a day-based window from a native "Now: day X of N" label (used on claude.ai,
   * including expanded per-model weekly sub-rows whose title may just be "Sonnet only").
   */
  function detectWindowFromNowText(nowText) {
    const match = String(nowText || "")
      .trim()
      .match(/^now:\s*day\s+\d+\s+of\s+(\d+)$/i);
    if (!match) return null;
    const days = Number(match[1]);
    if (!Number.isInteger(days) || days < 2 || days > 365) return null;
    return {
      kind: days === 7 ? "weekly" : days === 30 || days === 31 ? "monthly" : `${days}d`,
      unit: "days",
      totalDays: days,
      totalMs: days * DAY_MS,
    };
  }

  function detectWindowSpec(titleText) {
    const text = String(titleText || "").trim();
    if (!text) return null;

    if (/\b(?:current\s+session|5\s*[- ]?(?:hr|hour|h)\b)/i.test(text)) {
      return {
        kind: "5h",
        unit: "hours",
        totalHours: 5,
        totalMs: 5 * HOUR_MS,
      };
    }

    const hourMatch = text.match(/\b(\d+)\s*[- ]?(?:hr|hour)s?\b/i);
    if (hourMatch) {
      const hours = Number(hourMatch[1]);
      if (hours >= 1 && hours <= 72) {
        return {
          kind: hours === 24 ? "daily" : `${hours}h`,
          unit: "hours",
          totalHours: hours,
          totalMs: hours * HOUR_MS,
        };
      }
    }

    if (/\b(?:daily|today)\b/i.test(text)) {
      return {
        kind: "daily",
        unit: "hours",
        totalHours: 24,
        totalMs: 24 * HOUR_MS,
      };
    }

    if (/\b(?:week(?:ly)?|this\s+week|7\s*[- ]?days?)\b/i.test(text)) {
      return {
        kind: "weekly",
        unit: "days",
        totalDays: 7,
        totalMs: 7 * DAY_MS,
      };
    }

    const dayMatch = text.match(/\b(\d+)\s*[- ]?days?\b/i);
    if (dayMatch) {
      const days = Number(dayMatch[1]);
      if (days >= 2 && days <= 365) {
        return {
          kind: days === 7 ? "weekly" : days === 30 ? "monthly" : `${days}d`,
          unit: "days",
          totalDays: days,
          totalMs: days * DAY_MS,
        };
      }
    }

    if (/\b(?:month(?:ly)?|this\s+month)\b/i.test(text)) {
      return {
        kind: "monthly",
        unit: "days",
        totalDays: 30,
        totalMs: 30 * DAY_MS,
      };
    }

    return null;
  }

  /**
   * Parse percentage text such as:
   * - "20% left" / "20% remaining" -> mode: "left", usedPercent: 80
   * - "13% used" -> mode: "used", usedPercent: 13
   * - "48%" -> mode: "used", usedPercent: 48
   */
  function parsePercentText(text) {
    const cleaned = String(text || "").trim();
    const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*%\s*(left|remaining|used)?$/i);
    if (!match) return null;

    const rawPercent = clamp(Number(match[1]), 0, 100);
    if (!Number.isFinite(rawPercent)) return null;

    const qualifier = (match[2] || "").toLowerCase();
    const mode =
      qualifier === "left" || qualifier === "remaining" ? "left" : "used";
    const usedPercent =
      mode === "left"
        ? clamp(Math.round((100 - rawPercent) * 10) / 10, 0, 100)
        : rawPercent;

    return {
      rawPercent,
      mode,
      usedPercent,
    };
  }

  function parseClockTime(hourStr, minStr, meridiem) {
    let hour = Number(hourStr);
    const minute = minStr != null ? Number(minStr) : 0;
    if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      return null;
    }

    if (meridiem) {
      const m = meridiem.toLowerCase();
      if (hour < 1 || hour > 12) return null;
      if (m === "am") {
        hour = hour === 12 ? 0 : hour;
      } else if (m === "pm") {
        hour = hour === 12 ? 12 : hour + 12;
      }
    } else if (hour < 0 || hour > 23) {
      return null;
    }

    return { hour, minute };
  }

  /**
   * Parse reset text into remaining milliseconds and target timestamp.
   * Supports both relative countdowns ("Resets in 2h 12m", "Resets in 5d 22h",
   * "Resets in 9d 20h", "Resets in < 1m") and absolute timestamps
   * ("Resets at 8:30 PM", "Resets Tuesday 4:00 AM", "Resets Jan 15, 4:00 PM").
   */
  function parseResetText(text, nowMs = Date.now()) {
    const cleaned = String(text || "").replace(/\s+/g, " ").trim();
    if (!/^resets?\b/i.test(cleaned)) return null;

    // 1. Relative countdown: "Resets in ..."
    const relMatch = cleaned.match(/^resets?\s+in\s+(.+)$/i);
    if (relMatch) {
      const body = relMatch[1].trim();

      if (/^(?:<\s*1\s*m(?:in(?:ute)?)?|less\s+than\s+(?:a|1)\s+min(?:ute)?|moments?|soon)$/i.test(body)) {
        const remainingMs = 30 * 1000;
        return {
          remainingMs,
          resetAtMs: nowMs + remainingMs,
          hasMinutes: true,
          isRelative: true,
        };
      }

      const tokenRe =
        /(\d+(?:\.\d+)?)\s*(w(?:eeks?|ks?)?|d(?:ays?)?|h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)\b/gi;
      let match;
      let totalMs = 0;
      let matchedAny = false;
      let hasMinutes = false;

      while ((match = tokenRe.exec(body)) !== null) {
        const value = Number(match[1]);
        const unit = match[2].toLowerCase();
        if (!Number.isFinite(value)) continue;
        matchedAny = true;

        if (unit.startsWith("w")) {
          totalMs += value * 7 * DAY_MS;
        } else if (unit.startsWith("d")) {
          totalMs += value * DAY_MS;
        } else if (unit.startsWith("h")) {
          totalMs += value * HOUR_MS;
        } else if (unit.startsWith("m")) {
          totalMs += value * MINUTE_MS;
          hasMinutes = true;
        } else if (unit.startsWith("s")) {
          totalMs += value * 1000;
          hasMinutes = true;
        }
      }

      if (matchedAny) {
        return {
          remainingMs: totalMs,
          resetAtMs: nowMs + totalMs,
          hasMinutes,
          isRelative: true,
        };
      }
    }

    // 2. Absolute month + day (+ optional weekday prefix & time):
    //    "Resets Jan 15, 4:00 PM" or "Resets Tue, Jan 15 at 4:00 PM"
    const monthDayMatch = cleaned.match(
      /^resets?\s+(?:on\s+)?(?:(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*,?\s+)?([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:(?:,|\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?$/i
    );
    if (monthDayMatch && Object.prototype.hasOwnProperty.call(MONTHS, monthDayMatch[1].toLowerCase())) {
      const monthIdx = MONTHS[monthDayMatch[1].toLowerCase()];
      const dayOfMonth = Number(monthDayMatch[2]);
      const clock = monthDayMatch[3]
        ? parseClockTime(monthDayMatch[3], monthDayMatch[4], monthDayMatch[5])
        : { hour: 0, minute: 0 };
      if (clock && dayOfMonth >= 1 && dayOfMonth <= 31) {
        const now = new Date(nowMs);
        let candidate = new Date(
          now.getFullYear(),
          monthIdx,
          dayOfMonth,
          clock.hour,
          clock.minute,
          0,
          0
        );
        if (candidate.getTime() <= nowMs) {
          candidate = new Date(
            now.getFullYear() + 1,
            monthIdx,
            dayOfMonth,
            clock.hour,
            clock.minute,
            0,
            0
          );
        }
        return {
          remainingMs: Math.max(0, candidate.getTime() - nowMs),
          resetAtMs: candidate.getTime(),
          hasMinutes: Boolean(monthDayMatch[3]),
          isRelative: false,
        };
      }
    }

    // 3. Absolute weekday + time: "Resets Tuesday 4:00 AM"
    const weekdayMatch = cleaned.match(
      /^resets?\s+(?:on\s+)?([a-z]+)(?:,|\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i
    );
    if (weekdayMatch && Object.prototype.hasOwnProperty.call(WEEKDAYS, weekdayMatch[1].toLowerCase())) {
      const targetDay = WEEKDAYS[weekdayMatch[1].toLowerCase()];
      const clock = parseClockTime(weekdayMatch[2], weekdayMatch[3], weekdayMatch[4]);
      if (clock) {
        const now = new Date(nowMs);
        const candidate = new Date(nowMs);
        const deltaDays = (targetDay - now.getDay() + 7) % 7;
        candidate.setDate(now.getDate() + deltaDays);
        candidate.setHours(clock.hour, clock.minute, 0, 0);
        if (candidate.getTime() <= nowMs) {
          candidate.setDate(candidate.getDate() + 7);
        }
        return {
          remainingMs: Math.max(0, candidate.getTime() - nowMs),
          resetAtMs: candidate.getTime(),
          hasMinutes: true,
          isRelative: false,
        };
      }
    }

    // 3b. "Resets today/tomorrow [at] 4:00 AM"
    const relDayMatch = cleaned.match(
      /^resets?\s+(today|tomorrow)(?:,|\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i
    );
    if (relDayMatch && (relDayMatch[4] || relDayMatch[3] != null)) {
      const clock = parseClockTime(relDayMatch[2], relDayMatch[3], relDayMatch[4]);
      if (clock) {
        const candidate = new Date(nowMs);
        if (relDayMatch[1].toLowerCase() === "tomorrow") {
          candidate.setDate(candidate.getDate() + 1);
        }
        candidate.setHours(clock.hour, clock.minute, 0, 0);
        if (candidate.getTime() <= nowMs) {
          candidate.setDate(candidate.getDate() + 1);
        }
        return {
          remainingMs: Math.max(0, candidate.getTime() - nowMs),
          resetAtMs: candidate.getTime(),
          hasMinutes: true,
          isRelative: false,
        };
      }
    }

    // 4. Absolute time only: "Resets at 8:30 PM"
    const timeOnlyMatch = cleaned.match(
      /^resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i
    );
    if (timeOnlyMatch && (timeOnlyMatch[3] || timeOnlyMatch[2] != null)) {
      const clock = parseClockTime(timeOnlyMatch[1], timeOnlyMatch[2], timeOnlyMatch[3]);
      if (clock) {
        const candidate = new Date(nowMs);
        candidate.setHours(clock.hour, clock.minute, 0, 0);
        if (candidate.getTime() <= nowMs) {
          candidate.setDate(candidate.getDate() + 1);
        }
        return {
          remainingMs: Math.max(0, candidate.getTime() - nowMs),
          resetAtMs: candidate.getTime(),
          hasMinutes: true,
          isRelative: false,
        };
      }
    }

    return null;
  }

  function formatCompactDuration(ms) {
    const safeMs = Math.max(0, ms);
    const totalMinutes = Math.round(safeMs / MINUTE_MS);
    if (totalMinutes < 1) return "< 1m";
    if (totalMinutes < 60) return `${totalMinutes}m`;

    const totalHours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (totalHours < 24) {
      return mins > 0 ? `${totalHours}h ${mins}m` : `${totalHours}h`;
    }

    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }

  function formatNowLabel(windowSpec, elapsedMs, totalDaysOverride) {
    if (windowSpec.unit === "days") {
      const totalDays = totalDaysOverride || windowSpec.totalDays;
      const elapsedDays = elapsedMs / DAY_MS;
      const currentDay = clamp(Math.floor(elapsedDays) + 1, 1, totalDays);
      return `Now: day ${currentDay} of ${totalDays}`;
    }

    const totalHours = windowSpec.totalHours;
    const totalMinutes = clamp(
      Math.round(elapsedMs / MINUTE_MS),
      0,
      totalHours * 60
    );
    const hrs = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;

    if (hrs > 0 && mins > 0) {
      return `Now: ${hrs} hr ${mins} min of ${totalHours} hr`;
    }
    if (hrs > 0) {
      return `Now: ${hrs} hr of ${totalHours} hr`;
    }
    return `Now: ${mins} min of ${totalHours} hr`;
  }

  function formatResetClockLabel(resetAtMs, nowMs, hasMinutes, locale) {
    const remainingMs = Math.max(0, resetAtMs - nowMs);
    const roundedMs = hasMinutes
      ? Math.round(resetAtMs / MINUTE_MS) * MINUTE_MS
      : Math.round(resetAtMs / HOUR_MS) * HOUR_MS;
    const date = new Date(roundedMs);
    const prefix = hasMinutes ? "" : "~";

    const timeOptions = hasMinutes
      ? { hour: "numeric", minute: "2-digit" }
      : { hour: "numeric" };

    if (remainingMs < 24 * HOUR_MS) {
      const formatted = new Intl.DateTimeFormat(locale, timeOptions).format(date);
      return `${prefix}${formatted}`;
    }

    if (remainingMs < 6.5 * DAY_MS) {
      const formatted = new Intl.DateTimeFormat(locale, {
        weekday: "short",
        ...timeOptions,
      }).format(date);
      return `${prefix}${formatted}`;
    }

    const formatted = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      ...timeOptions,
    }).format(date);
    return `${prefix}${formatted}`;
  }

  function formatSignedPercent(value) {
    const rounded = Math.round(value);
    if (rounded > 0) return `+${rounded}%`;
    return `${rounded}%`;
  }

  /**
   * Compute full pace, visual tier, and tooltip copy for a usage row.
   */
  function computePaceMetrics({
    windowSpec,
    usedPercent,
    remainingMs,
    nowMs = Date.now(),
    hasMinutes = true,
    isRelative = true,
    percentMode = "used",
    workdaysPerWeek = DEFAULT_WORKDAYS_PER_WEEK,
    locale,
  }) {
    // Handle 31-day billing cycles gracefully on Monthly rows
    let effectiveSpec = windowSpec;
    if (windowSpec.kind === "monthly" && remainingMs > 30 * DAY_MS) {
      effectiveSpec = {
        ...windowSpec,
        totalDays: 31,
        totalMs: 31 * DAY_MS,
      };
    }

    const totalMs = effectiveSpec.totalMs;
    const clampedRemainingMs = clamp(remainingMs, 0, totalMs);
    const resetAtMs = nowMs + clampedRemainingMs;
    const windowStartMs = resetAtMs - totalMs;

    const weekdayInfo = getActiveWeekdayInfo(workdaysPerWeek);
    const useWorkdayScaling =
      effectiveSpec.unit === "days" && weekdayInfo.count < 7;

    let paceTotalMs = totalMs;
    let paceElapsedMs = clamp(totalMs - clampedRemainingMs, 0, totalMs);
    let paceRemainingMs = clampedRemainingMs;
    let displayTotalDays = effectiveSpec.totalDays;
    let isOffDay = false;
    let scaleLabel = null;

    if (useWorkdayScaling) {
      const activeTotal = computeActiveMsBetween(
        windowStartMs,
        resetAtMs,
        weekdayInfo.days
      );
      if (activeTotal > 0) {
        paceTotalMs = activeTotal;
        paceElapsedMs = clamp(
          computeActiveMsBetween(windowStartMs, nowMs, weekdayInfo.days),
          0,
          activeTotal
        );
        paceRemainingMs = Math.max(0, activeTotal - paceElapsedMs);
        displayTotalDays = Math.max(1, Math.round(activeTotal / DAY_MS));
        isOffDay = !weekdayInfo.days.has(new Date(nowMs).getDay());
        scaleLabel = isOffDay
          ? `${weekdayInfo.label} · Off-day`
          : weekdayInfo.label;
      }
    }

    const elapsedMs = paceElapsedMs;
    const elapsedPercent = clamp((paceElapsedMs / paceTotalMs) * 100, 0, 100);
    const safeUsed = clamp(Number(usedPercent) || 0, 0, 100);
    const remainingQuotaPercent = clamp(
      Math.round((100 - safeUsed) * 10) / 10,
      0,
      100
    );

    const deltaPercent = safeUsed - elapsedPercent;
    const warmingUp = elapsedPercent < 2 || paceElapsedMs < MINUTE_MS;
    const paceRatio = warmingUp ? null : safeUsed / elapsedPercent;

    // Consistent usage-percentage color thresholds across all sites:
    // blue < 60%, orange 60% <= x < 90%, red >= 90%.
    let tier = "on-pace";
    if (safeUsed >= 90) {
      tier = "critical";
    } else if (safeUsed >= 60) {
      tier = "ahead";
    }

    let statusLabel = "On pace";
    if (safeUsed >= 100) {
      statusLabel = "Limit reached";
    } else if (safeUsed >= 90) {
      statusLabel = "Near limit";
    } else if (safeUsed === 0) {
      statusLabel = "No usage yet";
    } else if (!warmingUp && deltaPercent > 5) {
      statusLabel = "Ahead of pace";
    }

    const resetClockLabel = formatResetClockLabel(
      resetAtMs,
      nowMs,
      hasMinutes,
      locale
    );
    const nowLabel = formatNowLabel(
      effectiveSpec,
      paceElapsedMs,
      displayTotalDays
    );

    let paceText = isOffDay && warmingUp ? "Off-day · paused" : "Warming up";
    if (!warmingUp && paceRatio !== null) {
      const ratioStr =
        paceRatio >= 10 ? `${paceRatio.toFixed(0)}×` : `${paceRatio.toFixed(2).replace(/\.00$/, "")}×`;
      const diffLabel =
        Math.abs(Math.round(deltaPercent)) === 0
          ? "on pace"
          : deltaPercent > 0
            ? `${formatSignedPercent(deltaPercent)} ahead`
            : `${formatSignedPercent(deltaPercent)} buffer`;
      paceText = `${ratioStr} (${diffLabel})`;
    }

    let projectedText = isOffDay && warmingUp ? "Off-day · paused" : "Collecting pace…";
    if (safeUsed >= 100) {
      projectedText = "Limit reached";
    } else if (safeUsed <= 0) {
      projectedText = "0% by reset";
    } else if (!warmingUp && paceRatio !== null) {
      if (paceRatio <= 1) {
        const projectedEnd = clamp(Math.round(paceRatio * 100), 0, 100);
        projectedText = `~${projectedEnd}% by reset`;
      } else {
        const msToFull = paceElapsedMs * ((100 - safeUsed) / safeUsed);
        if (msToFull < paceRemainingMs) {
          const hitDuration = formatCompactDuration(msToFull);
          if (!useWorkdayScaling && msToFull < 24 * HOUR_MS) {
            const hitClock = formatResetClockLabel(
              nowMs + msToFull,
              nowMs,
              true,
              locale
            );
            projectedText = `Hits 100% in ~${hitDuration} (${hitClock})`;
          } else {
            projectedText = useWorkdayScaling
              ? `Hits 100% in ~${hitDuration} active`
              : `Hits 100% in ~${hitDuration}`;
          }
        } else {
          projectedText = "~100% right at reset";
        }
      }
    }

    const usedDisplay =
      Number.isInteger(safeUsed) ? `${safeUsed}%` : `${safeUsed.toFixed(1)}%`;
    const leftDisplay = Number.isInteger(remainingQuotaPercent)
      ? `${remainingQuotaPercent}%`
      : `${remainingQuotaPercent.toFixed(1)}%`;

    return {
      windowSpec: effectiveSpec,
      usedPercent: safeUsed,
      remainingQuotaPercent,
      elapsedMs,
      remainingMs: clampedRemainingMs,
      elapsedPercent,
      deltaPercent,
      paceRatio,
      tier,
      statusLabel,
      nowLabel,
      resetAtMs,
      resetClockLabel,
      resetSuffix: isRelative ? ` (${resetClockLabel})` : "",
      paceText,
      projectedText,
      usedDisplay,
      leftDisplay,
      usedPrefix: percentMode === "left" ? `${usedDisplay} used · ` : "",
      workdaysPerWeek: weekdayInfo.count,
      scaleLabel,
      isOffDay,
    };
  }

  const api = {
    MINUTE_MS,
    HOUR_MS,
    DAY_MS,
    DEFAULT_WORKDAYS_PER_WEEK,
    normalizeWorkdaysPerWeek,
    getActiveWeekdayInfo,
    computeActiveMsBetween,
    detectWindowSpec,
    detectWindowFromNowText,
    parsePercentText,
    parseResetText,
    formatCompactDuration,
    formatNowLabel,
    formatResetClockLabel,
    computePaceMetrics,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.DtpUsagePaceMath = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
