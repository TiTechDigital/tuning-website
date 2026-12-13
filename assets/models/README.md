# bmw-m4-gt3.glb
Optimised web build of `2025_bmw_m4_gt3_evo_g82.glb` (7.1 MB → 1.4 MB, 288 → 29 draw calls).
Rebuild: `node tools/optimize-model.mjs <source.glb> assets/models/bmw-m4-gt3.glb`. Geometry, UVs and textures are unchanged
(textures re-encoded to WebP ≤1024px, vertices quantised, meshopt-compressed). Unit fix: ×100 → metres.
Runtime material tuning lives in `src/intro3d.js` (`npm run build` → `assets/js/intro3d.js`).

## Garage (cars that drive in at every section change)

Between every pair of homepage sections a car drives across the 3D studio as you scroll; each window takes the next car
in `garage.json` (the list repeats). To add a car:

1. `node tools/optimize-car.mjs <source.glb> assets/models/<name>.glb <lengthMetres>` (add `flip` at the end if it drives backwards).
   It scales to metres, centres it on the floor, points the nose forward, keeps the 4 wheels separate so they roll,
   and compresses it (e.g. Mercedes-AMG GT Black Series 13.9 MB → 2.2 MB).
2. Add `{ "file": "<name>.glb", "length": 4.7 }` to `garage.json`.
