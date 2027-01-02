---
name: voxel-modeling
description: Make, edit and review voxel models (MagicaVoxel .vox) for games, by model type (vehicle, weapon, character, prop, building …) — generate models from Python code (boxes, smooth solids, parametric recipes), render previews without any app, check them against style rules (palette, markers, mount space), trace reference images, and set up MagicaVoxel (palette, shader brushes, project folder). Use when asked to model or voxelize something, make or fix a .vox file, review voxel art, or set up a project's voxel pipeline.
---

# Voxel modeling

A craft skill built from real feedback. It holds the **general** craft (this folder) and leaves each game's specifics
(palette, voxel size, markers, part list, generator) to a **project section** that lives in the game's own repo.
Never copy a project's specifics into this skill.

Everything runs with plain Python 3.9+ and no dependencies. You don't need MagicaVoxel to make or review a model: the
scripts write `.vox` files and render PNG previews. (`SKILL_DIR` below = the folder this file is in.)

## Start here
**Quick path:** use it when the type file has a *Quick path* section and the project has a template for the type. Read
only (a) the project's rules for the type, (b) the type file's *Quick path* and *Verdicts*, (c) the project's template,
then model, skipping steps 3–5 below. Take the full path for a new type, the first model of a type in a project, a model
that was just rejected, or when the person asks for it.

**Full path:**
1. **Find the project section.** Look for the project's voxel notes (e.g. `docs/voxels.md`, `VOXELS.md`) and
   read them: palette, scale, marker indices, naming, how models reach the engine.
   **No project section?** Ask the person three things: the game camera (how big a model is on screen), the voxel size,
   and whether models carry other models (mount points). Then start one from
   [templates/project-section.md](templates/project-section.md). Until the project has its own palette, use the starter
   palette (`scripts/palette.py`).
2. **Settle the model type** ([types/README.md](types/README.md)). Use the type the person names. If none is named, pick
   the obvious one and say which. If none fits, create a new type file from the template and say so. Read that **type
   file** and the **project's rules for the type**.
3. **Read** [style-guide.md](style-guide.md) (general rules) and the latest entries in [feedback-log.md](feedback-log.md).
   Look at the type's gallery (`gallery/<type>/`, once there is one) for approved examples.
4. **Working from a reference image?** Follow [references.md](references.md) (view, scale, trace, fill, paint, compare).
5. **Pick a recipe** from [recipes.md](recipes.md) (`scripts/recipes.py`), or build from the `scripts/vox.py` and
   `scripts/sdf.py` primitives.

## Workflow for a model
1. **Spec it:** what it is, its real size (→ voxels), its job in play, and what attaches to it.
2. **Generate it from code** (a recipe call or a new function), using the project's role → palette map. Keep the
   generator script in the project, so the model can be regenerated and tweaked.
3. **Render and look:** run `python3 -I SKILL_DIR/scripts/check.py model.vox --preview out.png [palette flags]`, then
   open the PNG. Check the silhouette at gameplay distance, not only up close. (An agent that can't view images reports
   the checker's numbers and asks the person to look.)
4. **Self-review** against the style guide, the type file and the project's rules for the type.
5. **Hand it over** with the preview and ask for a verdict.
6. **Record the verdict at the right level(s)** (see [types/README.md](types/README.md)). General craft goes to
   `feedback-log.md`, plus a rule in `style-guide.md`. Lessons about this kind of model go to the type file's *Verdicts*
   and *Rules*. This game's facts and taste go to the project section. Approved models go to `gallery/<type>/` as a PNG
   with one line of why.

Try it first: `python3 -I SKILL_DIR/scripts/example.py /tmp/voxel-example` builds every recipe with the starter palette,
writes the `.vox` files and renders `sheet.png`.

## Scripts (`scripts/`, Python 3.9+, no dependencies; run with `python3 -I`)
| File | What |
|---|---|
| `vox.py` | `Model` (set/box/cylinder/recolor/remove/place/mirror), `write_vox` / `vox_bytes` (`align` keeps a project's grid lines), `read_vox`, `file_hash` |
| `sdf.py` | Smooth solids in metres (rounded box, cylinder, cone, ellipsoid, torus, capsule) → `voxelise` at any voxel size; `marker` groups at a point. The way to get round shapes |
| `recipes.py` | Parametric models by colour **role** (body, metal, wood, …) from smooth solids: crate, barrel, wheel, tree |
| `palette.py` | Starter palette with every role the recipes use (`PALETTE`, `ROLES`, `MARKERS`); writes a palette PNG for MagicaVoxel or an engine |
| `render.py` | Orthographic preview renderer (z-buffer, AO, shadows, outlines) → PNG; `sheet()` for contact sheets |
| `check.py` | Palette match, marker groups, mount-space share, preview. Exits 1 on failure |
| `trace.py` | Reference images: PNG reader, subject mask, side profile on the voxel grid with palette colours, `clean_patches` (text/logos), trace preview |
| `example.py` | End-to-end example: every recipe plus a smooth-solid prop → `.vox` files and a contact sheet |

## MagicaVoxel
See [magicavoxel.md](magicavoxel.md). MagicaVoxel is free but closed source, with no API, so you work through the `.vox`
file, its `config.txt` folders, palette images (pixel 0 = index 1!) and the `xs` shader console. The shader brushes are
in `shaders/` (`vm_*.txt`).

## Rules for this skill itself
- It holds general craft and type craft only. Project facts (and a project's taste for a type) live in the project.
- Every lesson comes from a verdict and is logged with its date and the kind of project it came from.
- Shaders and scripts stay dependency-free so they run anywhere.
- If this folder is a git repo of your own, commit after recording a verdict or changing a recipe, so the craft is
  versioned.
