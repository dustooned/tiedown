# TieDown

Colour and light for finished student animation. Students bring in line art they already animated
(a 2Dope `.2dope` file, a numbered picture sequence, or a ZIP of one). TieDown fills it, checks it,
lights it and hands every layer back. It never redraws, cleans, traces or moves a line.

Five steps, always in this order: **Open → Fill → Check → Light → Send**.

## In this repository

| Folder | What |
| --- | --- |
| `beta/` | The first beta: a browser app (Vite, TypeScript, no framework) |
| `TieDown/` | Build plan, research notes, Klaus lighting video notes |
| `Shadow-Study.html`, `Lighting-Tracking-Beta.html` | Early one-file prototypes |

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

- **Open**: `.2dope` (choose the line-art layer; timing and existing colour come across), PNG/JPG/WebP
  sequences and ZIPs of them, `.tiedown` projects. Repeated pictures become holds, white
  backgrounds are lifted off, and missing frame numbers are reported.
- **Fill**: click or drag fill that slides under the line (no pale edge), gap closing, lasso,
  hard brush and eraser, swatches as named parts, gradients, swatches from concept art.
  **Repeat fills on later drawings** follows each part as it moves and flags doubtful drawings.
- **Check**: flags list, approve ("Looks right"), grey view, part view, onion skin.
- **Light**: lit side, shadow, ambient, rim, bounce (plus occlusion and highlight). Shapes
  (circle, square, points) with edge softness and strength that stay inside a chosen part, add or
  cut away, and keys on drawings with smooth movement between them.
- **Send**: a 2Dope copy with Line, Color, and Shadow in a precomp, PNG layer sequences in a ZIP
  with stacking instructions, `.tiedown` project save, and browser autosave.
- Four screen styles (Minimal, Simple, Studio, Classic), a six-card tour, an illustrated manual,
  undo and redo, and keyboard shortcuts.

## Not yet

MP4 export, video import, returning lighting passes beyond Shadow, displaying 2Dope vector lines,
and GIF/PSD/OpenRaster import. See `TieDown/TieDown-Build-Plan.md`.
