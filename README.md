# TieDown

Colour and light for finished student animation. Students bring in line art they already animated
(a 2Dope `.2dope` file, a numbered picture sequence, or a ZIP of one). TieDown fills it, checks it,
lights it and hands every layer back. It never redraws, cleans, traces or moves a line.

Five steps, always in this order: **Open → Fill → Check → Light → Send**.

[Open the TieDown beta](https://dustooned.github.io/tiedown/)

## In this repository

| Folder | What |
| --- | --- |
| `beta/` | The first beta: a browser app (Vite, TypeScript, no framework) |
| `TieDown/` | Build plan and research notes (below) |
| `Shadow-Study.html`, `Lighting-Tracking-Beta.html` | Early one-file prototypes |

### `TieDown/` docs, in reading order

| File | What |
| --- | --- |
| [`TieDown-Build-Plan.md`](TieDown/TieDown-Build-Plan.md) | **The current plan. Authoritative** — wins over every other doc here where they disagree. |
| [`TieDown-Project-Notes.md`](TieDown/TieDown-Project-Notes.md) | Original pitch and background research. Superseded by the build plan. |
| [`Klaus-Tools-Video-Notes.md`](TieDown/Klaus-Tools-Video-Notes.md) | Research on LAS, MOE and Houdoo, the in-house tools Les Films du Poisson Rouge built for Klaus (Netflix, SPA Studios). |
| [`Lighting-Reference-Tutorials.md`](TieDown/Lighting-Reference-Tutorials.md) | Research on four general 2D lighting/shading tutorials (Shadow Studio 2, EbSynth, Moho 14, manual After Effects shading), unrelated to Klaus. |

## Run the beta

```
cd beta
npm install
npm run dev        # http://localhost:5190
npm test           # unit tests
npm run build      # typecheck and build to beta/dist
```

The manual opens from the app (book button) or at `/manual.html`.

## What the first beta does

- **Open**: `.2dope` (choose the line-art layer; timing, colour and transparency come across), PNG/JPG/WebP
  sequences and ZIPs of them, `.tiedown` projects. Repeated pictures become holds, white
  backgrounds are lifted off, and missing frame numbers are reported.
- **Projects**: open or export editable `.tiedown` copies from the home screen. Each project is autosaved separately in this browser.
- **Fill**: click or drag fill that slides under the line (no pale edge), gap closing, lasso,
  hard brush and eraser, swatches as named parts, gradients, and color sampling from Reference.
  **Repeat fills on later drawings** preserves hand edits, erasures, and approved drawings.
- **Check**: compare flagged fills beside their reference with the affected part highlighted, approve
  ("Looks right"), or use grey view, part view, and onion skin.
- **Light**: lit side, shadow, ambient, rim, bounce (plus occlusion and highlight). Shapes
  (circle, square, points) with edge softness and strength that stay inside a chosen part, add or
  cut away, and keys that move the whole shape or reshape its corners between drawings. Points and
  Corners can snap to the student's line art.
- **Reference**: view a saved image in Fill and Light, with zoom, pan, an eyedropper and optional
  swatch suggestions. The image is saved in the TieDown project and stays out of exports.
- **Send**: a 2Dope copy with Line, Color, and Shadow in a precomp, PNG layer sequences in a ZIP
  with stacking instructions, `.tiedown` project save, and browser autosave.
- Four screen styles (Minimal, Simple, Studio, Classic), a six-card tour, an illustrated manual,
  undo and redo, and keyboard shortcuts.

## Not yet

MP4 export, video import, returning lighting passes beyond Shadow, displaying 2Dope vector lines,
and GIF/PSD/OpenRaster import. See `TieDown/TieDown-Build-Plan.md`.
