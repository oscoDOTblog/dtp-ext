const STORAGE_KEY = "twitchAdBlockEnabled";

export async function getTwitchAdBlockEnabled() {
  const items = await chrome.storage.local.get({ [STORAGE_KEY]: false });
  return items[STORAGE_KEY] === true;
}

export function setTwitchAdBlockEnabled(enabled) {
  return chrome.storage.local.set({ [STORAGE_KEY]: enabled });
}
