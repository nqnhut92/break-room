# 0013 — Code-built office art with one shared material, and a draw budget for phones

- Status: Accepted
- Recorded: 2026-12-26
- Supersedes / superseded by: amends the touch resolution, floor-light and safe-mode details of [0003](0003-direct-rendering.md) and [0005](0005-safe-mode-shadows.md). Direct rendering without a composer, and no real-time shadows in safe mode, remain accepted.

## Context

The office looked dark and uniform, screens were plain blue, hands were stumps, and a hit gave little feedback. Phones had also overheated, and stayed at the display's full rate even when nothing moved. A new look had to cost less than the old one.

## Decision

- Keep furniture, rooms and characters code-built, split into `geometry3d.js`, `furniture3d.js`, `office3d.js`, `screens3d.js` and `characters3d.js`; `scene3d.js` keeps the camera, animation and effects.
- Merge each object into one indexed geometry. Vertex colour holds paint, its alpha holds gloss, and all of them share one material. Characters are one skinned mesh each.
- Bake contact shade, window light and room tint into one floor texture instead of stacked transparent layers.
- Take screen pictures from one atlas, chosen per instance.
- On touch screens: draw at most 60 times a second, 30 when nothing has moved in view for a second, and not at all behind the portrait prompt; lower the resolution when frames run long; refresh high-mode shadows every other frame. Input, networking and simulation do not depend on the draw rate.
- Safe mode is the default on touch and may use up to 1.5 pixels per CSS pixel. A saved choice still wins.

## Alternatives

- Modelled files (Blender, glTF) would add downloads and a second pipeline for shapes that are simple, need three damage states each, and share one material. Not prototyped.
- Normal maps on the floors were dropped: about 0.33 MB and an extra texture read for detail that is hardly visible from the game camera.
- A fixed 30 FPS cap would halve the work but make swings and movement coarser. Dropping the rate only when nothing moves keeps the action smooth.
- Bloom or other post-processing stays excluded, see 0003.

## Consequences

Every measured view submits fewer draws and triangles than before; the numbers are in [Performance](../PERFORMANCE.md#office-revamp-december-2026). The scripts grew by about 18 KB gzipped, against 0.33 MB of removed textures. New furniture needs `whole`, `battered` and `wreck` shapes in code. `makeBodyMaterial()` patches the shader, so its material must not be cloned and the patch needs checking when three.js is upgraded.

Heat, battery use and sustained frame rate on real phones are not established by these measurements. Revisit the 1.5 pixel ratio and the idle rate after a device run.

## References

- [Development](../DEVELOPMENT.md#rendering-and-library-updates), [Performance](../PERFORMANCE.md), [Mobile](../MOBILE.md)
- [Renderer](../../public/scene3d.js), [draw governor](../../public/game.js), [WebGL regression test](../../test/renderer.cjs)
