# Notes: four 2D lighting/shading tutorials

Background research for [TieDown](TieDown-Build-Plan.md), an app that colors and lights a student's finished 2D animation. This file covers four general 2D lighting tutorials; see [TieDown-Build-Plan.md](TieDown-Build-Plan.md) for the current plan (authoritative) and [Klaus-Tools-Video-Notes.md](Klaus-Tools-Video-Notes.md) for the Les Films du Poisson Rouge in-house tools used on Klaus, which is separate research.

**Source folder:** `D:\Downloads\KLAUS ¦ Lighting Time-Lapse Jesper\Moho 14 Tutorials; Real time effects with the new graphics engine\`. Despite the folder's name (taken from one of the four downloads), this folder holds four unrelated tutorial downloads, each a `(Description).txt` plus an English subtitle file, no video. Parsed from the subtitles directly, 2026-12-13. None of these are Klaus or SPA Studios material; they're general 2D animation lighting technique references, apparently gathered alongside the Jesper time-lapses as background reading.

| Video | Channel | Tool | Approach |
|---|---|---|---|
| "Easy 2D Lighting in After Effects with Shadow Studio 2" | Chunk (Riley) | Shadow Studio 2 (After Effects plugin by Plugin Everything) | A shadow and rim-light effect with adjustable sampling and falloff |
| "How to Automatically Shade Your Animations (EbSynth Tutorial)" | funktilde | EbSynth (free, standalone) | Style transfer: paint one frame fully, propagate it to the rest |
| "Moho 14 Tutorials; Real time effects with the new graphics engine" | Lost Marble (Moho), presented by Víctor Paredes | Moho 14 | A real-time GPU preview engine for masked vector shapes doing the lighting |
| "SHADING IN AFTER EFFECTS - Tutorial" | Ross Plaskow | After Effects, no plugin | Manual duplicate-mask-feather shading, built up by hand, layer by layer |

## 1. Shadow Studio 2 (After Effects plugin)

The local binary was traced in the [Shadow Studio 2 soft-edge study](Shadow-Studio-2-Source-Notes.md). The tutorial below describes the artist's workflow.

- **Replaces the Inner Shadow layer style**, which the presenter calls slow, limited to one instance per layer, and poor-looking because it blurs a single flat silhouette linearly.
- **Sampled falloff (3:14–3:48):** The presenter describes translating and blurring successive samples and shows the steps when Softness is set to zero. The tutorial uses the inverse-square law as an analogy. Inverse-square falloff is proportional to 1/d², and the plug-in's actual spacing, blur and weighting formulas remain unverified.
- **One shadow effect does both shadows and rim light.** Duplicate the effect, spin its angle 180°, change color to white, and it becomes a rim light. Blending mode Add plus reduced softness gives sharp light streaks; Layer Styles cannot do this at all (it produces "blobby masses of white" instead).
- **Linked angle controls:** a preset links the shadow's angle to the highlight's angle, so rotating one rotates the other to the opposite side automatically. Good for keeping a light source consistent across every part.
- **Shadow color in the tutorial:** The presenter uses deep blue with Overlay to shift the hue and increase saturation. Treat this as a look to try against the scene palette.
- **Colorized inner highlight (a second, more advanced technique), used to add a lit-side gradient (not just a flat highlight):**
  1. Duplicate the comp, solo it, fill it black to get a silhouette.
  2. Apply Shadow Studio 2 as an *inner shadow*, white, angled toward the light source, to build a soft falloff map from the edge.
  3. Run that through **Extract** (a luminosity keyer): raise the black point until the dark flat parts key out, leaving a soft white-to-transparent falloff. Max out "Black Softness" for a smooth, gradual cutout.
  4. Apply **Colorama** (a gradient-remap effect) to that cutout, *with "Modify Alpha" unchecked* so the alpha cutout survives. Build a custom ramp: white hot → warm orange (~9 o'clock on the color wheel) → raspberry (~3 o'clock) → fading to black.
  5. Un-solo, set the whole layer's blend mode to Screen.
  - **A Simple Choker at -1** before Shadow Studio 2 cleans up "crunchy edges" on fine linework.

## 2. EbSynth (automatic style-transfer shading)

The supplied source tree is covered in [EbSynth source and occlusion test](EbSynth-Source-Notes.md). The tutorial below describes a separate animation workflow around image synthesis.

- **Workflow:** export the animation as an image sequence (`video/` folder), pick one representative frame — ideally one showing as much of the character as possible (e.g., mid-speech, so the mouth interior is visible) — paint it fully by hand in any raster program (line cleanup, color, shading, highlights, even color grading), save it into a `keys/` folder matching the source frame's filename, then run EbSynth: it propagates the hand-painted style across every frame of the sequence automatically, on the GPU.
- **Quality:** described as having "a whole bunch of artifacts," but captures "intricate details" from the keyframe across the sequence. A full example took under an hour versus the days a hand-painted traditional short can take.
- **Multiple keyframes:** The tutorial generates a sequence from each painted key and crossfades the results in a compositor near the strongest frames for each key. The presenter also describes an After Effects export that sets up those fades. The source snapshot produces one image per invocation.
- **Shading technique used in the painted keyframe itself** (useful on its own, independent of EbSynth): "I never use pure black for my shading. I pick a moderately dark color that fits the scene and add the shading on a multiply layer," plus a separate "shine" or "add" layer for highlights.

## 3. Moho 14's real-time graphics engine

- The [installed 14.2 study](Moho-14-2-Render-Notes.md) traces its Skia/OpenGL viewport and verifies masked gradients and animated blur during playback with Layer Effects enabled.
- **The core change:** The demo shows effects live on the canvas, including blur, shadow, noise, opacity, masking, vector smoothing, gradients and blending. Paredes compares mask previews with Moho 13.5 at 6:21–6:44 and shows a gradient holding during playback at 7:32–7:57. Use these as preview test cases for TieDown and check export parity separately.
- **A character's lighting is just masked vector shapes, same idea as a plain filled rig, nothing exotic:** a "shine" on a nose, a rim light around an ear, a colored wash over part of a background — every one of them is an ordinary vector shape (often a simple circle or oblong) that is masked inside the character or object shape and then given blur, color, blend mode and opacity, all tweakable live. A light is quite literally: **shape + mask-to-part + blur + color + blend mode + opacity**, with no distinct "light" object type.
- **Masking preview quality was a prior pain point**, now fixed: deep/nested masks render live and accurately, where before you had to render or guess.
- A vector-rebuilt character was shown next to the original bitmap/painted version "almost no difference," which the presenter treats as proof the vector-shapes-as-light approach can match hand-painted shading.
- Also shown, less relevant to TieDown: particle layers (smoke, sparks) with swappable blend modes, "liquid shapes" for fire/energy effects, noisy animated vector outlines, smart-bone-driven secondary motion (ear dynamics) — all rigging/VFX territory, out of scope.

## 4. Manual After Effects shading (duplicate → mask → feather)

A from-scratch technique with no plugin, demonstrated on a circle, then a hand, then a full character. The recurring pattern:

1. **Duplicate the base shape**, recolor it (never pure black or pure white — nudge toward red for shadow, warm for highlight).
2. **Mask off the area** the tone should cover, feather the mask (`F` then increase feather amount), and layer it above or below the base as needed.
3. **Build up several of these in a fixed stack**, light to dark, roughly: rim light (very thin mask hugging the silhouette edge, heavily feathered, almost invisible but present) → base color → shade (one per overlapping part) → highlight → cartoony shine (small unfeathered white ovals) → a hue-shift adjustment layer (pushed toward purple/blue, because "in sunlight, shadows are more bluey than black") → a low-opacity dark blue fill layer, masked, for an overall cool cast.
- **Per-part occlusion shading on a hand:** each finger gets its own "shade" duplicate, colored, and masked only where the overlapping finger casts shadow on it (e.g., the thumb's shadow falls on the index finger). Feather amounts are kept consistent across parts, and in one case a feather value is literally **parented to another layer's feather value**, so adjusting one adjusts all linked ones.
- **A cheap rim-light alternative:** duplicate the whole character, make the copy solid white, and nudge it slightly out of position behind the original (rather than masking a thin edge). The sliver that peeks out around the silhouette reads as a rim light.
- **On a full character:** the same pattern repeats per named part (head, ears, neck, legs) — duplicate, recolor, mask, feather — with the neck shadow done via a low-opacity (~30%) blue fill rather than a solid recolor, to tint rather than flatten it.

## What this means for TieDown

| Technique | Relevance |
|---|---|
| Shadow Studio 2's sampled falloff and LAS's editable outer feather contour | These give artists different controls. Shadow Studio changes how opacity tapers along an offset; the LAS demo shows a feather width that can vary at individual points. Use TieDown's current blur as a baseline and compare the two on a cheek and a narrow overlapping part before changing Edge. |
| Linked angle between shadow and highlight | Confirms an idea already implicit in TieDown's Light list: a **"linked angle" or "opposite side" option** between Lit side and Shadow (and separately, Rim) would save students a step and keep a light source physically consistent as they adjust it. Worth adding as a toggle under More on the Light tool. |
| Shadow color defaults to a deep, desaturated hue with Overlay/Multiply, never flat black | Supports the plan's Shadow light having its own color and strength as a default (already planned), and argues for the default Shadow swatch being a dark blue or purple, not black, with a non-Normal blend mode. |
| Colorized inner highlight built from a luminosity-keyed falloff + gradient remap | This is close to a from-scratch version of a **gradient lit-side pass**: a soft falloff map, then a custom multi-stop color ramp across it. TieDown's existing Gradient swatch feature (linear/radial, drag to set direction) could extend to light shapes directly: a gradient-colored Lit side or Rim shape, not just a gradient fill swatch. Consider as a "More" option on a light's color. |
| EbSynth: paint one key frame, propagate automatically, blend keyframes by crossfade | A fundamentally different model from TieDown's (style transfer vs. hand-authored, tracked shapes). Useful mainly as a **contrast case**: EbSynth produces visible artifacts and needs manual crossfade tuning between keyframes, which is exactly the kind of unpredictable, hard-to-correct result TieDown's part-clipped, keyed-shape approach is meant to avoid for students. Could be filed under "Later, only if needed" as an opt-in "auto-shade a key drawing, then review every frame" feature, but only with the caveat that it's never instead of the hand-shape workflow. |
| EbSynth's "pick a key frame with as much of the character visible as possible" | A transferable tip regardless of tool: TieDown's Check/flag system could use a similar heuristic when suggesting which drawing a student should fix or approve first — prefer the frame where the most of a part is visible and unoccluded. |
| EbSynth's own in-key shading advice: never pure black, multiply layer for shade, separate add/shine layer for highlight | Reinforces the plan's existing non-black Shadow default and lit-side/shadow separation; nothing new to change. |
| Moho 14: a light is just a masked vector shape with blur, color, blend mode and opacity — no distinct "light" object | This matches TieDown's Shape model closely already (shape + clip to part + color + strength = a light). Confirms the data model, rather than changing it. |
| Moho 14's point that masking preview quality used to lag the final render, and gradients disappeared during playback until fixed | A direct warning for TieDown: **light-shape previews must be WYSIWYG during scrubbing and playback, not just on a static frame.** Any shortcut that only renders mattes or gradients correctly when paused would repeat Moho 13.5's known complaint. Add an explicit check for this to the testing/pilot material. |
| Manual AE technique's fixed shading stack: rim light → base → per-part occlusion shade → highlight → shine → hue-shift → cool fill | A useful default *stacking order* for TieDown's Light list output, and a concrete worked example of per-part occlusion shading (a shape clipped to one part, keyed only where a neighboring part overlaps it) that TieDown's "Parts" and "Clip to Part" ideas should be able to reproduce directly. |
| Cheap rim light by duplicating the whole character, recoloring it solid white, and nudging it slightly out of alignment | A different, much simpler rim-light method than a feathered edge-hugging shape. Worth keeping in mind as a fallback technique a student could approximate with a Free (not Clip to Part) shape slightly offset from the part's matte, if TieDown ever exposes an offset control on a shape. |
| "Parent the feather amount" to keep several shapes' softness in sync | Supports giving TieDown's per-shape edge/feather setting an optional **link to another shape's value**, so a student shading several fingers or parts with matching softness doesn't have to match numbers by hand. |

### Open questions
- Whether a sampled edge gives students enough control beyond the current blur and the planned point-by-point feather. Compare edge opacity and part clipping at matched softness before selecting an implementation.
- Whether "linked angle" or "linked feather" between shapes/lights belongs in the step-4 core or step-6 "More light" additions. Leaning step 6, since neither is needed for a shot to look correct, only to speed up repetitive adjustments.

## Next REA targets

1. **Shadow Studio 2.** [Static trace complete](Shadow-Studio-2-Source-Notes.md). The shipped Windows plug-in combines eased offsets and per-copy opacity with horizontal and vertical Gaussian blur. Use the documented synthetic comparison to evaluate a directional soft-edge prototype.
2. **Moho 14.2.** [Native trace and playback probe complete](Moho-14-2-Render-Notes.md). The viewport wraps its OpenGL framebuffer in Skia. A masked gradient and animated blur stayed visible during playback with Layer Effects enabled. Use the findings for TieDown's light-shape playback and export comparison.
3. **EbSynth.** The source snapshot is now available. The [source notes](EbSynth-Source-Notes.md) trace guide matching and isolate a hand-crossing-face test. Use the result to judge an opt-in shading suggestion that feeds into Check.
