import { extractFromActiveTab } from "./lib/copySectionClient.js";
import { createCossButton } from "./lib/cossButton.js";
import { createCopySectionSettingsPanel } from "./copySectionSettingsPanel.js";

const PREVIEW_LIMIT = 600;

const STRATEGY_LABELS = {
  semantic: "Matched a semantic content element",
  density: "Detected by text density",
  clicked: "Section under the last right-click",
  page: "Whole page",
};

export function mountCopySectionTool(container, { showToast }) {
  const panel = document.createElement("div");
  panel.className = "tool-form-panel";

  const desc = document.createElement("p");
  desc.className = "tool-form-desc";
  desc.textContent =
    "Grabs readable text from the active tab, skipping nav, sidebars, and footers. Pages also get a floating copy button and a dtp-ext right-click menu. Settings are below.";

  const actions = document.createElement("div");
  actions.className = "tool-actions-row";

  const mainBtn = createCossButton({
    text: "Copy main content",
    variant: "default",
    size: "sm",
  });

  const pageBtn = createCossButton({
    text: "Copy whole page",
    variant: "outline",
    size: "sm",
  });

  actions.append(mainBtn, pageBtn);

  const statusEl = document.createElement("p");
  statusEl.className = "tool-form-desc copy-section-status";
  statusEl.hidden = true;

  const preview = document.createElement("pre");
  preview.className = "tool-output copy-section-preview";
  preview.hidden = true;

  const settingsPanel = createCopySectionSettingsPanel({
    ids: {
      enabled: "toolCopySectionEnabled",
      button: "toolCopySectionButton",
      format: "toolCopySectionFormat",
      corner: "toolCopySectionCorner",
    },
    setStatus: showToast,
  });

  panel.append(desc, actions, statusEl, preview, settingsPanel);
  container.appendChild(panel);

  let isRunning = false;

  function setBusy(busy) {
    isRunning = busy;
    mainBtn.disabled = busy;
    pageBtn.disabled = busy;
  }

  function renderResult(result) {
    statusEl.hidden = false;
    const strategy = STRATEGY_LABELS[result.strategy] || "Detected content";
    statusEl.textContent = `${strategy} — ${result.chars.toLocaleString()} characters copied.`;

    preview.hidden = false;
    preview.textContent =
      result.text.length > PREVIEW_LIMIT
        ? `${result.text.slice(0, PREVIEW_LIMIT)}…`
        : result.text;
  }

  async function copy(mode) {
    if (isRunning) {
      return;
    }

    setBusy(true);
    statusEl.hidden = true;
    preview.hidden = true;

    try {
      const result = await extractFromActiveTab({
        mode,
        format: formatGroup.getValue(),
      });
      await navigator.clipboard.writeText(result.text);
      renderResult(result);
      showToast(`Copied ${result.chars.toLocaleString()} characters.`);
    } catch (err) {
      showToast(err?.message || "Could not copy from this page.", true);
    } finally {
      setBusy(false);
    }
  }

  function onMainClick() {
    copy("main");
  }

  function onPageClick() {
    copy("page");
  }

  mainBtn.addEventListener("click", onMainClick);
  pageBtn.addEventListener("click", onPageClick);

  return () => {
    mainBtn.removeEventListener("click", onMainClick);
    pageBtn.removeEventListener("click", onPageClick);
    settingsPanel.cleanup?.();
  };
}
