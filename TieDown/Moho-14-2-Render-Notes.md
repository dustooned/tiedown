# Moho 14.2 playback rendering

Windows study, 2026-12-13. The native trace and the observations below use `C:\Program Files\Moho 14\Moho.exe`, file version 14.2, SHA-256 `4d4b4ed9192ffd876e1e13ead6fe0e67bde77185f7838f29fdfb424ce4506ef5`. Windows first opened the test with a separate 14.4 installation. I reopened it through the 14.2 executable and repeated the comparison.

## What played in the viewport

I made a local playback probe from Moho's shipped `Tutorial 11.16a.moho`. It runs at 24 fps over frames 1–96 and includes masked groups and gradient fills on the moving character. In the copy, I enabled animated layer effects on `Dragon > Body > inside` and set its blur to `.025`, `.10`, `.045`, and `.025` at frames 1, 28, 54, and 96. The existing gradient stops and handles on that layer are fixed in the document and move with the artwork.

| 14.2 check | Observed result |
|---|---|
| Paused at frame 18 with **Layer Effects** off | The belly stayed inside the character, with hard pale bands visible. **Masked layers** was checked in Display. |
| Same frame with **Layer Effects** on | The same region showed soft orange and peach shading. The square **FX** button in the display toolbar controls Layer Effects. |
| Running playback with **Layer Effects** on | At sampled frames 7 and 25, the gradient shading and softened transitions were visible on the moving character. The shading stayed inside the visible body. **GPU caching** was checked during the probe. |
| **File → Preview** at frame 18 | The completed render preview showed comparable soft shading and visible clipping at the same pose. The comparison was visual, at different display scales. |

The playback probe covers a gradient carried by moving artwork and independently animated layer blur. Pixel parity, all mask combinations, and independently keyed gradient stops remain unmeasured.

## Rendering paths found in the installed binary

| Path | Native evidence |
|---|---|
| Live canvas | `MohoView` constructs an `LM_GLView` and can initialize its OpenGL canvas. At `0x1400312b0`, Moho reads the bound OpenGL framebuffer, creates a Skia `GrDirectContext`, and wraps the framebuffer as a Skia surface through `SkSurfaces::WrapBackendRenderTarget`. The presenter at `0x1403f57b7` flushes and submits Skia work, then calls `SwapBuffers`. |
| Shape clipping | At `0x14038aff0`, Moho saves canvas state and applies antialiased `SkCanvas::clipPath` intersections. One branch walks multiple entries in the active path stack. This establishes a path for intersecting clips. Group-mask add and subtract modes need separate tracing. |
| Gradients | At `0x1405083c0`, Moho transforms gradient geometry and uses the stop data to construct `SkGradientShader::MakeLinear` or `MakeRadial`. The downstream paint helper at `0x14038ba80` binds the shader with `SkPaint::setShader`. |
| Soft edges and layer effects | The blur helper at `0x14002b970` calls `SkImageFilters::Blur`. The layer-effect routine at `0x1406a7bb0` configures Skia paint, image filters and blend mode, and uses `SkCanvas::saveLayer` for isolated compositing. The effect routine at `0x1402017c0` also uses `SkMaskFilter::MakeBlur` and `saveLayer`. |

The trace establishes the OpenGL-backed Skia viewport, antialiased path intersections, paint shaders, and isolated filter layers. The test did not map the full preview renderer, GPU cache keys, or when individual effects fall back to other paths. The probe and REA records are in the local `work/moho-proof/` folder.

## What to use in TieDown

1. **Keep the part matte authoritative.** TieDown already draws and softens the light shape, then multiplies its alpha by the part matte using `destination-in`. Extend that same order to gradient-colored light shapes so Blur and Directional Edge can soften the light without spilling onto a neighboring part. [Light renderer](../beta/src/render/render.ts#L202)
2. **Keep the same light calculation while paused, scrubbing, playing, and sending.** The workspace and combined PNG already use `composeFrame`, and the PNG layers and 2Dope shadow return use `lightLayer`. Keep a gradient on this path and visible by default in Light and Check. In the round trip, compare the rendered 2Dope composite, where the clipping group applies paint opacity. [Workspace](../beta/src/ui/workspace.ts#L260) · [PNG export](../beta/src/io/exportpng.ts#L35) · [2Dope return](../beta/src/io/twodope-export.ts#L155)
3. **Reuse unchanged work on held drawings.** The workspace keeps the current exposure's composed artwork in its existing canvas. It recomposes when the exposure changes or an edit or view change invalidates the frame. The timeline still advances through each frame of a hold. PNG export renders independently so the exported picture can verify the preview. [Playback](../beta/src/ui/app.ts#L116) · [Workspace](../beta/src/ui/workspace.ts#L261) · [Compositor](../beta/src/render/render.ts#L343)

For the TieDown pilot, use a short shot with a moving part boundary, a hold, a light shape that crosses the boundary, and gradient handles that change across exposures. Compare the same frames paused, scrubbed, in playback, and in the combined PNG. Check for edge leaks, clipped gradient endpoints, one-frame lag, and reuse during the hold. Repeat on the classroom iPad. Include the returned 2Dope composite when testing a gradient applied to the supported shadow pass.
