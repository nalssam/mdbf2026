# MagicaVoxel notes

- **Free, closed source** (ephtracy). Its GitHub (`ephtracy/voxel-model`) holds the `.vox` format spec and samples; the
  website repo (`ephtracy.github.io`) is only HTML. No API, no command-line automation — work through files.
- **Axes:** x right, y front, z up (right-handed). Unity importers map (x, y, z) → (x, z, y): MagicaVoxel's front becomes
  Unity's forward without a mirror. Other engines: check once with an axis
  model (a voxel at +x, a longer bar at +y, a column at +z) before modelling a batch.

## Getting models into an engine
- **Direct `.vox` importers** exist for most engines (Unity, Godot, Unreal, Blender add-ons); they keep the palette, so
  one palette texture serves every model. Check how the importer maps axes and scale (voxel → metres).
- **Export from MagicaVoxel** (OBJ or PLY) when there's no importer: open the `.vox`, export, and
  import the mesh. Re-export after every edit, so keep the `.vox` (or the generator script) as the source.
- Markers (reserved indices) must be read and stripped by the importer, or removed before export.

## Files and folders (next to the app; `config/config.txt`, `workspace` block)
- `dir_model` — the model browser's folder. Point it at the project's model folder so the browser lists the project's
  models and saving writes straight into the project (back `config.txt` up first). `$` = the app's folder.
- `dir_palette` — palette images (256 × 1 PNG). ⚠ **Pixel 0 is palette index 1** (pixel i = index i + 1). An engine
  texture where texel i = index i must be shifted by one before MagicaVoxel can use it.
- `dir_xs_shader` — shader brushes (`.txt`). Copy `shaders/vm_*.txt` here; don't repoint it (the built-ins live there).
- In a `.vox` file the RGBA chunk is shifted the same way (entry i = index i + 1).

## Console (TAB, type, Enter; ↑/↓ history)
| Command | Use |
|---|---|
| `mir x` | Mirror symmetry (build half a car) |
| `flood 0` | Remove hidden inner voxels (smaller files, nothing changes visually) |
| `pal mask` | Hide unused palette swatches (focus on the project palette) |
| `rot90 z`, `flip x`, `repeat x 2`, `size x y z`, `shrink` | Turn, flip, tile, resize, fit |
| `xs <shader> <args…>`, `xs -n 3 <shader> …` | Run a shader brush (repeat n times) |

## Shader brushes (`shaders/`, untested until the person tries them in MagicaVoxel)
Shaders read the model and return a new colour index per voxel. `i_color_index` = the current colour; `color_sel(k)` =
the k-th selected colour (shift-select swatches).
| Brush | Run | Does |
|---|---|---|
| `vm_rust` | current = rust colour, select the paint colours; `xs vm_rust 7 1` | Speckles 7 % of those voxels with rust |
| `vm_hazard` | current = placeholder paint, select yellow + black; `xs vm_hazard 2 0` | Diagonal stripes, width 2 |
| `vm_rivets` | current = plate colour; `xs vm_rivets 3 3 1 5` | Rivets every 3 voxels on the −y face, colour 5 (needs empty volume on that side) |
| `vm_seams` | current = panel colour; `xs vm_seams 6 1 0 2` | Panel line every 6 voxels across y, colour 2 |
| `vm_chamfer` | current = colour to soften; `xs -n 2 vm_chamfer 0` | Removes outer-edge voxels (2 passes = bigger bevel) |
