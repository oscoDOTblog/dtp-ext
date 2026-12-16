import { TOOLS } from "./toolSettings.js";

/* SAO menu icons (sao-menu-icons skill): dark-theme badge SVGs, one file per
   state. The tool list uses the idle state; an open tool's panel header uses
   the selected state. */
export const TOOL_ICONS = {
  [TOOLS.SETTINGS]: "gear",
  [TOOLS.EMOJIS]: "smile",
  [TOOLS.YOUTUBE_PLAYLIST]: "play",
  [TOOLS.VIDEO_DOWNLOADER]: "download",
  [TOOLS.CLOUDFLARE_DOCKER]: "cube",
  [TOOLS.CURRENCY_CONVERTER]: "exchange",
  [TOOLS.POINTS_CONVERTER]: "coins",
  [TOOLS.COPY_SECTION]: "copy",
  [TOOLS.FORM_INJECT]: "form",
  [TOOLS.TWITCH_AD_BLOCK]: "shield",
  [TOOLS.APPLY_COPILOT]: "spark",
  [TOOLS.VIDEODL_COOKIES]: "key",
  [TOOLS.BANDCAMP_STREAMER]: "music",
  [TOOLS.COLORS]: "palette",
};

const DEFAULT_ICON = "gem";

export function getToolIconPath(toolId, state = "idle") {
  const name = TOOL_ICONS[toolId] ?? DEFAULT_ICON;
  return `assets/icons/dark/${name}-${state}.svg`;
}
