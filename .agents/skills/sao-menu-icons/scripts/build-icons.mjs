#!/usr/bin/env node
// Turn colorless glyph SVGs into SAO-style menu badges in every state. No dependencies.
// Run with --help for usage.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HELP = `Usage: node build-icons.mjs [options]

  --out DIR         Write one SVG per icon and state (NAME-STATE.svg)
  --sprite FILE     Write a sprite of <symbol>s, colored by assets/sao-menu-icons.css
  --sheet FILE      Write a labeled contact sheet SVG
  --check           Only validate the glyph files

  --glyphs DIR      Glyph folder; repeat to combine. Later folders win on name clashes.
                    Default: the starter set in assets/glyphs
  --icons a,b       Only these icons
  --states a,b      Only these states. Default: selected, active, idle, light, dark,
                    plus dialog states for glyphs marked data-dialog
  --accent #RRGGBB  Replace the amber; its tints are derived
  --theme NAME      light (default) or dark, for --out and --sheet. File names are the
                    same in both, so give each theme its own --out folder.
                    The sprite is themed in CSS instead.
  --page #RRGGBB    Page color the dark theme is mixed from. Default: #2f2f33

States: selected active idle light dark confirm confirm-soft cancel cancel-soft`;

const MENU = ["selected", "active", "idle", "light", "dark"];
const DIALOG = { confirm: ["confirm", "confirm-soft"], cancel: ["cancel", "cancel-soft"] };
const ALL = [...MENU, ...DIALOG.confirm, ...DIALOG.cancel];

// Geometry, in a 100-unit box.
const DISC_R = 41.5;
const DIALOG_DISC_R = 32.4;

function fail(msg) {
  console.error(`build-icons: ${msg}`);
  process.exit(2);
}

// ---------- arguments ----------
const opt = { glyphs: [] };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "-h" || a === "--help") {
    console.log(HELP);
    process.exit(0);
  }
  if (a === "--check") {
    opt.check = true;
    continue;
  }
  if (!["--out", "--sprite", "--sheet", "--glyphs", "--icons", "--states", "--accent", "--theme", "--page"].includes(a))
    fail(`unknown option ${a}. Run with --help for usage.`);
  const v = argv[++i];
  if (v === undefined || v.startsWith("--")) fail(`${a} needs a value`);
  if (a === "--glyphs") opt.glyphs.push(v);
  else if (a === "--icons" || a === "--states") opt[a.slice(2)] = v.split(",").map((s) => s.trim()).filter(Boolean);
  else opt[a.slice(2)] = v;
}
if (!opt.out && !opt.sprite && !opt.sheet && !opt.check)
  fail("nothing to do. Pass --out, --sprite, --sheet, or --check.");
for (const k of ["accent", "page"])
  if (opt[k] && !/^#[0-9a-f]{6}$/i.test(opt[k])) fail(`--${k} must look like #eba601`);
if (opt.theme && !["light", "dark"].includes(opt.theme)) fail("--theme must be light or dark");
const dark = opt.theme === "dark";
if (opt.page && !dark) fail("--page only applies to --theme dark");
for (const s of opt.states ?? []) if (!ALL.includes(s)) fail(`unknown state "${s}". Choose from: ${ALL.join(", ")}`);

// ---------- palette ----------
// Same as CSS color-mix(in srgb, from, to t%).
const mix = (from, to, t) =>
  "#" +
  [1, 3, 5]
    .map((i) => [from, to].map((hex) => parseInt(hex.slice(i, i + 2), 16)))
    .map(([p, q]) => Math.round(p + (q - p) * t).toString(16).padStart(2, "0"))
    .join("");

const WHITE = "#ffffff";
const PAPER = "#fbfbfb";
const amber = opt.accent?.toLowerCase() ?? "#eba601";
const tint = opt.accent ? mix(amber, WHITE, 0.28) : "#f0bf4a";
const wash = opt.accent ? mix(amber, WHITE, 0.78) : "#f8eac9";

// a = main tone, b = second tone, c = faint wash, disc = badge fill (also used for knockouts)
// Keep these in step with assets/sao-menu-icons.css.
const STATES = {
  selected: { disc: amber, a: PAPER, b: wash, c: tint, ring: amber },
  active: { disc: amber, a: PAPER, b: wash, c: tint },
  idle: { disc: PAPER, a: "#c9c9c9", b: "#dcdcdc", c: "#efefef" },
  light: { disc: PAPER, a: amber, b: tint, c: wash },
  dark: { disc: "#4d4d4d", a: PAPER, b: "#c9c9c9", c: "#707070" },
  confirm: { disc: "#3177bc", a: PAPER, b: "#d3e2f0", c: "#5b93ca", shade: "#163a60", dialog: true },
  "confirm-soft": { disc: "#8cfffa", a: PAPER, b: "#dcfffd", c: "#b5fffc", shade: "#3177bc", dialog: true },
  cancel: { disc: "#c82864", a: PAPER, b: "#f3d0dd", c: "#d5547f", shade: "#6f0d31", dialog: true },
  "cancel-soft": { disc: "#ff8cfa", a: PAPER, b: "#ffdcfd", c: "#ffb5fc", shade: "#c82864", dialog: true },
};

// Dark pages: discs sit one step above the page instead of near-white.
const page = opt.page?.toLowerCase() ?? "#2f2f33";
if (dark) {
  const raised = mix(page, WHITE, 0.1);
  Object.assign(STATES.idle, { disc: raised, a: mix(page, WHITE, 0.57), b: mix(page, WHITE, 0.4), c: mix(page, WHITE, 0.18) });
  Object.assign(STATES.light, { disc: raised, a: amber, b: mix(amber, page, 0.28), c: mix(page, amber, 0.3) });
  Object.assign(STATES.dark, { disc: raised, c: mix(page, WHITE, 0.25) });
  Object.assign(STATES.confirm, { disc: "#3f8ddb", c: "#65a4e2" });
  Object.assign(STATES.cancel, { disc: "#e0437f", c: "#e76999" });
}

// ---------- glyph loading and validation ----------
const SHAPES = ["path", "circle", "ellipse", "rect", "polygon", "polyline", "line"];
const CLASSES = ["a", "b", "c", "k", "a-line", "b-line", "k-line"];
const ATTRS = new Set(
  "class d points x y x1 y1 x2 y2 cx cy r rx ry width height transform stroke-width stroke-linecap stroke-linejoin fill-rule".split(" "),
);

function loadGlyph(file) {
  const name = basename(file, ".svg");
  const src = readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
  const errors = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) errors.push("file name must be lowercase kebab-case");
  const root = src.match(/^<svg\b([^>]*)>([\s\S]*)<\/svg>$/);
  if (!root) return { name, errors: [...errors, "must be a single <svg> element"] };
  if (!/\bviewBox="0 0 100 100"/.test(root[1])) errors.push('viewBox must be "0 0 100 100"');
  const dialog = root[1].match(/\bdata-dialog="([^"]*)"/)?.[1];
  if (dialog !== undefined && !DIALOG[dialog]) errors.push('data-dialog must be "confirm" or "cancel"');

  const body = root[2].trim();
  if (body.replace(/<[^>]*>/g, "").trim()) errors.push("text content is not allowed");
  let shapes = 0;
  let depth = 0;
  for (const [tag, close, el, rest] of body.matchAll(/<(\/?)([^\s/>]+)([^>]*)>/g)) {
    const selfClosed = rest.trimEnd().endsWith("/");
    if (el === "g") {
      if (close) depth--;
      else if (!selfClosed) depth++;
      if (depth < 0) errors.push("unbalanced <g>");
    } else if (!SHAPES.includes(el)) {
      errors.push(`<${el}> is not allowed; use ${SHAPES.join(", ")} or g`);
      continue;
    } else if (close || !selfClosed) {
      errors.push(`write <${el} .../> as a self-closed element`);
      continue;
    } else {
      shapes++;
      const cls = tag.match(/\sclass="([^"]*)"/)?.[1];
      if (!CLASSES.includes(cls)) errors.push(`${tag} needs exactly one class of: ${CLASSES.join(", ")}`);
      else if (cls.endsWith("-line") && !/\sstroke-width="/.test(tag)) errors.push(`${tag} needs a stroke-width`);
    }
    const attrText = rest.replace(/\/\s*$/, "");
    for (const [, attr] of attrText.matchAll(/([^\s="]+)\s*=\s*"[^"]*"/g)) {
      if (!ATTRS.has(attr)) errors.push(`attribute ${attr} is not allowed on <${el}>; color comes from the class`);
      if (el === "g" && attr === "class") errors.push("put the class on shapes, not on <g>");
    }
    if (attrText.replace(/[^\s="]+\s*=\s*"[^"]*"/g, "").trim()) errors.push(`cannot read the attributes of ${tag}`);
  }
  if (depth > 0) errors.push("unbalanced <g>");
  if (!shapes) errors.push("has no shapes");
  return { name, body, dialog, errors };
}

const here = dirname(fileURLToPath(import.meta.url));
const dirs = opt.glyphs.length ? opt.glyphs : [join(here, "../assets/glyphs")];
const glyphs = new Map();
for (const dir of dirs) {
  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".svg")).sort();
  } catch (e) {
    fail(`cannot read ${dir}: ${e.message}`);
  }
  for (const f of files) {
    const g = loadGlyph(join(dir, f));
    glyphs.set(g.name, g);
  }
}
if (!glyphs.size) fail(`no .svg glyphs in ${dirs.join(", ")}`);
for (const n of opt.icons ?? []) if (!glyphs.has(n)) fail(`no glyph named "${n}"`);
const picked = opt.icons ? opt.icons.map((n) => glyphs.get(n)) : [...glyphs.values()];

const bad = picked.filter((g) => g.errors.length);
if (bad.length) {
  for (const g of bad) for (const e of g.errors) console.error(`${g.name}: ${e}`);
  process.exit(1);
}

// ---------- rendering ----------
// paint(tone) returns a color, or null to drop the shape.
function paintGlyph(body, paint, asStyle = false) {
  return body.replace(/<(?!\/?g\b)[^>]*\/>/g, (tag) => {
    const cls = tag.match(/\sclass="([^"]*)"/)[1];
    const line = cls.endsWith("-line");
    const color = paint(cls[0]);
    if (color === null) return "";
    let attrs;
    if (asStyle) attrs = line ? `style="fill:none;stroke:${color}"` : `style="fill:${color}"`;
    else attrs = line ? `fill="none" stroke="${color}"` : `fill="${color}"`;
    return tag.replace(/\sclass="[^"]*"/, ` ${attrs}`);
  });
}

const squash = (s) => s.replace(/>\s+</g, "><").trim();

function badge(g, state) {
  const c = STATES[state];
  const tones = { a: c.a, b: c.b, c: c.c, k: c.disc };
  const main = paintGlyph(g.body, (t) => tones[t]);
  if (!c.dialog) {
    const ring = c.ring ? `<circle cx="50" cy="50" r="48.9" fill="none" stroke="${c.ring}" stroke-width="2"/>` : "";
    return squash(`${ring}<circle cx="50" cy="50" r="${DISC_R}" fill="${c.disc}"/>${main}`);
  }
  const s = DIALOG_DISC_R / DISC_R;
  const pressed = paintGlyph(g.body, (t) => (t === "a" || t === "b" ? c.shade : null));
  return squash(
    `<circle cx="50" cy="50" r="40.2" fill="none" stroke="${c.disc}" stroke-width="2.6"/>` +
      `<circle cx="50" cy="50" r="${DIALOG_DISC_R}" fill="${c.disc}"/>` +
      `<g transform="translate(50 50) scale(${s.toFixed(4)}) translate(-50 -50)">` +
      `<g transform="translate(0 -1.8)">${pressed}</g>${main}</g>`,
  );
}

const statesFor = (g) => opt.states ?? [...MENU, ...(DIALOG[g.dialog] ?? [])];

function write(file, text) {
  mkdirSync(dirname(resolve(file)), { recursive: true });
  writeFileSync(file, text);
}

const XMLNS = 'xmlns="http://www.w3.org/2000/svg"';

if (opt.out) {
  let n = 0;
  for (const g of picked)
    for (const s of statesFor(g)) {
      write(join(opt.out, `${g.name}-${s}.svg`), `<svg ${XMLNS} viewBox="0 0 100 100">${badge(g, s)}</svg>\n`);
      n++;
    }
  console.log(`${n} icons -> ${opt.out}`);
}

if (opt.sprite) {
  const v = { a: "var(--sao-icon-a)", b: "var(--sao-icon-b)", c: "var(--sao-icon-c)", k: "var(--sao-icon-disc)" };
  const sym = (id, inner) => `<symbol id="${id}" viewBox="0 0 100 100">${squash(inner)}</symbol>`;
  const fill = 'style="fill:var(--sao-icon-disc)"';
  const ring = 'style="fill:none;stroke:var(--sao-icon-ring,none)"';
  const symbols = [
    sym("sao-badge", `<circle cx="50" cy="50" r="48.9" stroke-width="2" ${ring}/><circle cx="50" cy="50" r="${DISC_R}" ${fill}/>`),
    sym("sao-badge-dialog", `<circle cx="50" cy="50" r="40.2" stroke-width="2.6" ${ring}/><circle cx="50" cy="50" r="${DIALOG_DISC_R}" ${fill}/>`),
    ...picked.map((g) => sym(`sao-${g.name}`, paintGlyph(g.body, (t) => v[t], true))),
  ];
  write(opt.sprite, `<svg ${XMLNS} width="0" height="0" style="position:absolute" aria-hidden="true">\n${symbols.join("\n")}\n</svg>\n`);
  console.log(`${picked.length} symbols -> ${opt.sprite}`);
}

if (opt.sheet) {
  const cell = 108;
  const gap = 36;
  const label = 30;
  // Flow blocks left to right, widest last so dialog states don't break the columns.
  const blocks = picked.map((g) => ({ g, states: statesFor(g) })).sort((p, q) => p.states.length - q.states.length);
  const maxW = Math.max(3 * (MENU.length * cell + gap), ...blocks.map((b) => b.states.length * cell + gap));
  const text = 'font-family="ui-monospace,Menlo,Consolas,monospace" font-size="13"';
  let x = 0;
  let y = 0;
  let w = 0;
  const parts = [];
  for (const { g, states } of blocks) {
    const bw = states.length * cell + gap;
    if (x && x + bw > maxW) {
      x = 0;
      y += cell + label;
    }
    const icons = states.map((s, j) => `<g transform="translate(${j * cell} ${label - 8})">${badge(g, s)}</g>`);
    parts.push(`<g transform="translate(${x + gap} ${y + gap})"><text x="2" y="12" ${text} fill="${dark ? mix(page, WHITE, 0.6) : "#4d4d4d"}">${g.name}</text>${icons.join("")}</g>`);
    x += bw;
    w = Math.max(w, x);
  }
  w += gap;
  const h = y + cell + label + gap * 2 - 8;
  write(
    opt.sheet,
    `<svg ${XMLNS} viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${dark ? page : WHITE}"/>\n${parts.join("\n")}\n</svg>\n`,
  );
  console.log(`contact sheet -> ${opt.sheet}`);
}

if (opt.check) console.log(`${picked.length} glyphs ok`);
