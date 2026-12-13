# Hunyuan retopology follow-up — butcher hearth and flue

**Finding (2 October 2026).** The butcher hearth (Navoke run #791) and flue (run #802) used 50,000-triangle generated geometry without a retopology pass. Both inputs specified `topology: "Original"`; both exported GLBs contain 50,000 triangles. The flue's download watcher timed out, but the GLB was recovered and validated.

**Cause.** These runs used the project-local `notmonsters.hunyuan-studio.image-to-model` plugin, version 0.3.13, at `C:\Work\Based.NotMonsters\Art\OrnamentalProps\navoke-studio\pipeline.js`. After 50k geometry generation, only `input.topology !== 'Original'` enters Hunyuan's Retopology page, selects Quads or Triangles at Medium density, and generates again. `Original` skips directly to texture painting. Run #791 records `retopology: "Original"`, meaning geometry was preserved, not retopologized. Face count alone would not prove the omission; the input and workflow branch do.

**Plugin location.** The canonical workflow now lives in the standalone `Based.Navoke.Hunyuan` repository. See `Docs/hunyuan-image-to-model-automation.md` there for the current topology options and migration guidance.

**Recommendation.** Require retopology for production models after 50k generation and before texture painting. Select Quads or Triangles at Medium density, and remove `Original` from the production input or make it a separately named explicit opt-out. Keep the second reference upload after retopology. Record requested source faces, actual exported triangle count, and completed retopology mode separately. Update tests to require the Retopology page and three generation submissions: geometry, retopology, texture. Confirm with one live Workflow Lab run and inspect the exported mesh before replacing the game assets.

The current `Hearth.glb` and `Flue.glb` remain unretopologized in commit `0b7e6b80` on `feature/decorate-butcher-shop`. This report makes no Navoke code or model changes.
