# Shadow Studio 2 soft-edge study

Static REA pass on the local Windows `Shadow Studio 2.aex` from the folder labeled v1.3.0. SHA-256 `9a2de637875c897f7bcbff5693882ba9954ca636ed2e4e3be441e79fd22c83e2`. The plug-in was inspected with REA 7 and Ghidra 12.2. The application was never loaded into After Effects for this pass.

## How the edge is made

1. **Build copies of the source silhouette along the light direction.** The directional setup derives an x/y vector from Angle and Distance. It prepares a sequence of records with independent position, blur radius and opacity values. Radial mode uses scaling about an origin.
2. **Control the three ramps independently.** The setup blends linear progress with a selectable exponential Ease In or Ease In & Out curve. Distance, Softness and Opacity have separate ease strengths. In the Ease In branch, the curve uses base-two exponential easing with explicit handling at the start. Opacity Start and End are scaled by Opacity Master. The tutorial's inverse-square description is a visual analogy. The code found here uses exponential easing for per-copy parameters and Gaussian weights inside each blur.
3. **Blur the mask in two passes.** The first GPU shader takes samples horizontally. The second takes them vertically. Both normalize their weights before writing a single mask channel. Each shader receives a tap count and stride. The shipped Gaussian weight for a normalized tap position `u` is proportional to `exp(-u² / 0.12)`. The directional setup can group samples into up to two reusable blur-buffer groups, in addition to its working targets.
4. **Accumulate the copies.** The inner and radial paths set OpenGL source and destination blend factors equivalent to `new mask = old mask + sample × (1 − old mask)`. A separate fragment shader can invert the sampled mask for the inner-shadow path. The effect works on the mask before applying color or compositing the result with the source.

## What to use in TieDown

Try an opt-in **Directional edge** in Light. Use the part matte or selected shadow mask as the source, shift four or five copies along the light direction, and blend from a short, firmer edge into a wider, fainter tail. Start with **Angle**, **Distance** and **Softness**, using Shadow's existing strength and color. Compare this with the current shape blur at matching peak strength.

Use the same final clip to the visible target part that the shadow-suggestion prototype already uses. The clipping step follows the blur and the mask combination so a face shadow stays off an overlapping hand. Reuse one narrow and one wider blur for the first prototype. Crop temporary masks to the padded part bounds and share the result between preview and export.

The synthetic study compares a hard offset, a single blurred offset and five eased blurred offsets using an original test shape. The five-copy version falls off faster near the edge and retains a small tail farther in. All three synthetic masks had zero coverage outside the visible face after clipping. This was a local CPU illustration with independently chosen settings. Measuring the plug-in's rendered pixels or TieDown's playback performance on the iPad would require a separate test.

## TieDown prototype and student-shot comparison

The beta now offers **Directional Edge** on an additive Shadow shape clipped to a named part. Angle steers five weighted offsets. Distance sets their reach, and Softness sets the blur. The prototype blends two blur masks on a padded crop of the shape, then applies TieDown's part clip. Accepted shadow suggestions also keep their connected-part clip. The five weights sum to one, keeping a solid interior at full mask opacity. The shape and Shadow light still control strength and color. Projects that store the setting use TieDown format v6.

The browser test uses the same three-drawing student shot and accepted cheek shadow as the [shadow transfer comparison](EbSynth-Source-Notes.md#student-shot-comparison). It compared the existing 6 px uniform blur with a 180° direction, 36 px distance and 6 px softness. On drawings 1, 2 and 3 respectively, 8,183, 6,200 and 7,761 mask pixels changed by at least 8 alpha levels. In both modes every drawing reached the same peak alpha of 255, and the directional mask had zero pixels outside the intended part. Turning Directional Edge off exactly restored the old blur. Separate tests checked each control, undo and redo, save and reopen, and matching alpha for PNG and returned 2Dope Shadow layers. Ink, fills, holds and the authored shadow key matched the original review project.

The editable test copy, 2Dope return, and side-by-side image are in the local `work/shadow-proof/` folder. The comparison used desktop Chrome. A classroom iPad run would still be needed to measure playback and inspect its blur fallback.

## Evidence

| Observation | Location |
|---|---|
| Exported `EffectMain` reaches the host render dispatch and selects Normal, Inner or Radial | Entry thunk `0x1800010a5` → `0x180061b70` → `0x18005cde0`. REA directional decompilation `ev_6266901b671f1bacbf1a755d2606dfd76f5fb1cdd6ce6e540a55d9d401d18a61`. |
| Directional sample records, angle vector, independent easing and blur-buffer groups | `0x180054360`, same directional decompilation. Radial recipe `0x1800553f0` and ease helper `0x180061580`, REA `ev_08ecb465142a52ced4601c971e1b34d6563bd397be03551139b14ac9f99c0d62`. |
| Horizontal and vertical blur shaders and their setup | File offsets `0x100990` and `0x100e20`. Code references at `0x180054f72` and `0x180054f9a` inside shader setup `0x180054ed0`. |
| Render loop supplies blur taps, stride and opacity and runs both passes. Inner and radial use alpha-union accumulation | Normal `0x18004f7a0`, Inner `0x180050810`, Radial `0x180052340`. REA render decompilation `ev_c5e718b2626ec431ce6405443950725e2bed718de55b80065e3e4234a9f25de6`. |

The local `work/rea-lighting/` folder has the REA evidence bundle, the synthetic comparison and its generator.
