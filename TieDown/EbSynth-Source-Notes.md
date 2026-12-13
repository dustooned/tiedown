# EbSynth source and occlusion test

The supplied `ebsynth-master/ebsynth-master` folder contains Ondřej Jamriška's example-based image synthesizer with C++ and CUDA backends. Its command line takes a painted source image and one or more pairs of guides and returns one target image. The animation tutorial shows a workflow around this kind of engine, including choosing keyframes and blending outputs. The supplied command line handles one target per call. Its source has no sequence input, temporal state, keyframe blending or motion estimation between frames.

## How it matches and transfers paint

1. Start with a **style image** containing whatever should travel to the target. For TieDown, this can be a grayscale shadow mask, so the line art and existing flats stay in their own layers.
2. Supply a **source and target image for each guide**. The repository's FaceStyle example uses appearance, soft segmentation and position. The position signal is supplied by the caller. The synthesizer does not calculate a face warp from the images.
3. Build successively smaller image levels. At the coarsest level, initialize a map from each target pixel to a source-patch center. Refine the map by trying propagated neighboring matches and randomized candidates, then carry it to the next finer level.
4. Score candidates with weighted squared differences in the current style and guide patches. Penalize overuse of source patches so one matching patch does not dominate. Overlapping matched patches vote for their source style values, then search and vote repeat. A part label increases the cost of a mismatch; the vote can still cross that part's edge.

## Which controls reach the CPU render

The C API can return the final nearest-neighbor field as source x/y pairs for each target pixel. Those coordinates describe matches. They do not include a confidence score or a temporal track. The CLI writes the synthesized image and does not request the coordinate field.

The CPU backend executes the ordinary weighted-distance search followed by unweighted averaging of overlapping patch samples. The per-pixel target guide modulation, error-weighted voting and convergence-mask branches are active in the CUDA source but disabled in the CPU path in this snapshot. The CLI itself supplies no modulation map and requests plain voting. Any web or CPU port should derive hard mask constraints and confidence from its own output checks.

| Source | Evidence |
|---|---|
| `README.md` and `examples/facestyle/run.bat` | The stated appearance, part and position guide model and one concrete weighting setup. Script weights differ from the explanatory example in the README. |
| `include/ebsynth.h:30–69`, `src/ebsynth.cpp:414–554` | C API buffers, per-channel weights, guide loading and the single output image. |
| `src/ebsynth_cpu.cpp:52–132,269–371,510–655,743–987` | Random initialization, finer-level reuse, weighted matching, source-patch reuse penalty and the executed CPU voting path. |
| `src/ebsynth_cuda.cu:828–1080` | CUDA path for modulation, voting and an iteration mask. This path was read statically. |

The CLI and CPU source SHA-256 values are `12d799bf9ccc5eb4c7875aa7fac58f4d2ea437bf77b97af532fca0430bbb4683` and `2b0a57b070053374520aa75339333b7e42d87671e2f5f10adf8bf7fa25c5d121`.

## Local CPU test

The original CPU source compiled with Zig 0.15.2. A local OpenMP header supplied the two thread-query functions for a single-threaded run. The probe passed a painted grayscale shadow from one 128 × 96 drawing to two new drawings. In one, a hand covers a side of the face. In the other, the hand has moved away. The fixture provided exact visible part masks, local coordinates from its known geometry and a separately drawn reference shadow for each target. A second run produced the same images.

| Guides | Mean absolute alpha error on visible face, crossing | Pixels on the hand with alpha ≥ 16, crossing | Mean absolute alpha error on visible face, hand cleared |
|---|---:|---:|---:|
| Ink | 45.36 | 0 | 0.02 |
| Ink + part labels | 18.75 | 20 | 0.02 |
| Ink + part labels + local position | 3.96 | 94 | 0.03 |

Alpha error uses the 0–255 scale. During the crossing, ink alone misses most of the intended shadow. Part and position guides improve placement on the face, with some spill onto the hand. Multiplying the result by the visible-face matte left zero nonzero shadow pixels outside the face in both targets. This test used synthetic geometry and two independent targets. A separate test would need to estimate the guides from rough line art and compare a sequence for flicker, head turns, and newly visible surfaces.

The local probe script, images and measurements are in `work/ebsynth-research/`. `occlusion_probe.py` generates the inputs and runs the six CPU comparisons. `shadow-transfer-comparison.png` shows each result against the expected mask.

## TieDown prototype

- **Start from an approved drawing.** Transfer a single editable Shadow mask from a selected key. Use the ink and visible part mattes as guides. Compare a part-relative position guide or a warp from a few hand-placed anchors with the ink-and-part baseline.
- **Apply the target matte after synthesis.** Keep the resulting mask in a suggestion layer. Preserve the original pass, hand corrections, erasures and approved drawings. Reuse Check's comparison to review the suggestion before accepting it.
- **Send uncertain drawings to Check.** Start with missing part matches, changes in visible area and disagreement between guides or between two hand-painted keys. Place another key if a turn reveals a part of the face that the source key did not cover.
- **Compare against a simple per-part warp.** Use a held drawing, a hand crossing with the face reappearing and a head turn. Keep the patch transfer only if it improves edge placement or reduces the number of manual corrections.

## Student shot comparison

One existing painted 2Dope shot supplied the source and two later drawings. Both methods used the same face region and final connected-part clipping. The first drawing got a test cheek shadow, and the two targets were hand-marked against the art before running either method. These reference masks are test annotations, not student-authored shading. A correction region is a connected area of at least 32 pixels where the proposed alpha needs to rise or fall by at least 64 on the 0–255 scale.

| Method | Correction regions across two targets | Pixels needing correction | Pixels outside face after clipping |
|---|---:|---:|---:|
| Warp authored shadow shape | 3 | 1,909 | 0 |
| EbSynth with ink, part and position guides | 6 | 4,871 | 0 |
| Warp using the same already-clipped bitmap supplied to EbSynth | 7 | 3,381 | 0 |

The geometry-based warp can carry the authored edge beyond the visible outline of the source and then use the target face to clip it. It gave the cleanest results on this shot. The direct bitmap comparison illustrates why the recommendation depends on TieDown having editable shadow geometry. The test covers one modest face change over two target drawings. It gives no estimate of how much work a different shot or larger turn would need.

The local beta prototype uses a selected Shadow shape on its last manually keyed, approved drawing. In Light, **Suggest shadows** follows the named part on later drawings, then opens Check for a before-and-after review. Accepted suggestions affect only their target exposure. Pending suggestions stay in the project, and the normal export renderer uses accepted suggestions. Manual keys at a target take precedence. Browser testing on the same shot verified approval, preview, accept, skip, undo/redo, save/reopen, and the returned 2Dope matte. The source ink, paint and holds were checked against the imported file. The test script and measurements are in the ignored local `work/shadow-proof/` folder.
