# Recipes (`scripts/recipes.py`)

Every recipe takes `P`, a **role → palette index** map, so one recipe serves any project palette. Sizes are in metres;
each recipe is built from smooth solids (`sdf.py`) and voxelised at the `voxel` size you pass. Coordinates are
MagicaVoxel's: x right, y front, z up.

Roles used: `body`, `metal`, `metal_dark`, `steel`, `rubber`, `tread`, `wood`, `wood_dark`, `leaf`, `leaf_dark`,
`bark`, `rust`. `scripts/palette.py` maps all of them (`ROLES`) for projects that don't have a palette yet.

| Recipe | Type | Use for | Notes |
|---|---|---|---|
| `crate(P, size, voxel)` | prop | Crates, boxes | Rounded edges, plank lines, dark edge frame; flat top |
| `barrel(P, radius, height, voxel)` | prop | Drums, barrels | Bulged body, two hoops, lid with a bung, rust speckle |
| `wheel(P, radius, width, voxel)` | wheel | Tyres | x = 0 is the outer face (dished rim, hub); turn 180° for the other side, don't mirror |
| `tree(P, height, crown, voxel)` | prop | Trees | Tapering trunk, three-blob crown shaded darker underneath |

`python3 -I scripts/example.py OUT_DIR` builds all of them and renders a contact sheet.

## Building new recipes
- Start from the silhouette: smooth solids in metres (`sdf.py`: `rbox`, `cyl`, `ellipsoid`, `capsule` …, combined with
  `union` / `cut`), or boxes on the grid (`Model.box`), then carve (`box(..., 0)`), then paint details.
- Paint inside the solid function by position (bands, edges, height) rather than as a second pass when you can.
- Keep randomness seeded (`random.Random(seed)`) so regenerating gives the same file.
- After writing one, add a row here (with its type). Once a model is approved, add a gallery image under
  `gallery/<type>/`.
