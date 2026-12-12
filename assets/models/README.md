# bmw-m4-gt3.glb
Optimised web build of `2025_bmw_m4_gt3_evo_g82.glb` (7.1 MB → 1.4 MB, 288 → 29 draw calls).
Rebuild: `node tools/optimize-model.mjs <source.glb> assets/models/bmw-m4-gt3.glb`. Geometry, UVs and textures are unchanged
(textures re-encoded to WebP ≤1024px, vertices quantised, meshopt-compressed). Unit fix: ×100 → metres.
Runtime material tuning lives in `src/intro3d.js` (`npm run build` → `assets/js/intro3d.js`).
