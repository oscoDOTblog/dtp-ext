import { getVideodlCookieSettings } from "./videodlCookieSettings.js";
import { assertVideodlApiUrl, videodlAuthHeaders } from "./videodlCookieSync.js";

export const TWITCH_VIDEO_CATALOG_KEY = "twitchVideoCatalogState";
export const TWITCH_VIDEO_CATALOG_ALARM = "dtp-twitch-video-catalog-refresh";
export const DEFAULT_TWITCH_VIDEO_CHANNEL = "https://www.youtube.com/@SummerDanceForever";
const REFRESH_TIMEOUT_MS = 4 * 60 * 1000;
const ENDPOINT = "/youtube/catalog";
const CATALOG_DURATION_LIMIT = 5 * 60;

let pending = Promise.resolve();

function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

export async function getTwitchVideoCatalogState() {
  const settings = await chrome.storage.local.get(TWITCH_VIDEO_CATALOG_KEY);
  return settings[TWITCH_VIDEO_CATALOG_KEY] ?? { catalog: null, refresh: null, error: null };
}

/**
 * Random video long enough to cover a break, starting before its end.
 * Returns null when there's no catalog yet or nothing fits.
 * @param {{seconds?: number}} [breakOptions]
 * @returns {Promise<{id: string, durationSeconds: number, startSeconds: number}|null>}
 */
export async function pickTwitchVideoForBreak({ seconds: breakSeconds } = {}) {
  const { catalog } = await getTwitchVideoCatalogState();
  const entries = catalog?.entries;
  if (!entries?.length) return null;
  const margin = 20;
  const limit = Math.min(
    Math.max(Math.round(breakSeconds ?? 0), 30),
    CATALOG_DURATION_LIMIT - margin,
  );
  const candidates = [];
  for (const entry of entries) {
    const durationSeconds = Number(entry?.durationSeconds);
    if (Number.isSafeInteger(durationSeconds) &&
        durationSeconds > 0 && durationSeconds <= CATALOG_DURATION_LIMIT &&
        durationSeconds + margin >= limit) {
      candidates.push({ id: entry.id, durationSeconds });
    }
  }
  if (!candidates.length) return null;
  const video = candidates[crypto.getRandomValues(new Uint32Array(1))[0] % candidates.length];
  // With no reliable countdown, start before the end of a longer video.
  const maxStart = Math.max(0, video.durationSeconds - Math.max(limit, margin));
  const startSeconds = Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * (maxStart + 1));
  return { ...video, startSeconds };
}

async function saveState(state) {
  await chrome.storage.local.set({ [TWITCH_VIDEO_CATALOG_KEY]: state });
  return state;
}

async function requestVideoDL(origin, path, { headers, ...options } = {}) {
  const { videodlPassword } = await getVideodlCookieSettings();
  const response = await fetch(`${origin}${path}`, {
    ...options,
    headers: { ...headers, ...videodlAuthHeaders(videodlPassword) },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  return { response, data: await response.json().catch(() => null) };
}

function scheduleRefreshCheck() {
  return chrome.alarms.create(TWITCH_VIDEO_CATALOG_ALARM, {
    delayInMinutes: 0.5,
    periodInMinutes: 0.5,
  });
}

export function startTwitchVideoCatalogRefresh(channelUrl) {
  return enqueue(async () => {
    const state = await getTwitchVideoCatalogState();
    if (state.refresh) return state;
    if (typeof channelUrl !== "string" || !channelUrl.trim() || channelUrl.length > 512) {
      throw new Error("Enter a YouTube channel URL.");
    }
    const settings = await getVideodlCookieSettings();
    const origin = assertVideodlApiUrl(settings.videodlCookieApiUrl);
    const { response, data } = await requestVideoDL(origin, ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel_url: channelUrl.trim() }),
    }).catch(() => {
      throw new Error(`Could not reach VideoDL at ${origin}. Start it and try again.`);
    });

    if (response.status === 401) {
      throw new Error("VideoDL needs its site password. Enter it in the VideoDL Cookies tool.");
    }
    if (response.status === 404) {
      throw new Error("Update your VideoDL server to a version with catalog support.");
    }
    if (!response.ok) {
      throw new Error(typeof data?.detail === "string" ? data.detail : "VideoDL couldn’t start the refresh.");
    }
    if (typeof data?.jobId !== "string" || !/^[a-f0-9]{32}$/.test(data.jobId) ||
        typeof data.channelUrl !== "string") {
      throw new Error("VideoDL returned an invalid catalog job.");
    }

    await scheduleRefreshCheck();
    return saveState({
      ...state,
      error: null,
      refresh: { origin, jobId: data.jobId, channelUrl: data.channelUrl, startedAt: Date.now() },
    });
  });
}

async function finishRefresh(state, error, catalog = state.catalog) {
  const saved = await saveState({ catalog, refresh: null, error });
  await chrome.alarms.clear(TWITCH_VIDEO_CATALOG_ALARM);
  return saved;
}

export function checkTwitchVideoCatalogRefresh() {
  return enqueue(async () => {
    const state = await getTwitchVideoCatalogState();
    const refresh = state.refresh;
    if (!refresh) {
      await chrome.alarms.clear(TWITCH_VIDEO_CATALOG_ALARM);
      return state;
    }
    if (Date.now() - refresh.startedAt > REFRESH_TIMEOUT_MS) {
      return finishRefresh(state, "The catalog refresh timed out. Try again.");
    }

    const origin = assertVideodlApiUrl(refresh.origin);
    const result = await requestVideoDL(origin, `${ENDPOINT}/${encodeURIComponent(refresh.jobId)}`)
      .catch(() => null);
    // A brief interruption shouldn't discard a job that is still running.
    if (!result || result.response.status >= 500) return state;

    const { response, data } = result;
    if (!response.ok || data?.status === "failed") {
      const detail = data?.error ?? data?.detail;
      return finishRefresh(state, typeof detail === "string" ? detail : "VideoDL couldn’t finish the refresh.");
    }
    if (data?.status === "running") return state;
    if (data?.status !== "completed" || !Array.isArray(data.entries) || !data.entries.length ||
        !data.entries.every((video) => typeof video?.id === "string" &&
          /^[\w-]{11}$/.test(video.id) && Number.isSafeInteger(video.durationSeconds) &&
          video.durationSeconds > 0)) {
      return finishRefresh(state, "VideoDL returned an invalid video catalog.");
    }

    const catalog = {
      channelUrl: refresh.channelUrl,
      refreshedAt: Date.now(),
      entries: data.entries.map(({ id, durationSeconds }) => ({ id, durationSeconds })),
    };
    try {
      await saveState({ catalog, refresh: null, error: null });
    } catch {
      return finishRefresh(state, "Couldn’t save the catalog in browser storage.");
    }
    await chrome.alarms.clear(TWITCH_VIDEO_CATALOG_ALARM);
  });
}

export async function resumeTwitchVideoCatalogRefresh() {
  const state = await getTwitchVideoCatalogState();
  if (state.refresh) {
    await scheduleRefreshCheck();
    await checkTwitchVideoCatalogRefresh();
  }
}
