# TieDown

Original pitch and background research for TieDown, an app that colors and lights a student's finished 2D animation without changing the line art. **This is background, not the current plan:** [TieDown-Build-Plan.md](TieDown-Build-Plan.md) is the authoritative, up-to-date plan, and it wins wherever the two disagree. See also [Klaus-Tools-Video-Notes.md](Klaus-Tools-Video-Notes.md) and [Lighting-Reference-Tutorials.md](Lighting-Reference-Tutorials.md) for the lighting-tool research behind the plan's Light step.

**Project name** · 2D animation cleanup, mattes, and lighting

**Intended project folder** · `E:\2026\Dev\Apps\TieDown`

Animation crews use *tie down* for tightening and standardizing rough artwork. It fits a tool that helps students take a rough drawing or shot through cleanup while keeping their own marks and timing. **Clean Pass** is the more literal backup name. **On Model** is another studio expression, with a narrower emphasis on keeping characters consistent. [Animation and cartooning glossary](https://malanenewman.com/glossary-animation-and-cartooning-terminology/)

## What the app should do

Let a student open an illustration or a 24 fps shot, generate flat colors or select part of the artwork, and correct the result one drawing at a time. A selection can become a **matte**, which tells a lighting pass where it can show. Separate linework, fill color, mattes, and lighting so a student can fix the area that needs work and keep the original art editable. Students can also pull a reusable palette from concept art.

The current **Shadow Study** prototype supplies the lighting baseline. It has a 48-frame original sample, editable shadow shapes, optional imported mattes, a translation tracker with review flags, project save and reopen, and PNG sequence export. Synthetic checks covered the core interaction and archive logic. A browser check with real artwork remains open. [Shadow Study prototype](https://chatgpt.com/library?file_id=libfile_82651b9ad9f48191aedd0a2e40a1dbf1&account_id=personal)

## Student workflow

| Workspace | Main actions | Options to show when relevant |
|---|---|---|
| **Clean** | Pick a swatch and click to fill, or click an existing fill to make a matte. Brush or erase to correct it. | Palette from concept art, color tolerance, lines as boundaries, close small gaps, grow or shrink the edge, feather, remove specks, and edit scope. |
| **Light** | Choose a part, draw a shadow, and key or track it. | Clip to a named matte or let the shape extend freely, pass color and strength, additive and subtractive shapes, keyframe corrections, tracking anchors, and later ambient and bounce. |
| **Export** | Toggle before and after, save the project, or export. | Clean flats, separate matte sequences, or the lit PNG sequence at 24 fps. |

The canvas and timeline stay in the same place. The primary cleanup tools are **Select**, **Brush**, and **Eraser**. Show the original drawing, a matte overlay, or the matte alone. Put edge settings and propagation scope beside the tool that uses them. Provide a **Next Flag** button for weak automatic results and a clear way to undo a change.

### Projects screen

Use the familiar 2Dope gallery pattern: thumbnail cards with project names, **New Project**, **Open / Import**, and **Try a Sample**. Make the import area accept dropped files. Recent projects should open back to the last workspace and frame. Show when the student needs to save an editable project file. The downloadable project remains usable across computers.

Start with three purpose-based choices: **Clean a Drawing**, **Light a Shot**, and **Make a Game Sprite**. Open straight into the relevant workspace. Set animated classroom starters to 24 fps, read timing from trusted import metadata when available, and make it visible on the timeline. Let students change the export target after they start. Keep export and backup available directly from the project without making the student repeat their setup.

## Automatic masking rules

| Input | Starting mask | What to do when it needs correction |
|---|---|---|
| **One part on its own 2Dope fill layer** | Use the fill layer's alpha. Sketchy or open linework can stay as drawn. | Paint or erase matte pixels where needed. |
| **Several parts on one fill plane** | Sample the clicked color and select its connected region. | Use linework as an optional boundary where the face and hand share a color. Offer a tolerance control for anti-aliased edges. |
| **Line art only** | Use the lines as barriers when selecting a region. A bucket-style selection needs an enclosed area. | Bridge a small gap in the temporary selection boundary. For large openings, draw a temporary barrier or paint the matte. |
| **Flattened art from another app** | Start with artwork alpha or a connected color selection. Import a matte if the artist already has one. | Let the student add and subtract coverage by hand. Revisit more advanced segmentation after testing rough and textured examples. |

Use the fill as the first signal when it is available. Line barriers should come from the separate line plane where possible. A barrier used for selection stays separate from the visible drawing. If the source has an opaque background, show that in the preview so the student can narrow the selection before applying lighting.

## Auto Flat and quick corrections

The student picks a swatch and clicks inside a part. TieDown uses the click as a **seed**, previews the colored region on a separate Color layer, and lets the student add, remove, or recolor it in place. On artwork that already has flats, clicking a region can create a named matte from that color. A region can serve both purposes, so a student can fix a flat and keep its linked matte and lighting aligned.

1. **Start with the source planes.** Keep the original Line and Color layers. Use existing fill alpha when the part is isolated. For a shared fill plane, grow the selection from the seed through neighboring pixels with a similar color. Compare to the original sampled color to prevent drift across a gradient. For line-only art, use the line plane to build a temporary boundary map and fill the enclosed region from the seed. [OpenCV flood fill example](https://docs.opencv.org/doc/doxygen/html/d9/dae/samples_2cpp_2floodfill_8cpp-example.html)
2. **Bridge small breaks carefully.** Test a small gap-closing pass on the boundary map. A color fill that suddenly reaches the page edge or expands far beyond the expected region should show a review flag. Compare against the original artwork in the preview. Students can add a temporary barrier at a specific gap, lower the tolerance, or brush the region themselves. [OpenCV dilation and erosion](https://docs.opencv.org/4.13.0/db/df6/tutorial_erosion_dilatation.html)
3. **Handle tricky shapes with more seeds.** Let students click to add pockets of the same flat and mark places to keep clear. For adjacent regions or rough line art, evaluate a boundary-aware grow from multiple labeled seeds so neighboring colors compete for pixels. Preserve distinct regions that happen to share a swatch. Test this approach against the simple fill on real drawings before adopting it.
4. **Keep edits instant and reversible.** Put **Add**, **Remove**, and a swatch picker beside the preview. Save brush edits, gap guides, region identity, and any color override independently from the generated mask. Recalculate the affected region when possible and preserve manual edits during regeneration. Keep pixel coverage and soft edges where they exist. An outline conversion can be a separate option for clean shapes.
5. **Carry approved fills to later drawings.** Reuse the region label and swatch with the prior approved matte as a hint. Flag ambiguous results for correction. A held drawing should share its region edits by drawing ID. Give a student a one-frame override and **Continue From Here** when they need to restart from a correction.

### Where shapes can extend

Keep the shape the student draws in full, with editable points or strokes beyond the edge of any matte. Set its visible coverage separately:

| Control | What the student sees |
|---|---|
| **Clip to Part** | Show only the overlap with the selected matte. Auto Flat can use this when the student is filling a specific region. A cheek shadow can extend past the face in the editor and still render only on the face. |
| **Free** | Show the whole authored shape. Use this for deliberate spill, accents that cross several parts, or painted coverage that extends past the current selection. |
| **Outside Part** | Later option for a specific effect that should appear beyond the named matte, such as an outer accent. |

Show the full editable contour while a clipped shape is selected. Let students switch **Clip to Part** and **Free**, change the target matte, or edit its boundary without redrawing the original shape. Keep the relationship in the editable project. Rendered exports should reflect the chosen clipping mode, with named mattes and effect passes available separately.

## Palettes from concept art

Offer **Add Reference → Extract Palette** for imported concept art. Let students sample the whole image or drag over a section, then show a short set of suggested swatches they can use immediately in Auto Flat.

- **Extract representative colors.** Sample the selected area, skip fully transparent pixels, and use an optional background exclusion for paper or a large backdrop. Group visually similar colors in a perceptually uniform space such as Oklab and show a representative color for each group. Let students add a small accent with the eyedropper, pin a swatch, merge near-duplicates, or remove a color. [MDN color spaces](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Colors/Color_values)
- **Make labels optional.** Students can rename swatches and regions independently. For example, **Warm peach** can be the swatch used by both **Face** and **Hand**, and each region still gets its own matte. Keep stable IDs underneath the names so correcting a label or replacing a shared swatch preserves links. Let students recolor one region or update every region linked to the swatch.
- **Keep the palette portable.** Save labels, RGBA values, order, and region links in the TieDown project and return manifest. Offer a PNG swatch sheet and a simple palette file for transfer. Test a labeled **GPL** export for compatible raster editors, while full region links stay in the project data. [Krita palette formats](https://docs.krita.org/en/reference_manual/dockers/palette_docker.html)

The palette should be optional in the main flow. A student can use the eyedropper or a default swatch and keep drawing. Imported concept art stays available as a reference, and the new fills remain editable artwork.

## Frame-by-frame cleanup

1. The student clicks a part on a reference drawing. The app suggests a matte on subsequent drawings, using the current fill or the prior region as a starting point.
2. Flag drawings when the candidate vanishes, changes area abruptly, jumps, or has weak overlap with the prior region. Keep the flagged result visible for review.
3. Let the student paint or erase on the current drawing. A held exposure can reuse the same correction when it references the same drawing. Offer an explicit frame override for cases where lighting or an occluder changes during the hold.
4. Let the student choose **This Drawing** or a **Frame Range** before applying a correction across time. After a bad track, let them place a new anchor and recompute forward from that frame. Preserve reviewed frames and artist edits.

The first pass can use connected color regions and simple motion. Part identity through a hand crossing, a major head turn, shared colors, or opening and closing eyes will need stronger evidence from the drawing and room for artist correction.

## Lighting direction

- **KLaS reference.** Draw the main shadow first, clip it to the part matte, and approve the light and shadow split before animating. Keep shape geometry, feather, and overall pass intensity independently editable. Start with shadow, then add ambient and bounce. Keep contact occlusion, transmission, and specular available as later pass ideas. [The SPA Studios Jesper time-lapse](https://www.youtube.com/watch?v=2XZbYNCjmqo)
- **Moho reference.** A keyed part transform can drive the attached lighting shape. Use separate pose corrections during turns and drawing swaps for a blink or changing mouth. Local mesh warping is a later option if a simple transform and pose keys leave visible drift. The prior study lives under `E:\2026\Dev\Apps\2Dope\reference\2dope-research\research\moho-14-rigging`.
- **EffectCraft reference.** Keep the targeted ideas for later review: track a region, correct from a new reference frame, flag uncertainty, show a matte overlay, and keep an approved range. The next build starts with fill and line data plus manual cleanup. [EffectCraft tracking and matte documentation](https://github.com/storytold/effectcraft/blob/main/docs/agents.md)

## 2Dope handoff and GitHub Pages

**Standalone first.** Give TieDown its own browser build and Pages project. Link it from 2Dope once the student workflow is ready. Keep processing local to the browser so a student can bring artwork in without an account or a file upload. Keep an offline copy available for classroom use. [GitHub Pages publishing setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [Browser file access](https://developer.mozilla.org/en-US/docs/Web/API/File_API)

**Portable project first.** Save a ZIP with the source sequence, line and fill planes where available, named mattes, timing, drawing IDs, and editable corrections. Start 2Dope interoperability with image sequences plus a small manifest. Before adding native 2Dope project import, inspect how its project ZIP stores the line and fill planes and maps drawings to exposures. Browser autosave can be a convenience. The ZIP is the copy students can back up on OneDrive, reopen on another computer, and submit through Canvas.

**Reuse 2Dope’s existing ideas.** The local checkout already has animated shape masks, selection-to-outline conversion, project ZIP handling, and a Pages workflow. Check these entry points during implementation:

- `src/core/shapemask.ts` · editable shape masks and feathering
- `src/core/maskconvert.ts` · connected regions and editable outlines
- `src/io/projectzip.ts` · portable project packaging
- `.github/workflows/pages.yml` · build, test, and deploy pattern

## Import and export proposal

Start with **Open**, **Clean**, and **Export**. Use one drop area for supported files. On import, show the image or shot next to its layer list. Preserve the layer names, order, offsets, visibility, and supported opacity and blending wherever the reader and destination allow it. Safely suggest roles such as **Lines**, **Color**, **Paper**, and **Matte** from names and available planes. Let a student fix a role with one click, and keep unassigned layers in the stack. For a flattened image, offer a selection or a painted matte.

| Format | Import direction | Export direction |
|---|---|---|
| **PNG, JPG, WebP** | Open one image or a numbered sequence. Match separate lines and colors by frame number and preview any missing files. | Export transparent PNG for a still, or a numbered PNG sequence for animation. Include a flattened composite option. |
| **OpenRaster (.ora)** | Read a layered still with raster layers and their offsets. Display the imported stack for role assignment. | Export one layered still for 2Dope or another compatible editor. Export named part mattes as separate layers or files as needed. Verify stacking and visibility in the receiving app. |
| **Photoshop (.psd)** | Start with ordinary raster PSD layers from student apps and review name, order, placement, and visibility. Report unsupported document features during import. | Add layered PSD export after testing actual files in the target apps. A documented raster-layer subset makes a realistic first target. |
| **2Dope pass ZIP** | Read the existing combined, lines, fills, and matte passes using 2Dope's frame and exposure manifest. Use the line and fill planes directly. | Return a compatible layered still or a numbered animation pack with optional separate layers. An animated round trip needs a 2Dope import adapter that maps each pass to a track and restores the timing. |
| **TieDown project ZIP** | Reopen the full editable job, including the artwork, timing, role mapping, and corrections. | Save the full job. Give students one portable file for backups and submission. |

The 2Dope checkout has PSD and OpenRaster readers and a still-layer import path. Its PNG export code already writes named passes plus FPS, canvas size, frame numbers, and exposure lengths. Reuse that existing manifest for getting a shot into TieDown. Verify a return adapter against it before adding a **Back to 2Dope** button. 2Dope's layered picture import is still-image based, and its PSD reader flattens groups and supports a defined raster subset. [OpenRaster layer stack](https://www.openraster.org/baseline/layer-stack-spec.html) · [Krita PSD exchange notes](https://docs.krita.org/en/general_concepts/file_formats/file_psd.html)

Keep two export choices up front: **Save Editable Project** and **Export Artwork**. In Export Artwork, default to **Finished Image** for a still or **Finished Sequence** for a shot. Add **All Layers and Passes** and individual checkboxes for users who want a single ZIP with separate lines, original or cleaned flats, named mattes, lighting passes, and a combined preview. The pass ZIP should carry common canvas dimensions, alignment, 24 fps timing for classroom projects, frame numbering, and held exposures. Use one folder per selected pass. Include the original source media and editable settings in the project ZIP.

### Automatic Line and Color roles

- **From 2Dope.** Read the existing pass manifest. Map `lines` to **Line**, `fills` to **Color**, and `matte` to a **Matte**. Use the `combined` pass as a preview or a standalone flattened result. Keep the manifest's frame alignment and exposure timing.
- **From PSD or OpenRaster.** Suggest **Line** for names such as Ink and Line Art, and **Color** for Flats and Color. Keep ambiguous layers as **Unassigned** and offer a one-click role dropdown. For a flattened image, let the student select color or paint a mask to establish the role.
- **Back to 2Dope.** Default **Keep Layers Separate** to on. The proposed return package records the explicit role and order of each pass, its name, and the named matte it uses. The return importer reads those roles and rebuilds the stack with each pass on its own track.

The default visible stack is **Linework → Highlights, Shadows, and other Effects → Flat Color**, from top to bottom. Named mattes control where effects appear. Students can toggle or reorder effects and adjust the line and color layers independently. The first animated handoff carries rendered effect passes as separate transparent image sequences. Save live TieDown shapes, tracking edits, and pass settings in the editable TieDown project.

**Round-trip check.** Import one 24 fps 2Dope shot with separate line and color passes and a held drawing. Confirm that Line and Color are assigned automatically. Add a shadow and a highlight clipped to a face matte, then return the shot to 2Dope. Verify that line and color remain separate, the effects can be toggled or reordered, the face matte keeps the effects contained, and alignment and exposure timing survive the handoff.

### Preview and export

Use a single export window with a destination, a frame range, and a preview. Let the student switch between **Combined** and individual **Line**, **Color**, named **Matte**, **Shadow**, **Highlight**, or other available layer outputs. Give each entry a checkbox for inclusion and a separate Solo preview action. One scrubber controls every view. Show a checkerboard and light/dark backgrounds to spot transparent edges and halos. The preview and exporter should share render settings for range, scale, crop, alpha, and pass visibility.

| Destination | Default delivery | Useful options |
|---|---|---|
| **2Dope / layered art** | Layered ORA for a still or a pass ZIP with timing for an animated handoff. | All layers or a chosen subset. Rebuild the animation tracks through the planned return importer. |
| **Video / compositing** | Combined PNG sequence or an all-pass PNG ZIP with matching frame numbers. | Transparent background, selected range, or a lightweight video review copy once supported. |
| **GDevelop** | Numbered transparent PNG frames for a named animation. | Loop, frame range, origin, and a short import card with timing. Keep one cell size and origin across frames. |
| **Godot / generic game sprite** | Fixed-grid PNG sprite sheet with transparent cells and a companion JSON manifest. | Named clips, loop, FPS, frame range, grid size, and center or bottom-center pivot. Provide a PNG-frame alternative. |

Reuse 2Dope's existing GDevelop frame pack and sprite-sheet conventions where they fit. For games, show a looping preview at the exported pixel size, with the origin visible. Default to fixed, aligned, untrimmed cells on all animation frames and passes. Keep hold durations in metadata or repeat frames in numbered PNG packs. Keep names, frame numbering, and origin stable when re-exporting a revised sprite. Packed or trimmed atlases can be explored after the first tests, with per-frame offsets and shared bounds for aligned passes. The first manifests record settings for import, and native engine import adapters are later work. [GDevelop Sprite documentation](https://wiki.gdevelop.io/gdevelop5/objects/sprite/) · [Godot 2D sprite animation](https://docs.godotengine.org/en/stable/tutorials/2d/2d_sprite_animation.html)

### What to validate next

- Run a first-use test without narration: open a project, clean a region, solo a matte, and export it. Repeat with a mouse and an iPad or pen display. Check keyboard focus, undo, touch target spacing, and that the canvas stays visible while changing tools.
- Test preview against the actual exported pixels on an irregular alpha edge. Look at the sprite at 1× on a dark and a light background. Verify line, color, and lighting align across the same range and use the same pivot.
- Run a game handoff with one 24 fps loop containing a held drawing. Import the PNG frames into GDevelop and a fixed sheet into Godot. Then revise one pose and re-export. Check for timing changes, origin jitter, or filename changes during replacement.
- Reopen the same editable ZIP on a second computer. Check source files, masks, optional palette labels, timing, last-used export settings, and clear feedback if an imported file needs role assignment or is missing a pass.

### Preserve rough artwork

- **Keep the original brush texture.** Use the actual fill alpha when available. Keep matte edits separate so light pencil, broken lines, and dry-brush edges can remain visible. Default to a pixel matte for grainy art or hair. Offer outline simplification as an explicit option for clean regions.
- **Make selection tolerances visible.** Start from the clicked fill or layer. Show a live tinted overlay and offer softer edges or a small grow/shrink adjustment when paper or anti-aliasing creates a fringe. Any line boost, paper threshold, or gap closing should act on a temporary selection guide. The original art stays editable.
- **Keep the fallback direct.** Students can paint **Add** or **Remove** on the overlay, mark a gap with a temporary barrier, and jump to the next flagged drawing. Reuse a correction on held exposures that reference the same drawing, with an explicit frame override when needed.
- **Test the return trip with real samples.** Use a rough pencil image, textured paint, and a layered animation with shared colors, naming variations, and holds. Check alpha and alignment in 2Dope and one external paint app. Compare the result against the original at print or export size.

## Build order and classroom checks

| Phase | Deliverable | Check |
|---|---|---|
| **1. Flat and clean a single drawing** | Seed a flat from linework, select an existing fill, preview the matte, and paint or erase a correction. | A student can finish a face flat or fix a spill while retaining the original linework. |
| **2. Clean a sequence and reuse colors** | Suggest named regions and swatches across frames, flag problems, and preserve per-drawing edits. Add palette extraction and optional labels. | A hand crossing the face produces a review point. A held drawing needs one correction. Face and Hand can share a swatch and retain separate masks. |
| **3. Light the clean artwork** | Attach the shadow pass to a named matte or let its shape render freely. Add ambient and bounce when shadow correction is easy. | A head turn holds at 24 fps. Clipped coverage stays on the face. Switching to Free reveals the full authored shape. |
| **4. Classroom web beta** | Pages link, sample project, offline build, ZIP save/reopen, and PNG sequence export. | Open a saved project on a second computer and confirm it can be handed in through the intended course workflow. |

Use two test assets: a rough drawing with open lines, stray marks, and two regions that share a color, plus an original two-second shot at 24 fps with a head turn, blink, held drawing, and hand crossing. Record time to the first usable matte, number of manual corrections, and any visible leaks or flicker. For the first class trial, the goal is to finish one drawing or shot with the visible controls and a short sample.

Add a concept-art fixture with textured shading, a large background, and a tiny accent color. Verify that the student can extract usable swatches, recover the accent with the eyedropper, label a swatch and a region independently, recolor a linked part, and reopen the project with labels intact. For compatibility, send the result through the 2Dope pass handoff and open a layered still in one external raster editor. Compare layer roles, alpha edges, palette data where supported, frame alignment, and held exposure timing.
