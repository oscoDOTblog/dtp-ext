// Emote catalogs for Twitch chat: 7TV, BetterTTV, and FrankerFaceZ.
//
// Name-slot resolution — a whitespace-separated chat token maps to exactly
// one emote image, and many emotes can claim the same name. Sources merge
// with a documented precedence:
//
//   1. Twitch's own rendering always wins. Twitch replaces native emote
//      tokens with images before the text reaches us, so native names are
//      never claimed here; the picker additionally hides 7TV/BTTV/FFZ
//      emotes whose name Twitch was seen rendering natively (learned from
//      live chat by the content script).
//   2. Channel scope beats global scope — the streamer's set is what their
//      community types.
//   3. Within a scope: 7TV > BetterTTV > FFZ.
//   4. First occurrence wins; a source must never emit duplicate names
//      anyway, so this is a safety net.
//
// The catalog therefore holds one entry per name, and the picker shows
// exactly what will render — what you see is what you get.
const API_7TV = "https://api.7tv.app/v3";
const API_BTTV = "https://api.betterttv.net/3/cached";
const API_FFZ = "https://api.frankerfacez.com/v1";

const SEVEN_TV = "7TV";
const BTTV = "BetterTTV";
const FFZ = "FFZ";

const CACHE_DURATION_MS = 5 * 60 * 1000;
const CACHE_LIMIT = 64;
const NAME_RE = /^\S{1,100}$/;
const cache = new Map();

async function getJson(url) {
  const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function cached(key, load) {
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.result;
  const result = load();
  // Bound the cache even if viewers switch through many channels.
  cache.delete(key);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, { expiresAt: Date.now() + CACHE_DURATION_MS, result });
  result.catch(() => {
    if (cache.get(key)?.result === result) cache.delete(key);
  });
  return result;
}

// 7TV emotes: 2x.webp is the render size; static_name is the reduced-motion
// variant. 7TV uses the low bit of the active emote flags for zero-width
// overlays.
function normalize7tv(emotes, scope) {
  if (!Array.isArray(emotes)) throw new Error("7TV returned an invalid emote set.");
  return emotes.flatMap((emote) => {
    const { id, name, data, flags } = emote ?? {};
    if (typeof id !== "string" || !/^(?:[a-f0-9]{24}|[0-9A-Z]{26})$/i.test(id) ||
        typeof name !== "string" || !NAME_RE.test(name)) {
      return [];
    }
    const files = data?.host?.files;
    const preview = Array.isArray(files) && files.find((file) => file?.name === "2x.webp");
    if (!preview) return [];
    const base = `https://cdn.7tv.app/emote/${id}/`;
    const staticFile = preview.static_name === "2x_static.webp" ? preview.static_name : preview.name;
    return [{
      name,
      scope,
      source: SEVEN_TV,
      imageUrl: base + staticFile,
      animatedUrl: base + preview.name,
      overlay: (flags & 1) !== 0,
    }];
  });
}

// BetterTTV: `code` is the typeable name; animated emotes render as webp
// with a real static png fallback, and modifier emotes are zero-width.
function normalizeBttv(emotes, scope) {
  if (!Array.isArray(emotes)) return [];
  return emotes.flatMap((emote) => {
    const { id, code, imageType, animated, modifier } = emote ?? {};
    if (typeof id !== "string" || !/^[0-9a-f]{24}$/.test(id) ||
        typeof code !== "string" || !NAME_RE.test(code)) {
      return [];
    }
    const base = `https://cdn.betterttv.net/emote/${id}/2x`;
    const isAnimated = animated === true || imageType === "gif";
    return [{
      name: code,
      scope,
      source: BTTV,
      imageUrl: isAnimated ? `${base}.png` : base,
      animatedUrl: isAnimated ? `${base}.webp` : base,
      overlay: modifier === true,
    }];
  });
}

// FrankerFaceZ: urls have no file extension (the CDN content-negotiates);
// modifier emotes are zero-width.
function normalizeFfz(sets, scope) {
  return sets.flatMap((set) => Array.isArray(set?.emoticons) ? set.emoticons : []).flatMap((emote) => {
    const { id, name, urls, modifier } = emote ?? {};
    if (!Number.isSafeInteger(id) || typeof name !== "string" || !NAME_RE.test(name)) {
      return [];
    }
    const url = urls?.["2"] ?? urls?.["1"] ?? urls?.["4"];
    if (typeof url !== "string" || !/^(?:https?:)?\/\//.test(url)) return [];
    return [{
      name,
      scope,
      source: FFZ,
      imageUrl: url,
      animatedUrl: url,
      overlay: modifier === true,
    }];
  });
}

const load7tvGlobal = () => getJson(`${API_7TV}/emote-sets/global`)
  .then((set) => normalize7tv(set?.emotes, "Global"));
const load7tvChannel = (id) => getJson(`${API_7TV}/users/twitch/${id}`)
  .then((payload) => payload?.emote_set ? normalize7tv(payload.emote_set.emotes, "Channel") : []);
const loadBttvGlobal = () => getJson(`${API_BTTV}/emotes/global`)
  .then((emotes) => normalizeBttv(emotes, "Global"));
const loadBttvChannel = (id) => getJson(`${API_BTTV}/users/twitch/${id}`)
  .then((payload) => payload
    ? normalizeBttv([...payload.channelEmotes ?? [], ...payload.sharedEmotes ?? []], "Channel")
    : []);
const loadFfzGlobal = () => getJson(`${API_FFZ}/set/global`)
  .then((payload) => {
    const sets = Array.isArray(payload?.default_sets)
      ? payload.default_sets.map((id) => payload?.sets?.[id]).filter(Boolean)
      : [];
    return normalizeFfz(sets, "Global");
  });
const loadFfzChannel = (id) => getJson(`${API_FFZ}/room/id/${id}`)
  .then((payload) => {
    const set = payload?.room?.set != null ? payload?.sets?.[payload.room.set] : null;
    return set ? normalizeFfz([set], "Channel") : [];
  });

// Precedence order from the header comment: channel scope first (7TV, BTTV,
// FFZ), then global scope in the same source order.
const GLOBAL_LOADERS = [
  ["7tv:global", load7tvGlobal],
  ["bttv:global", loadBttvGlobal],
  ["ffz:global", loadFfzGlobal],
];

// This runs in the Twitch frame's MAIN world. The chat room already has the
// public channel ID in its React props, so no Twitch login is needed.
async function readTwitchChannelId() {
  const pathname = location.pathname;
  const [, route, subroute] = pathname.toLowerCase().split("/");
  const login = route === "popout" || route === "embed" ? subroute : route;
  if (!login) return null;

  // The composer can mount before Twitch finishes setting the channel props.
  for (let attempt = 0; attempt < 6 && location.pathname === pathname; attempt += 1) {
    const nodes = [
      document.querySelector('[data-a-target="chat-input"]'),
      document.querySelector(".chat-room__content"),
    ];
    for (const node of nodes) {
      const fiberKey = node && Object.keys(node).find((key) => key.startsWith("__reactFiber$"));
      for (let fiber = node?.[fiberKey]; fiber; fiber = fiber.return) {
        const { channelID, channelLogin } = fiber.memoizedProps ?? {};
        if (typeof channelLogin === "string" && channelLogin.toLowerCase() === login &&
            /^\d{1,20}$/.test(channelID)) return String(channelID);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return null;
}

// Keep fulfilled results only; rejections surface through `partial`.
function mergeSettled(settled) {
  return settled.flatMap((entry) => entry.status === "fulfilled" ? entry.value : []);
}

export async function getTwitchEmoteCatalog(sender) {
  if (sender.tab?.id == null || !/^https:\/\/(?:www\.)?twitch\.tv\//.test(sender.url ?? "")) {
    throw new Error("Emotes are available in Twitch chat.");
  }

  const globalSettled = await Promise.allSettled(
    GLOBAL_LOADERS.map(([key, load]) => cached(key, load)),
  );
  const channelIdResult = await chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] },
    world: "MAIN",
    func: readTwitchChannelId,
  }).then(([frame]) => frame?.result).catch(() => null);
  const channelId = typeof channelIdResult === "string" && /^\d{1,20}$/.test(channelIdResult)
    ? channelIdResult : null;

  const channelSettled = channelId ? await Promise.allSettled([
    cached(`7tv:${channelId}`, () => load7tvChannel(channelId)),
    cached(`bttv:${channelId}`, () => loadBttvChannel(channelId)),
    cached(`ffz:${channelId}`, () => loadFfzChannel(channelId)),
  ]) : [];

  // Channel first so first-wins dedupe gives channel scope precedence.
  const byName = new Map();
  for (const emote of [...mergeSettled(channelSettled), ...mergeSettled(globalSettled)]) {
    if (!byName.has(emote.name)) byName.set(emote.name, emote);
  }
  const emotes = [...byName.values()];

  const rejected = globalSettled.filter((entry) => entry.status === "rejected").length +
    channelSettled.filter((entry) => entry.status === "rejected").length;
  const attempted = globalSettled.length + channelSettled.length;
  if (!emotes.length && rejected === attempted) {
    throw new Error("Couldn’t load emotes. Reopen the picker to retry.");
  }
  return { emotes, partial: rejected > 0 };
}
