# bmw-m4-gt3.glb
Optimised web build of `2025_bmw_m4_gt3_evo_g82.glb` (7.1 MB → 1.4 MB, 288 → 29 draw calls).
Rebuild: `node tools/optimize-model.mjs <source.glb> assets/models/bmw-m4-gt3.glb`. Geometry, UVs and textures are unchanged
(textures re-encoded to WebP ≤1024px, vertices quantised, meshopt-compressed). Unit fix: ×100 → metres.
Runtime material tuning lives in `src/intro3d.js` (`npm run build` → `assets/js/intro3d.js`).

## Garage (cars that drive across the page)

Between the homepage sections there are "windows" where a car drives across the 3D studio as you scroll; each window shows
the next car in `garage.json` (the list repeats). To add a car: put its `.glb` in this folder and add an entry:

```json
{ "file": "my-car.glb", "name": "Audi RS3", "tag": "Stage 2 · 480 HP", "length": 4.5, "rotY": 0 }
```

- `length`: real length in metres (the model is scaled to it). `rotY`: degrees to turn the model so its nose points forward
  (try 0, 90, 180, -90 if it drives backwards). Wheels roll automatically when they are separate meshes named like
  wheel/tire/rim. Keep each file small (optimize with `tools/optimize-model.mjs`-style meshopt + WebP, ~1–3 MB).
