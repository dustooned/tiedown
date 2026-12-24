# TieDown build plan

Draft 19, 2026-12-23. Background research: [TieDown-Project-Notes.md](TieDown-Project-Notes.md), [Klaus-Tools-Video-Notes.md](Klaus-Tools-Video-Notes.md) and [Lighting-Reference-Tutorials.md](Lighting-Reference-Tutorials.md). Where they differ, this plan wins.

## What it is

A small app that colors and lights a student's finished animation, then hands it back.

**Open → Fill → Check → Light → Send**

| | |
|---|---|
| Users | Students making short films |
| Ready | February 2027 |
| Starts from | Digital only: 2Dope, picture sequences or video. No paper |
| Devices | iPad, pen display, lab PC, laptop, detected automatically (Auto, Lite, Full) |
| Typical shot | 3 to 10 seconds at 24 fps |
| Film path | 2Dope → TieDown → 2Dope → film editor. Picture and video shots can export straight from TieDown |

**Line art belongs to the student.** TieDown does not trace, restyle or smooth it. Brush and eraser cover small touch-ups.

**Not building:** drawing or animating tools, rigging, audio, shot editing, camera moves.

## Projects on Home

Use folders for shots, scenes, or assignments. Drag a project card onto a folder or onto the Projects breadcrumb to take it out. The Move control handles the same filing on a phone or with the keyboard. Folders can be renamed or removed. Removing a folder returns its projects to the main list.

Drop files on a folder card to import them there, or use Import files in the current folder. Project archives can be imported together, including a ZIP of projects. Import stays on Home so students can open the shot they want. Each card can download its editable `.tiedown` copy. Folder placement is stored in the browser library.

## Controls

Each tool works with no setup. Extra settings sit under **More**.

| Tool | Default | Under More |
|---|---|---|
| Fill | Click or drag. One click fills right up under the line, with no white edge | Gap size, grow under line, tolerance, lasso fill (add with Shift, remove with Alt), hard touch-up brush |
| Color | Labeled swatches, eyedropper | Gradient settings, recolor everywhere, one-frame override |
| Matte | Made from the fill | Add, subtract, feather, grow or shrink |
| Check | Next flag, compare with last approved drawing, highlight the flagged region | Sensitivity, lock approved frames, grey view to check light and dark |
| Light | Draw shadow, lit side color, light list, part picker, snap to line | Softness per point, sharp or smooth corners, occlusion, highlight, clip or free, blend, shadow fill |

## Modes and screen styles

**Modes** are the five steps: Open, Fill, Check, Light and Send. The canvas and timeline stay put.

**Screen styles** follow 2Dope's four names, so students already know them. They change how much shows, never the artwork.

| Style | Shows |
|---|---|
| Minimal | Canvas, short tool column, one mode button, panel on demand |
| Simple (default) | Mode tabs, labeled tools, one side panel |
| Studio | Every tool, swatch bar along the top, parts that fold away |
| Classic | Docked panels, layer list and a detailed timeline |

- **Customize:** panel on the left or right, labels on or off, pin and reorder tools.
- The setup saves with the project, so a class template can set it.
- This is separate from Auto, Lite and Full, which are about device limits.
- Build all four as show and hide settings on one layout. Ship Simple first.

## Timeline

It sits under the canvas. It looks and behaves like 2Dope's flipbook, with the plain frame range and playhead seen in the Klaus video.

| Row | Shows |
|---|---|
| Frames | Frame numbers, playhead, start and end of playback. The ends read like the Klaus lighting tool: start, current frame, end, and the total in brackets |
| Drawings | Each drawing stretched across its hold |
| Lights | One row per light that is on, with key diamonds and tracked stretches. Open a row to see its parts. Keys sit on drawings |
| Marks | Amber where a frame needs a check |

**Rows follow the mode.** Fill shows which drawings are still empty. Check shows flags and approved frames. Light shows the light rows. Send uses the start and end as the export range.

**Controls:** play, loop, previous and next drawing, previous and next key or flag, Key, onion skin, before and after. Drag to scrub. Drag a diamond to move a key. Press and hold for copy, delete and smoothing. Pinch to zoom.

**Timing belongs to the student.** Holds from 2Dope are locked. Holds can be changed only for picture and video imports.

**By screen style:** Minimal is one thin frame bar, with a bright tick for each key of the selected shape. Simple shows drawings and the current mode's rows. Studio is the same, with rows that fold. Classic shows every row and part.

**Reuse:** 2Dope's `core/timeline.ts` already handles holds. Its flipbook screen, `ui/flipmode.ts`, is wired into 2Dope, so copy the design rather than the file.

## Bringing files in

One **Open** button and one drop area take everything. The number is the build step that adds it.

| What you drop | What TieDown does | Step | Already in 2Dope or the prototype |
|---|---|---|---|
| `.2dope` | Reads layers, line, fill and timing | 1 | 2Dope |
| TieDown project | Reopens the whole job | 1 | New |
| PNG, JPG or WebP, one or many | One picture, or a sequence in filename order | 1 | Shadow Study prototype |
| ZIP | Looks inside and sorts the contents (below) | 1 | 2Dope's ZIP reader |
| Folder | Same as a ZIP, where the browser allows it | 1 | New |
| Video: MP4, MOV, WebM | Turns it into frames. You choose the frame rate | 5 | 2Dope |
| GIF | Frames with their hold times | 7 | 2Dope |
| PSD or OpenRaster | Layers, with line and color guessed from names | 7 | 2Dope |
| SVG | Line art turned into pixels | 7 | 2Dope |
| PDF | One drawing per page | 7 | 2Dope |
| Reference picture (PNG, JPG or WebP) | **Add Reference Image** opens it for viewing and optional color sampling | 2 | 2Dope Reference window |

**How a file is read**

1. Check the file's contents, not just its name. `.2dope`, OpenRaster and TieDown projects are all ZIPs underneath.
2. For a ZIP, read the list of files before unpacking anything. If everything sits in one folder, step into it.
3. Show what was found, such as "48 frames, line and color, 24 fps", before importing.

**Inside a ZIP or folder, checked in this order**

| Found | Result |
|---|---|
| `project.json` | Opens as a 2Dope project |
| One or more `.2dope` files, including one ZIP inside another | You pick a shot |
| 2Dope's `export.json`, which sits one folder down | Line, color and timing from its passes. The combined pass is only a preview |
| Numbered pictures | A sequence. Several name groups are listed separately |
| Folders named `lines`, `fills`, `color` or `matte` | Matched to those layers |
| A mix, or anything unclear | A list with thumbnails, and you choose |

**Sequence checks**

- `frame2` sorts before `frame10`.
- Missing numbers and different sizes are reported before import.
- Numbering can start anywhere, such as 1001.
- Identical frames in a row become one held drawing, so it is fixed once.
- The frame rate starts at 24.
- Line art on a transparent background can be filled right away. A white background is removed first (step 5), with a preview.

**Not read:** HEIC photos (outside Safari), TIFF, EPS and ProRes video. TieDown says so and asks for PNG, JPG or MP4. Audio files are ignored.

**Safety:** unsafe file paths and oversized ZIPs are refused, hidden system files are skipped, and nothing inside is ever run.

## Palette

- **Quick add:** use the eyedropper on the artwork or in the Reference view to add a swatch. Hold one key to use it without switching tools.
- **Suggest Swatches:** explicitly ask for a short set of colors from the reference image. Sampling a selected area can follow the initial viewer.
- **Labels:** name swatches and parts, such as "Skin" or "Face". Renaming never breaks fills.
- **Gradients:** make a swatch a two-color blend, linear or round. Drag on the canvas to set direction and length. Add more color stops under More.
- **Shadow tone (optional, under More):** a swatch can carry a second color, its own shadow tone, picked by hand or filled in all at once by an **Auto shadow tones** button that darkens and desaturates every swatch. Edit any tone afterward. A swatch with no shadow tone set just has none; nothing is required here for Simple shading to work. See **Shadow color** under Lighting.
- **Fast use:** number keys pick swatches, taps work on iPad, and changing a swatch updates every fill linked to it.
- A gradient stays attached to its part across frames, with a one-frame fix when needed.
- The palette saves with the project and can be loaded into another shot.
- Going back to 2Dope, gradients arrive as painted color. They stay editable in the TieDown project.

## Reference views

- **Reference images:** a separate **View Reference** toggle in Fill and Light opens a panel like 2Dope's Reference window. Use **Add Reference Image** to pick or drop concept art, a color script, or any supported still. The panel docks beside the canvas on wider screens. On smaller screens, students can move or hide it. Fit, zoom and pan work independently of the drawing.
- **Color sampling:** opening or closing the viewer leaves the palette as it is. The eyedropper and **Suggest Swatches** are separate actions. Save the reference image inside the `.tiedown` project so it can reopen on a second device. Keep it out of the returned precomp and rendered exports.
- **Scene background:** a separate **Show Background** toggle previews the scene behind the working drawing in Fill and Light. Use the background from the 2Dope shot when TieDown can display it, or let the student pick a still to preview in its place. This preview helps students judge colors and shadows. The original 2Dope background stays in its source layer.

The Reference viewer passed browser tests for touch sampling, zoom and pan, moving the panel on smaller screens, and docking beside the canvas. A saved reference reopened after a fresh load and stayed out of both PNG and 2Dope exports.

## Lighting

Based on the two Klaus (SPA Studios) Jesper lighting time-lapses and the demo of LAS, the light and shadow tool used on Klaus (see [Klaus-Tools-Video-Notes.md](Klaus-Tools-Video-Notes.md)).

1. **Shadow and lit side first.** Draw the shadow by hand on a chosen part, and pick the color of each side. Check shape, strength and color before animating. A thin lit edge left by the shadow already reads as a rim.
2. **Then ambient, then rim.** Bounce comes last.
3. **Keep it simple.** One clean shape is often enough.

| Control | What it does |
|---|---|
| Light list | Lit side, Shadow, Ambient, Rim and Bounce, each with color, on/off and strength. Occlusion and highlight under More. LAS uses the same fixed list per character (it calls the lit side "Sunny-Side") with a few more types, so the list stays fixed and named rather than free layers |
| Shadow color | Two modes, picked per project. **Single color** (default): the Shadow light has one color and strength, same as the Klaus LAS build, and it tints every part the shape covers. **By swatch** (under More): each swatch's own shadow tone is used instead, so a red coat and tan skin shadow in their own hue, as in the newer LAS build's palette. A swatch with no shadow tone set falls back to the light's single color, so switching modes never breaks a shot or loses data |
| Shadow fill | One slider per character that lifts every shadow toward the base color. LAS has this as "Shadow-Fill". Under More |
| Shapes | Start from a circle, a square or clicked points. The Points tool starts with a limit of 8 corners and offers 4, 6, 8 or 12. Each light holds a stack of shapes. Each shape has its own strength and opacity, and adds or removes |
| Corners | Each shape is smooth or sharp-cornered, switched per shape (LAS: "tangent") |
| Snap to line | Points and Corners snap to nearby ink on the current drawing's line layer. A teal ring shows the target. Turn it off in Light or hold Alt or Option to place a point freely |
| Parts | A shape stays inside the chosen part. Students name their own parts: face or hair, a material such as gold buttons, or the whole character |
| Part view | Black background, lines in a dim color, the chosen part in white, as in LAS. For picking parts and checking fills |
| Edge | Hard to soft, set for the whole shape. Under More, an outer edge line with its own points sets the softness point by point. Its points follow the shape's points unless unlinked (LAS: "feather" and "point-feather link") |
| Keys | Move the whole shape or drag individual corners to key a new pose. Keep the corner count and order fixed across keys so TieDown can interpolate the outline between drawings |
| Suggest a shape | The light orb or rim proposes a starting shape the student can edit |
| Track | A shape follows its part's matte, switched per shape (LAS has a per-shape tracking mode and a "magnet" switch; what they do exactly is not shown). Lost tracking goes to the review queue |
| Scene colors | Save a set of light colors and reuse it on other shots |

**Simple by default, complex by choice.** A student starts in Single color: pick one shadow color and strength and the shot is shadowed. A student who wants shading closer to painted cel work switches the project to By swatch under More, then sets or auto-generates a shadow tone for each color they use. The two modes share the same shapes, keys and tracking; only where the color comes from changes, so switching back and forth costs nothing.

**Light moves when the drawing moves.** On a held drawing the light holds too. The first time-lapse's before-and-after clips behave this way, and it lets the light layers share timing with line and color.

Use **Show Background** in Fill and Light to judge colors against the scene. Use **View Reference** to keep separate concept art or a color reference in view.

Following the part's matte should handle movement, size and tilt. Head turns will still need keys. This is untested, and the Shadow Study prototype only tracks sideways and up-down movement.

## 2Dope files

TieDown opens and saves `.2dope` files, so line, fill, layers and timing are read directly.

**Pick the layers.** In Fill or Light, turn on **Show live 2Dope scene** to see the original layers play around the working character in their native order. **Switch 2Dope layer** moves between editable characters in one TieDown project and preserves their individual work. The original is needed for live context or adding a layer. Saved layers can be switched offline. In Send, **Send all project layers to 2Dope** returns every editable layer in a single copy with the original scene around them. **Add to or update a returned 2Dope copy** still works one layer at a time.

Each chosen layer stays a plain layer, unchanged and hidden. Its own **TieDown** precomp sits directly above it, holding line, light layers and color.

- Other layers stay where they are.
- Saving copies the source layer's timing and movement to the precomp. Changes made to them later in 2Dope reach the precomp at the next save from TieDown.
- Saving again updates the precomp, and asks first if it was edited in 2Dope.
- TieDown will not save over a file version it does not know.

**When the animation changes.** Open the revised source alongside the saved TieDown project. Match unchanged drawings even if their holds or positions changed. Keep their fills and lighting work with the drawing, and send changed, new or ambiguous matches to Check. Show what carried over before exporting a revised copy. Keep precomp replacement separate so a refresh can ship without overwriting a 2Dope project.

**Keep both files.** The `.2dope` holds the finished layers. The TieDown project holds the editable shapes. Without it, light comes back as pictures only.

**Preserve imported paint.** The beta keeps gradients, soft edges, transparency and colors outside the initial 24 editable swatches. An untouched drawing reuses the original fill PNG when sent back to 2Dope. Older TieDown projects keep their saved edits and palette. Paint the old importer discarded can be recovered from the original `.2dope` through a separate recovery workflow.

The beta can export a new `.2dope` copy with Line, Color and the light passes in a precomp. The original layer is kept and hidden in the copy. Chrome downloads from seven local student shots passed 2Dope's project reader, and one copy opened through its normal import screen. A targeted test passed for an existing clipped layer above the original and for keyed position. Enabled Affect ink passes travel in the raster Line, with independent cels when the same source drawing appears under different light keys. Refresh source makes a distinct TieDown project. Send can replace a precomp in a returned copy and retain the old precomp in its bin.

## Separate layers

Line, color and each light type (lit side, shadow, ambient, rim, bounce, occlusion, highlight) stay on their own layer, so effects can be added to any one of them.

- **In 2Dope:** they are sublayers inside the TieDown precomp, with blend modes already set.
- **In other programs:** each exports as its own transparent PNG sequence with matching frame numbers, already clipped to the color. A short note in the folder lists the stacking order and blend modes.
- MP4 and GIF are flattened. They hold TieDown's layers only, without 2Dope's background, camera or effects. For finished clips of a 2Dope shot, send it back to 2Dope and export there.

**Export switches.** The export window has an on/off switch for each layer: line, color and each light type.

- The preview follows the chosen format and its layer switches. For the February 2Dope workflow, match both Lit side and Shadow to the result in 2Dope. Show which passes a format can carry, and send unsupported passes as PNG layers. Check the same frame in TieDown's export preview and the reopened file, including Color off and a held drawing.
- Presets: **Everything**, **No lighting**, **Lighting only**.
- For 2Dope, a switched-off layer is still included, just hidden, so it can be turned back on. Color is set to 0% opacity instead, so the lights still show. For PNG, MP4 and GIF it is left out.
- Switches change the export only. The project keeps every layer.

## Getting it right the first time

These cases were identified by reading 2Dope's code. The round-trip results above establish which cases have been tested so far.

**Reuse**

- `fill/fill.ts` already does click and drag fill, gap closing and growing under the line. Start there.
- 2Dope's linked art layers keep separate layers on the same timing. Use them inside the precomp.

**Traps to design around**

| What the code does | What TieDown must do |
|---|---|
| A hidden base layer also hides everything clipped to it | For "color off", set color to 0% opacity instead of hiding it |
| Saving in 2Dope drops any extra information it does not recognize | Keep TieDown's settings in its own project file |
| Vector lines are stored apart from the line picture | Draw them with 2Dope's code before filling |
| Fill finds lines by transparency | Remove white backgrounds from pictures and video first |
| Line and color parts can have their own tint, gradient, opacity and offset | Carry those into the precomp |
| Other layers can be clipped to the student's layer | Test this case before hiding the original |
| The source layer can have its own effects, masks and blend mode | Copy them to the precomp, or say which ones TieDown cannot carry |

**To try first:** can the precomp's Line layer point at the student's own drawings? Their line would never be copied, and later line edits would show up by themselves.

**First proof completed:** the beta returns a precomp with Color and a clipped Shadow. Tests checked timing, movement, clipping, preserved source assets, and hiding Color while leaving Shadow visible. Changing a source drawing and rematching it in TieDown still needs a workflow and test.

**Test material:** the first round trip used seven local student `.2dope` shots. For the next pass, add a short digital line-art video and shots with a head turn, blink or hand crossing the face.

## Build order

**February core: steps 1 to 5.** A 2Dope shot, a picture sequence or a video gets filled, checked and shadowed, then goes back to 2Dope or out as PNG layers or MP4. Simple screen style only.

| # | Build | Done when |
|---|---|---|
| **1. Open and save** | `.2dope`, image sequence and ZIP import, preserve existing paint, layer picking, timeline (drawings, holds, play, start and end), autosave, project file, device detection, Simple screen style | A 10-second shot goes into TieDown and back to 2Dope intact. The student can move the saved project from an iPad to a lab PC |
| **2. Fill** | Click and drag fill, gap closing, part view, undo, whole-area eraser, independent reference viewer and scene background preview, eyedropper, labeled swatches, gradients | A student opens a reference, samples a color, and paints a gradient. They can clear an accidental fill and its lighting matte with one tap and keep the line art |
| **3. Check** | Repeat fills and preserve hand corrections and approvals. Compare fill flags with the last approved drawing. Compare lighting flags side by side with a short playback loop, open the light key, or dismiss an intentional change. Rematch fills and light when the source is revised | A blink and a hand crossing the face exercise the flags. The student can see which region needs checking. Repeat preserves hand corrections and approvals. Revising one drawing sends it to Check and keeps the work on the other drawings |
| **4. Shadow** | Lit side and Shadow in Single color mode, custom shapes with corner editing at keys, Part view in Light, snap to line, format-specific export preview and switches, PNG layers, web link | A hand-drawn shadow follows a head turn with a few keys. The reopened 2Dope file matches the preview for the core lighting passes |
| **5. Pictures and video** | Video import, white background removal, set holds, MP4 export. Use a compressed digital line-art clip to test the import and fill together | The clip can be filled, checked and shadowed, then opened in the class film editor at the expected dimensions, frame rate and duration |

**After the core, in this order**

| # | Build | Done when |
|---|---|---|
| **6. More light** | Ambient, rim, bounce, occlusion, highlight, tracking, shape suggestions, scene colors, point-by-point outer edge, shadow fill, By-swatch shadow color and Auto shadow tones, linked angle (a light mirrors another's angle to the opposite side), linked edge softness between shapes | Ambient and rim sit on a shadowed shot, a tracked shape stays on its part, switching a shot to By swatch shadows it per color without redrawing a shape, and linking the Shadow's angle to the Lit side keeps them opposite as either one turns |
| **7. Extras** | Other screen styles and Customize, GIF, PSD, OpenRaster, SVG and PDF import, GIF export, before and after, offline copy | Each screen style opens the same shot |

If time runs short, drop step 7, then step 6. If the core itself looks at risk, decide what gives at the step 2 check.

**Corner editing proof:** draw a small custom shadow and use **Corners** to drag an existing handle on another drawing. Keep corner count and order fixed across keys. The built-in head turn passed this workflow with simulated tablet taps, Undo and Redo, save and reopen, and Shadow export at frames sampled across three holds. Placement, dragging and free placement with Snap to line passed on the head turn and one local student shot. Repeat the workflow on a physical iPad.

**Light gradient proof:** a shape can use the light's colour and a second stop in a straight or round gradient. On the three-drawing student cheek-shadow shot, PNG captures from Light playback, Check playback, and paused scrubbing matched the combined PNG at frames 1, 7, 12, 19, 25, and 51. Regular blur and Directional Edge both stayed within the part on all three drawings. Save and reopen kept the gradient and the existing holds. This check ran in desktop Chrome.

**Held-frame reuse:** desktop Chrome recomposed the artwork three times across the 72-frame shot in both Light and Check, down from 72 times. Scrubbing all 72 frames produced the same counts. TieDown reused the composed canvas during the 11-, 13-, and 48-frame holds. A gradient edit on frame 7 refreshed the artwork and the next frame reused it. After the edit, nine matching PNG captures from playback and paused scrubbing matched the export pixel for pixel, including both sides of each drawing change. With the original gradient settings, all 360 exported PNGs were byte-identical before and after the workspace change.

**PNG export reuse:** Send encodes each selected layer once per exposure and writes a numbered PNG for every frame of the hold. On the same 72-frame shot, Chrome encoded 15 PNGs instead of 360. All 360 output PNGs matched the earlier export byte for byte, with the same filenames and order. A range starting midway through a hold also matched with layers disabled, and two exposures using the same drawing produced different shade when their shape keys differed.

**Curve and fade prototype:** tap for a sharp point or drag while placing a point to draw a curve. The editor keeps the shape edge solid and shows a dotted guide for the approximate fade before clipping. A blue handle controls the shape's softness. Curve handles can be edited at keys, and the light renderer uses the curved outline in preview and export. Projects with curved keys use version 8. The existing polygonal student shot still produced all 360 byte-identical PNGs.

**Lighting review proof:** the planted shadow jump on the 72-frame student shot opens frames 11 and 12 at the same crop and loops frames 6–17. Edit light key opens the selected Shadow shape at frame 12. A dismissal survived rescanning and reopening, and Restore flag brought it back. On a second student shot with a blink, a steady hood shadow produced no lighting flags. A planted flicker on the blink was flagged once at frame 13, and the loop included the recovery at frame 18. Both were tested in desktop Chrome. Repeat with students to see how easily they identify and fix the change.

**Shaded ink round trip:** the 72-frame student shot returned to 2Dope with its 11-, 13-, and 48-frame holds. Each timeline frame selected the expected ink cel, and rendered ink on all three drawings matched the TieDown preview within canvas rounding, with identical stroke opacity. A 29-frame student shot reused one drawing at two light keys and got two different ink images. A separate trimmed fixture retained vector tweening and animated Line opacity. The original assets stayed byte-identical, and the Send download opened through 2Dope’s normal import in desktop Chrome.

**Send preview proof:** the 2Dope preview matched six reopened frames on the 72-frame student shot in each of three settings. The settings covered all selected layers, Color off with lighting visible, and lighting off. Lit side is baked into Color with its Soft Light blend when both are enabled. The standalone Lit side pass is visible when Color is off.

**Source refresh and update proof.** Unchanged drawings kept their fills, ownership, approvals and remapped keys. Changed and ambiguous drawings appeared in Check. Updating a returned copy preserved the surrounding layers and original assets, retained the previous precomp in the bin, and passed 2Dope’s desktop import.

**Video proof.** A compressed 320 × 240 line-art clip at 24 fps passed white removal, Fill, Check, Light and MP4 export. The reopened MP4 measured 24 frames at 24 fps over one second. A local student video imported at 12 fps as 36 frames at 960 × 540. The class film editor still needs a check.

**Scene and matte proof.** A background still reopened with a separate colour reference, showed in Fill and Light, and stayed out of Send and the PNG export. On a separate two-drawing fixture, a per-drawing gradient and inward matte feather survived reopening, preserved the neighbouring swatch and produced seven numbered PNGs with the expected holds.

**More lighting proof.** On the 72-frame student shot, By swatch, Shadow fill, point feathering, Ambient, Rim, Bounce, Occlusion and Highlight matched the corresponding 2Dope Send preview at the same six frames. A tracking fixture moved to a matching matte, respected a manual key, and reported a gap when the matte disappeared.

**Moving hold and multiple-character proof.** A textured shadow moved during the first student hold. After save and reopen, six combined PNGs from inside the hold matched the TieDown render. Six sampled 2Dope frames matched Send in each of three switch settings. A separate two-character source kept the first returned precomp when the second character was added.

**Live scene proof.** A crossing hand moved in front of the working face at the correct source frame during a seven-frame held drawing. A fill click landed in the translated face and stayed editable beneath the hand. Two layers retained independent edits through a switch and reopened from one `.tiedown` without reconnecting the original. The live view also opened the layered 29-frame student blink shot and kept its 12-, 5- and 12-frame holds. Send preview showed the working layer alone.

**Whole-project return proof.** From the reopened hand-and-face fixture, reconnecting the original and sending all project layers produced one file that opened through 2Dope’s normal import. The returned layers kept their separate edits, placement in the layer stack, and hold lengths. The original assets and background also matched. Updating a visible layer in an existing return kept it visible.

**All edited layers together.** The live scene now plays every edited layer with its own fills, and in Light with its lights, while one layer stays editable. On the synthetic hand-and-face fixture, a shadow drawn on the face showed while the hand was being edited, an erased part of the hand uncovered the painted face, and all nine playback frames matched, including the two before the face enters. It held after save, reload and reconnecting the original. In a rough desktop timing with three 1920 × 1080 layers of 12 drawings, the first pass took about 210 ms per drawing change and later loops about 40 ms, close to one layer alone. A layer that does not fit in memory shows its source artwork, and TieDown names it. That limit and a physical iPad still need a check.

**Additional formats and offline proof.** Desktop Chrome opened SVG, PSD, a two-page PDF, named OpenRaster layers and a numbered 2Dope sequence with its 30 fps manifest. A layered PSD and an OpenRaster frame reopened with named ink and colour. GIF reopened with its timing, a sprite sheet ZIP downloaded, and the production workspace reopened in Chrome with networking disabled.

## Classroom pilot

1. Run a short shot through **Open → Fill → Check → Light → Send** on a lab PC and a physical iPad. Watch a student correct a flagged drawing, key a shadow through a head turn, and open the result back in 2Dope. Compare the result with the export preview.
2. Check save and recovery in the middle of the shot. Save the `.tiedown` on the iPad, copy it and the original `.2dope` to the lab PC, reopen, and select the original when exporting. Check that editable swatches, fills, keys and any saved reference image travel with the project. Play and export a representative 10-second shot on both devices, and record any lost work, unreadable controls, playback stalls or memory failures.
3. Before class, check what students see when importing a layer with vector lines or custom Fill settings. Explain any unsupported artwork or export settings at the point of use, with a path to prepare the shot in 2Dope.
4. **Release check:** open a painted 2Dope shot with more than 24 colors, a gradient and a soft or transparent edge. Return a copy with no edits or new lighting. Compare the returned render with the original at matching frames, including a hold. A 24-frame stress fixture and a 23-frame student shot both passed pixel comparison in 2Dope's compositor after a TieDown save and reopen. Repeat the check on the classroom devices.
5. The latest desktop Check run caught both planted lighting issues. It flagged the shadow jump at frame 12 and the blink flicker at frame 13, with zero lighting flags on the steady blink control. A simulated touch test on the hand-crossing fixture retained a brush correction, an erasure and the earlier approval after saving, reopening and repeating fills. These results cover the test shots. Classroom feedback and device checks are pending.

Use what slows students down in the pilot to order the work on per-swatch shadow tones, automatic tracking and point-by-point feathering.

## Testing the fill and flags

The browser hand-crossing fixture passed in Check. Compare highlighted the face beside the approved drawing. After a brush fix, an erasure, and a save and reopen, repeating again kept both corrections. A separate test caught gradual drift against the last approval. Repeat protects existing paint in older projects, but older saves did not record deliberate erasures.

Repeat now leaves close matches unfilled when size and distance give it several plausible regions. Check names the swatch and Compare outlines the possible areas. The blink fixture with two nearby pockets and the large move fixture with two equal destinations both used to paint one pocket arbitrarily. Both now ask for a decision. The gap, hand crossing, and single moving eye fixtures still behave as expected.

On a half-size comparison against four swatches in the student blink, counting the painted pieces removed two false split flags, one entering and one leaving the blink. Both runs produced the same paint. About 1–2% of the reference paint was still missing at each transition.

Scan shot now uses an approved drawing to identify the expected colour in later closed regions. Check highlights missing paint or paint that leaks into the open background and can zoom to the patch. On the full-size 29-frame student blink, the normal blink and return produced zero fill-coverage flags. The scan located both planted 12 × 12-pixel defects. The hand-crossing fixture passed with the face and hand colours in their intended areas.

An ambiguous Repeat Fills flag can now be resolved in Compare by tapping an outlined area or choosing its numbered button. Undo restores both the paint and the flag. The two-pocket blink fixture kept the chosen fill after save, reopen, and another Repeat Fills pass. A simulated phone tap on the hand-crossing fixture kept the hand paint, brush correction, erasure, and holds.

Check can fill an exact missing-paint patch from the approved swatch. On the full-size student blink it repaired all 144 planted pixels and left the separate leak flagged. Undo restored the gap and its flag, and Redo and save and reopen kept the repair. In the hand-crossing fixture, a simulated phone tap filled 128 pixels around a 16-pixel hand erasure and kept the glove paint.

Check can also clear a marked leak. The marks now reach the ink, so no coloured rim is left behind. In the coverage fixture, clearing the leak kept the face paint and the separate missing-fill flag. Undo and Redo restored both states, and a new scan after save and reopen stayed clear. Repeat Fills left the cleared space empty in a unit test.

- Keep a few test shots with hand-checked mattes, including a head turn, blink, held drawing and hand crossing. Include one picture sequence and one video.
- After each change, count errors caught, errors missed and false flags.
- Compare each region with the last approved drawing to catch slow drift. Use the starting drawing as the baseline until a later drawing is approved.
- Label both frames in the side-by-side review. Highlight the suspect region on the flagged frame and keep the ink visible so students can locate the leak, missing fill or drift.
- Flagging will not be perfect, so students can always play the mattes back and fix them by hand.

## Risks

- February is 7 to 11 weeks away. Recheck the core after step 2.
- Video is in the core and is harder to fill than 2Dope files, because compression blurs the line. Try a real sample during step 2.
- iPad memory is limited, and Safari may ignore canvas blur. Test on a real iPad in step 1.
- Use the same light rendering path while paused, scrubbing, playing, and exporting. Compare matching frames in the step-4 and pilot checks with a soft edge clipped to a moving part, a gradient that changes across exposures, and a held drawing. Measure recomposition during the hold on classroom devices. [Moho 14.2 playback study](Moho-14-2-Render-Notes.md)
- Try Snap to line on rough or faint ink during the pilot. One student shot passed the browser check. Rough sketches and a physical iPad still need a pass.

## Optional delivery and effects

Send offers a layered PSD or OpenRaster for one frame and sprite sheets for the chosen range. Transmission is a clipped pass for translucent and subsurface colour accents. It can follow Shadow coverage. A shape can move during a held drawing while line and colour keep their holds. Greyscale light textures are fixed to the shape and can step through a short image sequence by drawing. Review this texture workflow on an extended shot during the pilot.

## Build notes

- Standalone browser app (Vite, TypeScript) on GitHub Pages. Work stays on the student's computer.
- Reuse from `2Dope\beta`: project files, device and memory handling, masks and video. Check each before relying on it.
- `beta/scripts/build-2dope-scene.mjs` builds the live scene renderer from 2Dope. It was rebuilt on 2026-12-23 from commit `efe6f36`, and the renderer code matched the previous bundle. The script stops if a 2Dope file it bundles has uncommitted edits. Run it again when 2Dope changes how it draws. The vector ink and media code in `beta/src/vendor` still name the older `002ae6d` commit, which is no longer in the repository.
- Held drawings are stored once. Hand edits are kept apart from automatic results, so re-running never erases them.
- Fill references: SPA's Photoshop flatting tips, which show a plain bucket fill leaving a pale edge, and their outline, select, grow and fill routine. TieDown does that routine in one click.
- Lighting references: `Shadow-Study.html`, the two Jesper time-lapses, the LAS demo in "Tools used at Klaus" (Les Films du Poisson Rouge), and four general 2D lighting tutorials (Shadow Studio 2, EbSynth, Moho 14, manual After Effects shading; see [Lighting-Reference-Tutorials.md](Lighting-Reference-Tutorials.md)). SPA's painting time-lapses also check light and dark in grey, and add occlusion and bounce last. Copy the workflow and technique, not any studio's art or screen design.

## Still to decide

- Which film editor students use, and their frame size.
- Which student shots are cleared for use in the classroom pilot.
