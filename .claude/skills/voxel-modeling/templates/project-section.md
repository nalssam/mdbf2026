# <Game name> — voxel section

<!-- Copy this file into your game's repo (e.g. `docs/voxels.md`) and fill it in. The voxel-modeling skill reads
it before every model. Keep it short: facts and taste for THIS game; general craft stays in the skill. -->

## Basics
| | |
|---|---|
| Game camera | e.g. top-down, 40° FOV, 35 m away, 1080p |
| Voxel size | e.g. 0.1 m grid; 0.05 m art voxels (2 per grid cell) — aim for ≈ 3–6 px per voxel on screen |
| Axes | MagicaVoxel: x right, y front, z up. Engine import: e.g. Unity (x, y, z) → (x, z, y) |
| Palette | file + rule, e.g. `palette.py` (append-only indices; never renumber) |
| Markers | e.g. 255 axle slot, 254 muzzle, 253 pivot (never rendered, no collision, no mass) |
| Mount space | e.g. parts ≥ 0.5 m across keep half their top flat at one height — or "none" if nothing attaches to models |
| Files | where models go, naming (`<type>.<id>.vox`), how they reach the engine |

## Colour roles → palette
Map the colour roles your generators use to this palette (the skill's recipes use `body`, `metal`, `metal_dark`,
`steel`, `rubber`, `tread`, `wood`, `wood_dark`, `leaf`, `leaf_dark`, `bark`, `rust`). Start from the skill's `scripts/palette.py` if you have no palette yet.

## Model types
| Type | What in this game | This game's rules for it |
|---|---|---|
| e.g. prop | crates, barrels | sit on the 0.5 m floor grid; one hue family per biome |

## Commands
```sh
python3 -I <generator>.py                         # regenerate models
python3 -I <skill>/scripts/check.py <model>.vox --palette-png <palette>.png --palette-offset 0 --markers 253,254,255 --preview Work/<model>.png
```

## Feedback (this game's verdicts, newest first)
- YYYY-MM-DD — model — verdict — the rule it became.
