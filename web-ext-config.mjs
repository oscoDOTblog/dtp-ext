// Config for Mozilla's web-ext CLI (Firefox run/lint/build/sign).
// Usage: npx web-ext run | lint | build | sign — see README "Firefox".
export default {
  ignoreFiles: [
    ".agents",
    ".github",
    "updates-branch",
    ".cursorrules",
    "docs",
    "web-ext-artifacts",
    "web-ext-config.mjs",
    "assets/*-old.png",
    "assets/buildspace-logo.png",
    "**/.DS_Store",
  ],
};
