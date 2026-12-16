---
name: sao-menu-icons
description: "Create SVG icons in the Sword Art Online menu style: flat two-tone glyphs on round badges, in amber selected, pale idle, light, and charcoal dark states, plus blue confirm and crimson cancel buttons, with light and dark page themes. Use when asked for SAO-style icons, an icon for an SAO or Aincrad menu, or a new glyph that matches this set."
---

# SAO Menu Icons

Draw each icon once as a colorless glyph. The [build script](scripts/build-icons.mjs) puts it on a badge and colors it for every state, so the whole set stays consistent.

![Starter set in every state](assets/preview.svg)

Draw original glyphs. Use reference images for style only: don't trace or extract icons from fan packs, games, or the anime, and don't draw its logos or characters.

## Workflow

1. **Check the starter set.** `assets/glyphs/` has bell, book, calendar, camera, check, chest, clock, cross, crown, cube, flame, gem, headset, heart, home, key, lock, mic, monitor, music, potion, server, shield, tower, and trophy.
2. **Draw what's missing** as `<name>.svg` in a glyph folder in the user's project, following the rules below. Open two or three starter glyphs first to match their weight.
3. **Validate and preview.** Fix everything `--check` reports, then look at the sheet:

   ```sh
   node <skill>/scripts/build-icons.mjs --glyphs icons/glyphs --check --sheet /tmp/sheet.svg
   ```

   Render the sheet to an image and inspect it at full size and with badges about 32px wide. Redraw any glyph that needs its label to be recognized.
4. **Build** into the project:

   ```sh
   # One file per icon and state: bell-selected.svg, bell-idle.svg, ...
   node <skill>/scripts/build-icons.mjs --icons bell,lock --out public/icons

   # One sprite, with states switched in CSS
   node <skill>/scripts/build-icons.mjs --icons bell,lock --sprite public/sao-icons.svg
   ```

The script needs Node 18+ and nothing else. Repeat `--glyphs` to combine folders. Passing it replaces the starter set, so add `--glyphs <skill>/assets/glyphs` to keep both. `--help` lists the rest.

## Glyph format

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <polygon class="b" points="50,22 27,31 27,51 33,64 50,78"/>
  <polygon class="a" points="50,22 73,31 73,51 67,64 50,78"/>
</svg>
```

Every shape has one class, which sets its color in each state:

| Class | Tone | Use for |
| --- | --- | --- |
| `a` | Main | The silhouette and the right-hand facet |
| `b` | Second | The left-hand facet, or one inner part |
| `c` | Faint wash | An optional halo behind the glyph |
| `k` | Badge color | Cutouts: keyholes, text lines, gaps between parts |

`a-line`, `b-line`, and `k-line` are the stroked versions and need a `stroke-width`. Use only basic shapes and `<g transform>`. Inline colors, ids, gradients, text, and images are rejected.

## Drawing rules

- **Size.** The badge disc has a radius of 41.5 around (50, 50). Keep the glyph about 48–56 units across, between 22 and 78, and centered by eye.
- **Solid silhouettes.** Fill the shape; this isn't an outline set. Use strokes only for thin parts such as handles, 4–6 units wide.
- **Straight cuts.** Build from polygons, with 2–10 unit chamfers instead of rounded corners. Save circles for round things such as lenses and dials.
- **One fold of light.** Split symmetrical objects down the middle, `b` on the left and `a` on the right. For other objects, give one part the second tone. Never use gradients.
- **Cut details out.** Separate overlapping parts with a 2–3 unit `k` gap. Keep it to about three details, none thinner than 1.8 units.
- **Optional bleed.** Tall subjects can run off the bottom of the badge. End the shape on the disc edge with an `A41.5 41.5` arc, as in `tower.svg`. Use this for one or two icons in a set.

## States

| State | Look | Use for |
| --- | --- | --- |
| `selected` | Amber disc with a thin outer ring, white glyph | The open menu item |
| `active` | Amber disc, white glyph | Its parent, or an item that's on |
| `idle` | Near-white disc, gray glyph | Items at rest while another is selected |
| `light` | Near-white disc, amber glyph | Submenu items on light panels |
| `dark` | Charcoal disc, white glyph | Submenu items that need more contrast |
| `confirm`, `cancel` | Blue or crimson disc inside a matching ring, glyph pressed in | Dialog buttons |
| `confirm-soft`, `cancel-soft` | Cyan or pink version | Hover or focus on those buttons |

Dialog states are built by default only for `check` and `cross`. Request them for other icons with `--states`, or mark a glyph's root with `data-dialog="confirm"` or `"cancel"`.

To match [sao-main-menu-web](https://github.com/oscoDOTblog/osco-skills/tree/main/skills/design-systems/sao-main-menu-web), pass `--accent "#f5a800"`, or set `--sao-icon-accent` when using the sprite. Set the sprite's `-tint` and `-wash` variables too for a different hue.

## Dark pages

On a dark page the near-white discs outshine the selected icon, so use the dark theme. Discs become one step lighter than the page, `idle` glyphs turn mid-gray, `light` becomes amber on charcoal, and `dark` becomes white on charcoal. Confirm and cancel get brighter. `selected` and `active` stay the same.

![Dark theme in every state](assets/preview-dark.svg)

**Sprite:** put `data-sao-icon-theme="dark"` on `<html>` or any wrapper, or `"auto"` to follow the visitor's system setting. Use `"light"` on a light panel inside a dark page. Set `--sao-icon-page` to the color behind the icons and the discs are mixed from it:

```html
<html data-sao-icon-theme="dark" style="--sao-icon-page: #111214">
```

**Static files:** build each theme into its own folder, because the file names are the same:

```sh
node <skill>/scripts/build-icons.mjs --theme dark --page "#111214" --out public/icons/dark
```

The default page color is `#2f2f33`. Choose the theme by what's directly behind the icon, not by the site's overall theme.

## Use the sprite

Inline the sprite once in the page and load [sao-menu-icons.css](assets/sao-menu-icons.css):

```html
<button aria-pressed="false">
  <svg class="sao-icon" data-state="idle" viewBox="0 0 100 100" aria-hidden="true">
    <use href="#sao-badge" />
    <use href="#sao-bell" class="sao-icon-glyph" />
  </svg>
  Alerts
</button>
```

An icon directly inside a control with `aria-pressed="true"`, `aria-selected="true"`, or `aria-current` switches to `selected` by itself. Otherwise set `data-state`. For confirm and cancel, use `#sao-badge-dialog` as the badge.

The CSS uses `light-dark()` and `color-mix()`, so it needs Chrome 123, Safari 17.5, Firefox 120, or newer. Use static files for older browsers.

## Accessibility

- On light pages, the style's pale states are faint: idle gray on near-white is about 1.6:1, and amber with white is about 2:1. Keep a visible text label beside the icon, or use `dark` (about 8:1) where the icon stands alone.
- White on the soft cyan and pink discs is fainter still (about 1.1:1 on cyan). Use those two only as brief hover or focus feedback.
- In the dark theme, idle glyphs are about 4:1 against their disc, or higher on near-black pages. White on the amber disc is still about 2:1, so keep the label there too.
- Under `prefers-contrast: more`, the CSS deepens amber and idle gray on light pages. On dark ones it brightens idle and puts a dark glyph on amber. Static files don't adapt.
- Icon-only buttons need an `aria-label` and a target of at least 44px. Show state with `aria-pressed` or `aria-current`, not color alone.
