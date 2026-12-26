---
name: sao-motion-lab-web
description: "Style existing or new websites with the Aincrad Motion Lab / Link Start visual style: near-black and warm-ivory themes, restrained amber accents, bold mixed-case titles, small monospace HUD labels, and subtle technical details. Use for requests to recreate the Motion Lab look or apply its palette, typography, or responsive layout."
---

# Aincrad Motion Lab for Web

Apply the look of [Link Start](https://github.com/oscoDOTblog/atos-to-web/tree/68f8520d161f11daeaf1776b852637877e980745b4831cbdbd366d86325a4626) to the host site's existing content and controls. Use the [bundled CSS tokens](assets/motion-lab-tokens.css) for both color schemes.

## Visual signature

- **Quiet, layered surfaces.** Use near-black for the dark page and warm ivory for the light page. Set panels and controls off with one step in tone, fine borders, and small 4–8px radii. Leave room for the content to dominate; avoid heavy shadows and bright outlines on every element.
- **Amber has a job.** Use it for the small brand mark, a heading accent, primary actions, selection, and visible focus. Use the tinted amber surface and border for selected controls. Keep secondary metadata muted and use a deeper amber for text and icons in light mode. Keep any illustrative colors in the content separate from the interface palette.
- **Pair bold titles with small mono labels.** Use Space Grotesk for the compact, mixed-case headings and regular copy. For a landing-page hero, start with `clamp(54px, 6vw, 87px)`, weight 700, tight tracking around `-.074em`, and an amber period or similarly small accent. Use IBM Plex Mono at roughly 10–11px with spaced uppercase for short eyebrow labels and metadata, with tabular numerals when values need to align. Keep longer copy in the sans face. Self-host the fonts if available; the tokens include system fallbacks.
- **Use understated technical details.** A small wireframe SVG diamond, stacked wordmark, short rule before an eyebrow, or tiny status dot is enough. Keep dividers subtle and reserve glow for a small status accent. If you show status, pair color with a text label.

## Apply it to a page

1. Align the header and main content to the same centered column. `1184px` max width and about `48px` desktop / `18px` phone gutters are good starting points for a landing page.
2. Use a slim masthead with a wordmark at left and existing utilities at right. Separate it from the page with a fine rule. In a hero, put a small study or category label above the title and a muted sentence below. Put any existing secondary controls beside the hero on desktop and below it on small screens.
3. Style the host's controls with the existing hierarchy: quiet neutral base, amber-tinted hover or selected state, visible keyboard focus. Use small restrained corners and keep touch targets comfortably sized. Verify the layout in both themes and at phone widths, with long labels and keyboard focus.

## Optional pattern: Project-file cards

For a game lineup or project showcase, use the [project-file card recipe](references/project-file-cards.md) and its optional [component CSS](assets/project-file-cards.css). The pattern pairs numbered, gridded artwork with a quiet title and status panel. Use it when the page needs a collection of projects; the base style works without it.

## Light and dark

Import the token sheet and bind its roles to the host primitives. A minimal root setup:

```css
:root {
  color-scheme: var(--sao-motion-scheme);
  background: var(--sao-motion-background);
  color: var(--sao-motion-text);
  font-family: var(--sao-motion-font-display);
}
```

Use the host's existing theme preference if it has one. For a new theme switch, start in dark to match Link Start. Use a sun/moon button with an accessible action label such as “Switch to light mode.” Set root `data-theme="light"` for the light palette. Persist explicit choices locally and apply them before first paint when practical. The button should still work if storage is unavailable. Change surfaces, text, borders, and control states together; leave the colors of images and artwork alone.
