# Project-file cards

Use this optional Motion Lab pattern for an upcoming-games lineup, work in progress, or a portfolio. Start with a short mono eyebrow such as `01 / THE LINEUP`, a bold mixed-case section heading, and one sentence of context. The cards should look like individual files in the same archive.

## Build a card

1. **Artwork:** Use a 16:9 pane with a faint square grid, a soft pool of light, and a small `PROJECT FILE / 01` label in the upper left. For placeholder art, center a thin-line diagram: an orbit, layered diamonds, or a waveform. Vary the diagram and its localized accent (amber, blue, violet) while keeping the grid and layout consistent.
2. **Title and status:** Below the artwork, use the theme's neutral surface with a bold title and a muted mono status. A slim border and a 7px radius tie both parts together. For unannounced projects, `Project 01` and `To be announced` are enough.
3. **Layout and behavior:** Use up to three equal columns on desktop, two at tablet widths, and one on phones. Keep placeholders as plain articles; add a real link when there is a project page or store listing. Let long titles wrap and keep the status in text.
4. **When real artwork arrives:** Keep the aspect ratio and title panel. Swap in the project image while keeping the artwork-independent shell colors tied to the light/dark tokens. Keep the file label readable over the image with a dark backing, or move it into the title panel. Use alt text when the image conveys information beyond the title.

## Starter markup

Load the [theme tokens](../assets/motion-lab-tokens.css) and [component stylesheet](../assets/project-file-cards.css). Repeat the article as needed and set `data-art` to `orbit`, `gate`, or `signal` to select an artwork palette. The attribute sets colors; use a corresponding SVG or image for the diagram.

```html
<div class="sao-project-grid">
  <article class="sao-project-card">
    <div class="sao-project-art" data-art="orbit" aria-hidden="true">
      <span class="sao-project-file">PROJECT FILE / 01</span>
      <svg viewBox="0 0 320 174" fill="none" stroke="currentColor">
        <circle cx="160" cy="87" r="58" opacity=".24" stroke-dasharray="2 5"/>
        <circle cx="160" cy="87" r="43" opacity=".7"/>
        <circle cx="160" cy="87" r="28" opacity=".4"/>
        <g transform="rotate(-23 160 87)">
          <ellipse cx="160" cy="87" rx="97" ry="31"/>
          <ellipse cx="160" cy="87" rx="97" ry="22" opacity=".3"/>
        </g>
        <path d="M154 87h12m-6-6v12" opacity=".7"/>
        <circle cx="235" cy="50" r="3" fill="currentColor"/>
      </svg>
    </div>
    <div class="sao-project-info">
      <h3>Project 01</h3>
      <p>To be announced</p>
    </div>
  </article>
</div>
```

The placeholder diagram and duplicate file number above are decorative, so they are hidden from assistive technology. If you replace the SVG with an informative image, remove `aria-hidden` from the artwork wrapper.
