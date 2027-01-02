import { createCossSwitchField, setCossSwitchChecked } from "./lib/cossSwitch.js";
import {
  getUsagePaceBarsEnabled,
  setUsagePaceBarsEnabled,
} from "./lib/usagePaceBarsRegistration.js";

/**
 * Settings panel for Claude-style usage pace bars on ChatGPT and OpenCode Go.
 * Works in the popup Settings stack and new-tab settings sections.
 */
export function createUsagePaceBarsSettingsPanel({ ids = {}, setStatus } = {}) {
  const enableId = ids.enabled || "usagePaceBarsEnabled";

  const panel = document.createElement("section");
  panel.className = "settings-section-panel";

  const heading = document.createElement("h3");
  heading.className = "settings-section-heading";
  heading.textContent = "Usage Pace Bars";

  const { field, control, setDisabled } = createCossSwitchField({
    id: enableId,
    label: "Show Claude-style pace markers on ChatGPT & OpenCode Go",
    description:
      "Adds the vertical Now line, elapsed time label, pace-aware bar colors, exact reset clock time, and pace tooltips to ChatGPT and OpenCode Go usage limits (on by default).",
    async onChange(enabled) {
      setDisabled(true);
      try {
        await setUsagePaceBarsEnabled(enabled);
        setStatus?.(
          enabled
            ? "Usage pace bars enabled."
            : "Usage pace bars disabled."
        );
      } catch (error) {
        const stored = await getUsagePaceBarsEnabled().catch(() => !enabled);
        setCossSwitchChecked(control, stored);
        setStatus?.(error?.message || String(error), true);
      } finally {
        setDisabled(false);
      }
    },
  });

  setDisabled(true);
  getUsagePaceBarsEnabled()
    .then((enabled) => {
      setCossSwitchChecked(control, enabled);
      setDisabled(false);
    })
    .catch((error) => {
      setCossSwitchChecked(control, true);
      setDisabled(false);
      setStatus?.(error?.message || String(error), true);
    });

  panel.append(heading, field);
  panel.cleanup = () => {};
  return panel;
}

export function mountUsagePaceBarsSettingsPanel(container, { setStatus }) {
  const panel = createUsagePaceBarsSettingsPanel({
    ids: {
      enabled: "newtabUsagePaceBarsEnabled",
    },
    setStatus,
  });
  container.appendChild(panel);
  return () => {
    panel.cleanup?.();
  };
}
