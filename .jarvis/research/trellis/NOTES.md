# TRELLIS.2 fit for Umbra — research notes

Date: 2026-12-27
Status: read-only research lane completed; no generation run yet.

## Recommendation

**Hybrid-for-X.** Keep Umbra's procedural merged-bucket prop pipeline as the default. Do not wholesale replace `src/game/level/props.ts` MODELS with TRELLIS.2. The only approved next step is a one-prop, $0 pilot for `sofa` through the official Hugging Face Space, followed by the hard gates below. If the pilot fails, retain TRELLIS only as an art-reference aid.

## Why wholesale replacement does not fit

- TRELLIS.2 is image-to-3D, not a native text-to-3D game-asset pipeline.
- It outputs one textured mesh/material, while Umbra furniture is merged per material slot across the whole level. Per-instance or per-kind meshes would add draw calls and texture memory.
- The HF Space minimum output is 100,000 vertices and 1024px textures; Umbra's current sofa is 972 triangles. Mandatory offline decimation and texture resizing are therefore part of the real pipeline.
- Full-scale use could add up to 39 draw calls for non-throwable kinds, or 65–305 if naively instanced per placement. Texture memory at 1024² for 50 kinds was estimated at roughly 533 MiB with mipmaps.
- Output is not guaranteed watertight, has no rig/skin/animation/part segmentation, and cannot replace procedural ghosts, doors, throwables, or collision contracts without substantial new work.
- Generation requires Linux/NVIDIA-class hardware in the official path (24 GB VRAM requirement). The dev machine has no GPU and GitHub GPU runners do not meet the requirement/free-tier constraint. The HF ZeroGPU Space is the only realistic $0 pilot route identified.

## Approved pilot: sofa only

Why sofa: at most one per map, visually focal, simple closed geometry, and at most roughly +1 draw call if correctly isolated.

Pilot gates:

- Final mesh ≤2,500 triangles (target ~2,200), one mesh/material.
- At most two 512² textures; estimated texture VRAM ≤2.7 MiB with mipmaps.
- Final GLB ≤1.0 MB (target ≤500 KB).
- Cold load added latency ≤150 ms on CI runner.
- No holes or see-through surfaces; floor contact and visual envelope preserved; collision `half` unchanged.
- All inspectors and CI pass; procedural sofa remains fallback.
- Kill rule: after up to three seeds, if geometry/art or post-processed budgets fail, stop and keep procedural sofa.

## Sources

- TRELLIS.2 README: https://raw.githubusercontent.com/microsoft/TRELLIS.2/main/README.md
- TRELLIS.2 model card/API: https://huggingface.co/microsoft/TRELLIS.2-4B and https://huggingface.co/api/models/microsoft/TRELLIS.2-4B
- Paper: https://arxiv.org/abs/2512.14692
- GLB postprocess: https://raw.githubusercontent.com/microsoft/TRELLIS.2/main/o-voxel/o_voxel/postprocess.py
- Official Space: https://huggingface.co/spaces/microsoft/TRELLIS.2
- ZeroGPU quota docs: https://huggingface.co/docs/hub/spaces-zerogpu
- License: MIT for TRELLIS.2 code/model as researched; optional NVIDIA dependencies have separate licenses and should not be introduced without review.
