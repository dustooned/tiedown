# TieDown build plan

Draft 15, 2026-12-12. Background research: [TieDown-Project-Notes.md](TieDown-Project-Notes.md) and [Klaus-Tools-Video-Notes.md](Klaus-Tools-Video-Notes.md). Where they differ, this plan wins. This file is meant to be read on its own: it does not assume any earlier chat.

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

## Controls

Each tool works with no setup. Extra settings sit under **More**.

| Tool | Default | Under More |
|---|---|---|
| Fill | Click or drag. One click fills right up under the line, with no white edge | Gap size, grow under line, tolerance, lasso fill (add with Shift, remove with Alt), hard touch-up brush |
| Color | Labeled swatches, eyedropper | Gradient settings, recolor everywhere, one-frame override |
| Matte | Made from the fill | Add, subtract, feather, grow or shrink |
| Check | Next flag | Sensitivity, lock approved frames, grey view to check light and dark |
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
| Concept art (any picture) | Dropped on the palette panel as a reference | 2 | New |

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

- **Reference:** drop in concept art and keep it beside the canvas. The app suggests a short set of swatches from it, or from an area you drag over.
- **Quick add:** click the eyedropper on the reference or the artwork to add a swatch. Hold one key to use it without switching tools.
- **Labels:** name swatches and parts, such as "Skin" or "Face". Renaming never breaks fills.
- **Gradients:** make a swatch a two-color blend, linear or round. Drag on the canvas to set direction and length. Add more color stops under More.
- **Shadow tone (optional, under More):** a swatch can carry a second color, its own shadow tone, picked by hand or filled in all at once by an **Auto shadow tones** button that darkens and desaturates every swatch. Edit any tone afterward. A swatch with no shadow tone set just has none; nothing is required here for Simple shading to work. See **Shadow color** under Lighting.
- **Fast use:** number keys pick swatches, taps work on iPad, and changing a swatch updates every fill linked to it.
- A gradient stays attached to its part across frames, with a one-frame fix when needed.
- The palette saves with the project and can be loaded into another shot.
- Going back to 2Dope, gradients arrive as painted color. They stay editable in the TieDown project.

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
| Shapes | Start from a circle, a square or clicked points. Each light holds a stack of shapes. Each shape has its own strength and opacity, and adds or removes |
| Corners | Each shape is smooth or sharp-cornered, switched per shape (LAS: "tangent") |
| Snap to line | Points dragged near a drawn line stick to it, so the shadow edge sits on the student's line instead of beside it. Uses the line layer TieDown already keeps separate |
| Parts | A shape stays inside the chosen part. Students name their own parts: face or hair, a material such as gold buttons, or the whole character |
| Part view | Black background, lines in a dim color, the chosen part in white, as in LAS. For picking parts and checking fills |
| Edge | Hard to soft, set for the whole shape. Under More, an outer edge line with its own points sets the softness point by point. Its points follow the shape's points unless unlinked (LAS: "feather" and "point-feather link") |
| Keys | Change a shape over time. The shape keeps the same points from key to key, so it can be reposed rather than redrawn |
| Suggest a shape | The light orb or rim proposes a starting shape the student can edit |
| Track | A shape follows its part's matte, switched per shape (LAS has a per-shape tracking mode and a "magnet" switch; what they do exactly is not shown). Lost tracking goes to the review queue |
| Scene colors | Save a set of light colors and reuse it on other shots |

**Simple by default, complex by choice.** A student starts in Single color: pick one shadow color and strength and the shot is shadowed. A student who wants shading closer to painted cel work switches the project to By swatch under More, then sets or auto-generates a shadow tone for each color they use. The two modes share the same shapes, keys and tracking; only where the color comes from changes, so switching back and forth costs nothing.

**Light moves when the drawing moves.** On a held drawing the light holds too. The first time-lapse's before-and-after clips behave this way, and it lets the light layers share timing with line and color.

**The background stays visible** while filling and lighting, so colors are judged against it.

Following the part's matte should handle movement, size and tilt. Head turns will still need keys. This is untested, and the Shadow Study prototype only tracks sideways and up-down movement.

## 2Dope files

TieDown opens and saves `.2dope` files, so line, fill, layers and timing are read directly.

**Pick the layers.** A shot may have a background, two characters and effects. The student chooses which layers to fill and light. The rest show as reference and are not changed.

Each chosen layer stays a plain layer, unchanged and hidden. Its own **TieDown** precomp sits directly above it, holding line, light layers and color.

- Other layers stay where they are.
- Saving copies the source layer's timing and movement to the precomp. Changes made to them later in 2Dope reach the precomp at the next save from TieDown.
- Saving again updates the precomp, and asks first if it was edited in 2Dope.
- TieDown will not save over a file version it does not know.

**When the animation changes.** Students will fix drawings after lighting has started. On reopening, TieDown compares the pictures. Unchanged drawings keep their fills and light. Changed and new drawings go to Check.

**Keep both files.** The `.2dope` holds the finished layers. The TieDown project holds the editable shapes. Without it, light comes back as pictures only.

The beta can export a new `.2dope` copy with Line, Color and Shadow in a precomp. The original layer is kept and hidden in the copy. Chrome downloads from seven local student shots passed 2Dope's project reader, and one copy opened through its normal import screen. A targeted test passed for an existing clipped layer above the original and for keyed position. Other light passes still travel as PNG layers. Updating an existing TieDown precomp and rematching revised sources are future work.

## Separate layers

Line, color and each light type (lit side, shadow, ambient, rim, bounce, occlusion, highlight) stay on their own layer, so effects can be added to any one of them.

- **In 2Dope:** they are sublayers inside the TieDown precomp, with blend modes already set.
- **In other programs:** each exports as its own transparent PNG sequence with matching frame numbers, already clipped to the color. A short note in the folder lists the stacking order and blend modes.
- MP4 and GIF are flattened. They hold TieDown's layers only, without 2Dope's background, camera or effects. For finished clips of a 2Dope shot, send it back to 2Dope and export there.

**Export switches.** The export window has an on/off switch for each layer: line, color and each light type.

- A preview shows exactly what will be exported.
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

**Needed to start:** two or three real student `.2dope` files and one short video of digital line art.

## Build order

**February core: steps 1 to 5.** A 2Dope shot, a picture sequence or a video gets filled, checked and shadowed, then goes back to 2Dope or out as PNG layers or MP4. Simple screen style only.

| # | Build | Done when |
|---|---|---|
| **1. Open and save** | `.2dope`, image sequence and ZIP import, layer picking, timeline (drawings, holds, play, start and end), autosave, project file, device detection, Simple screen style | A 10-second shot goes into TieDown and back to 2Dope intact, on an iPad and a lab PC |
| **2. Fill** | Click and drag fill, gap closing, part view, undo, concept-art reference, eyedropper, labeled swatches, gradients | A drawing is filled from a concept-art palette, with one gradient, without changing its line |
| **3. Check** | Carry fills across frames, flag doubtful ones on the timeline, accept, fix or skip, rematch after drawings change | A hand crossing a face gets flagged, and approved frames stay put |
| **4. Shadow** | Lit side and shadow in Single color mode, own parts, shapes with edges and keys, snap to line, export switches, PNG layers, web link | A hand-drawn shadow follows a head turn with a few keys, and the shot ends up in a finished film |
| **5. Pictures and video** | Video import, white background removal, set holds, MP4 export | A short video of digital line art is filled, shadowed and saved as a clip the film editor opens |

**After the core, in this order**

| # | Build | Done when |
|---|---|---|
| **6. More light** | Ambient, rim, bounce, occlusion, highlight, tracking, shape suggestions, scene colors, point-by-point outer edge, shadow fill, By-swatch shadow color and Auto shadow tones | Ambient and rim sit on a shadowed shot, a tracked shape stays on its part, and switching a shot to By swatch shadows it per color without redrawing a shape |
| **7. Extras** | Other screen styles and Customize, GIF, PSD, OpenRaster, SVG and PDF import, GIF export, before and after, offline copy | Each screen style opens the same shot |

If time runs short, drop step 7, then step 6. If the core itself looks at risk, decide what gives at the step 2 check. Run one of your own shots through the core and watch a few students use it before release.

**Next lighting test:** draw a small custom shadow, then drag its existing corners into a second pose. Keep corner count and order fixed across keys. On a head turn, check that the outline interpolates between drawings, stays still through holds, survives save and reopen, and returns in the Shadow pass. Test snap to line after manual corner editing works.

## Testing the fill and flags

- Keep a few test shots with hand-checked mattes, including a head turn, blink, held drawing and hand crossing. Include one picture sequence and one video.
- After each change, count errors caught, errors missed and false flags.
- Flags compare each region with the last approved frame, so slow drift shows up too.
- Flagging will not be perfect, so students can always play the mattes back and fix them by hand.

## Risks

- February is 7 to 11 weeks away. Recheck the core after step 2.
- Video is in the core and is harder to fill than 2Dope files, because compression blurs the line. Try a real sample during step 2.
- iPad memory is limited, and Safari may ignore canvas blur. Test on a real iPad in step 1.
- Snap to line is in step 4 but untested on rough or sketchy lines. Try it on a real student shot early in step 4.

## Later, only if needed

PSD and OpenRaster export, sprite sheets, subsurface and translucent light (LAS has separate skin and non-skin subsurface types), light that moves during a held drawing, texture on a light: a grey picture sequence that breaks up a flat shadow, like the brush-stroke textures Klaus made in a separate tool (MOE) and added at compositing. Any texture must hold steady from frame to frame rather than boil, which MOE's page stresses.

## Build notes

- Standalone browser app (Vite, TypeScript) on GitHub Pages. Work stays on the student's computer.
- Reuse from `2Dope\beta`: project files, device and memory handling, masks and video. Check each before relying on it.
- Held drawings are stored once. Hand edits are kept apart from automatic results, so re-running never erases them.
- Fill references: SPA's Photoshop flatting tips, which show a plain bucket fill leaving a pale edge, and their outline, select, grow and fill routine. TieDown does that routine in one click.
- Lighting references: `Shadow-Study.html`, the two Jesper time-lapses, and the LAS demo in "Tools used at Klaus" (Les Films du Poisson Rouge). SPA's painting time-lapses also check light and dark in grey, and add occlusion and bounce last. Copy the workflow, not the studio's art or screen design.

## Still to decide

- Which film editor students use, and their frame size.
- Where real student drawings for testing will come from.
