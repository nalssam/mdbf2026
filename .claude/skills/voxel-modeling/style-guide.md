# Voxel style guide (general craft)

Rules that hold for **every** model, distilled from verdicts in [feedback-log.md](feedback-log.md). Rules for one kind of
model live in its type file ([types/](types/README.md): vehicle cabins, turret heads, wheels …); a project's section may
tighten both.

## Scale and reading distance
- Pick the voxel size from the **gameplay camera**: a voxel should be ≈ 3–6 px on screen at the target resolution.
  Smaller turns detail into noise; bigger loses the shapes. (E.g. a top-down camera 35–40 m away at 40° FOV, 1080p: 0.1 m voxels ≈ 4 px.)
- Judge every model at gameplay distance first, close-up second. If a detail doesn't read at distance, it's texture,
  not shape: keep it 1 voxel or drop it.

- **One scale, or a documented family of scales.** E.g. a building grid plus an art voxel that divides it exactly
  (0.1 m grid, 0.05 m art). Never a part at its own odd scale; a new scale goes into the project section first.
- **No microvoxel noise.** Finer art voxels are for curves, not speckle: if a detail blurs the silhouette at the game
  camera, drop it or make it a flat colour band. Scale noise (grime) with the voxel size; it multiplies when voxels shrink.

## Shape
- **Silhouette first.** The outline must say what the part is before any colour does.
- **Default parts are simple.** A base engine, plate or frame is a clear block with 2–3 features. Busy versions
  (blowers, extra stacks, cages) are *special* parts, rare and clearly named.
- **Mount space** (projects where models carry other models: modular vehicles, builders, kits). Parts that carry
  other parts keep at least **half of their top footprint flat at one height**
  (when they are ≥ 0.5 m across). Detail goes to edges, sides and ends; the middle of the main face stays clean.
  A part covered edge to edge in detail has nowhere to mount anything. (`check.py` measures it.)
- **Round where it reads.** Rounded plan corners, rounded top edges, bulging fenders over an inset body, cylinders for
  barrels and pulleys. Flat boxes read as placeholders. Model shapes as smooth solids in metres (rounded box, cylinder,
  ellipsoid) and voxelise them, so the voxel size can change. A curve needs a radius of 3+ voxels to show.
- **Depth, not extrusion.** A side view pushed across the width reads flat ("no depth or curves"). Give every body a
  cross-section: sill tucked under, a shoulder/crease at the belt, sides leaning in to rounded roof edges; glass set a
  voxel in behind its frames; bumpers, flares, lamps and handles standing proud. Keep the roof/deck tops flat — that's
  where parts go.
- Front is +y in MagicaVoxel. Weapons point +y; plates face −y unless the project says otherwise.
- Odd vs even widths matter on a symmetric grid: an odd-width part centred on an even-width body sits half a voxel off.

- **No smooth meshes among blocks.** Every visible piece is voxels, including running gear, axles, rollers and effects
  that sit on parts. A primitive cube or cylinder next to voxel art reads as a placeholder.
- **Damage shows coherent block interiors** (when a project adds damage looks): broken edges expose plausible inner
  voxels (frame, metal, wiring colours), not random noise.

## Colour
- 3–5 main colours per part plus 1–2 accents (lights, hazard stripes, brass). One body colour family per faction.
- Value contrast over hue contrast: dark metal against a mid body colour reads from far away.
- Grime (rust speckle, scuffs) at 5–8 % of the painted surface, never on glass or lights.
- Hazard stripes and lights are accents: one band per part, not everywhere.

## Markers
- Mount points are marker voxels in reserved palette indices. A marker point is the **centre of a connected group**:
  one voxel = its centre; a pair = the boundary between them. Use pairs for points on voxel boundaries.
- Markers never render, collide or count as mass — keep them inside or just outside the part.

## Consistency across batches
- Keep a compact art bible in the project section: palette, scales, silhouette/proportion rules per part type, lighting
  notes, the mistakes list. A single-asset request stays inside it; don't restyle the set one part at a time.
- Judge every batch at the real display size and camera before close-ups.
- Original designs: references (games, photos) give proportions and mood, never logos or copied designs.

## Approved looks
Kept per type: each type file's *Gallery* section and `gallery/<type>/` (add yours as models get approved).
