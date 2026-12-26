import { createCossSwitchField, setCossSwitchChecked } from "./lib/cossSwitch.js";
import {
  getYoutubeWatchPlaylistEnabled,
  setYoutubeWatchPlaylistEnabled,
} from "./lib/youtubeWatchPlaylistRegistration.js";

export function createYoutubeWatchPlaylistSettingsPanel({ id, setStatus }) {
  const panel = document.createElement("section");
  panel.className = "settings-section-panel";

  const { field, control, setDisabled } = createCossSwitchField({
    id,
    label: "Custom YouTube playlist panel",
    description: "Adds Reverse order on YouTube watch pages (on by default). On Android, use Request desktop site on the YouTube tab. Refresh open YouTube tabs after changing this setting.",
    async onChange(enabled) {
      setDisabled(true);
      try {
        await setYoutubeWatchPlaylistEnabled(enabled);
        setStatus?.("Refresh open YouTube tabs to apply the change.");
      } catch (error) {
        const stored = await getYoutubeWatchPlaylistEnabled().catch(() => !enabled);
        setCossSwitchChecked(control, stored);
        setStatus?.(error?.message || String(error), true);
      } finally {
        setDisabled(false);
      }
    },
  });

  setDisabled(true);
  getYoutubeWatchPlaylistEnabled()
    .then((enabled) => {
      setCossSwitchChecked(control, enabled);
      setDisabled(false);
    })
    .catch((error) => setStatus?.(error?.message || String(error), true));

  panel.append(field);
  return panel;
}
