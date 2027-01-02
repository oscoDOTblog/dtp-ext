import {
  createCossField,
  createCossFieldDescription,
  createCossFieldGroup,
  createCossFieldLabel,
  setCossFieldDisabled,
} from "./lib/cossField.js";
import { createCossSwitchField, setCossSwitchChecked } from "./lib/cossSwitch.js";
import { createCossToggleGroup } from "./lib/cossToggleGroup.js";
import {
  DEFAULT_USAGE_PACE_WORKDAYS,
  USAGE_PACE_WORKDAYS_OPTIONS,
  getUsagePaceBarsEnabled,
  getUsagePaceWorkdaysPerWeek,
  setUsagePaceBarsEnabled,
  setUsagePaceWorkdaysPerWeek,
} from "./lib/usagePaceBarsRegistration.js";

/**
 * Settings panel for Claude-style usage pace bars on ChatGPT and OpenCode Go.
 * Works in the popup Settings stack and new-tab settings sections.
 */
export function createUsagePaceBarsSettingsPanel({ ids = {}, setStatus } = {}) {
  const enableId = ids.enabled || "usagePaceBarsEnabled";
  const workdaysId = ids.workdays || "usagePaceWorkdaysPerWeek";

  const panel = document.createElement("section");
  panel.className = "settings-section-panel";

  const heading = document.createElement("h3");
  heading.className = "settings-section-heading";
  heading.textContent = "Usage Pace Bars";

  const fields = createCossFieldGroup();

  let currentEnabled = true;

  const workdaysField = createCossField();
  const workdaysLabel = createCossFieldLabel({
    text: "Active days per week",
    id: `${workdaysId}-label`,
  });
  const workdaysGroup = createCossToggleGroup({
    items: USAGE_PACE_WORKDAYS_OPTIONS,
    value: String(DEFAULT_USAGE_PACE_WORKDAYS),
    ariaLabel: "Active days per week",
    async onChange(value) {
      try {
        const saved = await setUsagePaceWorkdaysPerWeek(Number(value));
        setStatus?.(
          saved === 7
            ? "Pace scale set to all 7 calendar days."
            : `Pace scale set to ${saved} active days per week.`
        );
      } catch (error) {
        const stored = await getUsagePaceWorkdaysPerWeek().catch(
          () => DEFAULT_USAGE_PACE_WORKDAYS
        );
        workdaysGroup.setValue(String(stored));
        setStatus?.(error?.message || String(error), true);
      }
    },
  });
  workdaysGroup.element.setAttribute("aria-labelledby", workdaysLabel.id);
  workdaysField.append(
    workdaysLabel,
    workdaysGroup.element,
    createCossFieldDescription({
      text: "Scales weekly and monthly pace markers to your workweek (5d = Mon–Fri, skipping weekends; 7d = all days). Applies to open tabs immediately.",
    })
  );

  function syncDependentControls() {
    const disabled = !currentEnabled;
    setCossFieldDisabled(workdaysField, disabled);
    workdaysGroup.setDisabled(disabled);
  }

  const { field: enableField, control, setDisabled } = createCossSwitchField({
    id: enableId,
    label: "Show pace markers on ChatGPT, OpenCode Go & Claude",
    description:
      "Adds the vertical Now line, elapsed time label, color-coded bars (<60% blue, 60–89% orange, 90%+ red), exact reset clock time, and pace tooltips to ChatGPT, OpenCode Go, and Claude weekly usage limits (on by default).",
    async onChange(enabled) {
      setDisabled(true);
      try {
        await setUsagePaceBarsEnabled(enabled);
        currentEnabled = enabled;
        syncDependentControls();
        setStatus?.(
          enabled
            ? "Usage pace bars enabled."
            : "Usage pace bars disabled."
        );
      } catch (error) {
        const stored = await getUsagePaceBarsEnabled().catch(() => !enabled);
        currentEnabled = stored;
        setCossSwitchChecked(control, stored);
        syncDependentControls();
        setStatus?.(error?.message || String(error), true);
      } finally {
        setDisabled(false);
      }
    },
  });

  setDisabled(true);
  workdaysGroup.setDisabled(true);

  Promise.all([getUsagePaceBarsEnabled(), getUsagePaceWorkdaysPerWeek()])
    .then(([enabled, workdays]) => {
      currentEnabled = enabled;
      setCossSwitchChecked(control, enabled);
      workdaysGroup.setValue(String(workdays));
      setDisabled(false);
      syncDependentControls();
    })
    .catch((error) => {
      currentEnabled = true;
      setCossSwitchChecked(control, true);
      workdaysGroup.setValue(String(DEFAULT_USAGE_PACE_WORKDAYS));
      setDisabled(false);
      syncDependentControls();
      setStatus?.(error?.message || String(error), true);
    });

  fields.append(enableField, workdaysField);
  panel.append(heading, fields);
  panel.cleanup = () => {};
  return panel;
}

export function mountUsagePaceBarsSettingsPanel(container, { setStatus }) {
  const panel = createUsagePaceBarsSettingsPanel({
    ids: {
      enabled: "newtabUsagePaceBarsEnabled",
      workdays: "newtabUsagePaceWorkdaysPerWeek",
    },
    setStatus,
  });
  container.appendChild(panel);
  return () => {
    panel.cleanup?.();
  };
}
