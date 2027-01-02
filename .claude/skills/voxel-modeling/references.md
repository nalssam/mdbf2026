# Modeling from a reference image

A method that works: know the view, set the scale, trace the general shape, fill it with a real cross-section, then
paint and add character.

## 0. Get the image as a file
- Ask for the image **saved as a PNG file** (or save a pasted one): `scripts/trace.py` reads 8-bit PNGs, no other
  dependencies. A JPG converts on macOS with `sips -s format png in.jpg --out in.png`.
- Keep the reference in the project (e.g. `References/<part id>.png` next to the generator) so the model can be regenerated.

## 1. Know the view before anything else
- Which side is this: left / right / front / back / top / three-quarter? Which way does the subject face in the image?
  (A car's **left side** view has its front on the image's **left**.)
- An image with several views: use only the views the person names; the others may disagree.
- Photos aren't orthographic: measure on the middle of the subject, not its near corners; lenses stretch the ends.
- Map image axes to model axes once, in writing (e.g. image x → model −y, image y → model −z) and stick to it.

## 2. Set the real scale
- Pick one known size (car length, door height, wheel diameter, the project's footprint for the model) and derive metres per pixel.
- Measure landmarks in pixels by **sampling the mask and colours** (front/rear faces, sill, roof line, belt line, wheel
  centres, where an upper part starts). Write them in the spec, so the trace is reproducible.
- Game rules beat the picture: the project's footprint, axle heights, grid and marker rules decide; the image decides
  proportions and character.

## 3. Trace the general shape
- `subject_mask(img, tolerance)`: background from the border; lower the tolerance (≈ 12) when the subject has
  near-white panels on a white background (check the mask preview: it shows what's kept).
- `profile(img, mask, box, metres, voxel, palette, allowed)`: the side on the voxel grid, coloured with the nearest of
  the `allowed` palette entries. Restrict `allowed` to the subject's real colours; leave out light/accent colours so
  sunlit paint doesn't turn into headlights.
- Clean: drop what isn't part of this model (wheels and everything below the sill on a vehicle body, stray roof gear,
  antennas, shadows), `clean_patches()` for text, logos and dirt, and **smooth noisy edges** (a median over a few columns
  of the top line) or a flat roof turns into a staircase.

## 4. Fill it — with a cross-section, never a flat extrusion
- Across the width the game wants (or the front view if one is given), give each height its own half-width: sill tucked
  under, a shoulder step at the belt line, sides leaning in (tumblehome) to rounded roof edges, rounded plan corners.
- Then the layers in front of and behind the skin: glass and grilles set one voxel in; bumpers, lamps, flares standing
  proud (≈ 1 grid voxel). Top surfaces that carry parts stay flat.
- Fill each column solid up to its (smoothed) top.

## 5. Paint and add character
- Faces the view shows (sides) keep the traced colours; the ends take the colours of a column **a little inside** (the
  last image columns are usually shadow, bumpers or a spare wheel).
- Faces the view can't show are painted **by rule**: the roof in the trim colour, a windscreen on the sloped front with
  pillars, a tail with a rear window and lights, an underbody strip.
- A key colour missing from the palette: add it (append-only indices) rather than settling for a wrong hue.
- Never copy text, logos or brand marks; references give proportions and mood.

## 6. Compare and iterate
- Render the **same view** as the reference (`render(..., yaw=…, pitch≈3)`) and put them side by side
  (`sheet([read_png(ref), render(...)], 2)`); also render the views the image doesn't show (three-quarter, top).
- List what differs (proportions first, then colour, then detail), fix, render again. Then hand over with both images
  and ask for the verdict.

## Perspective and concept sheets
- Three-quarter or perspective views can't be traced: model by hand from smooth solids, taking landmarks by eye
  (heights relative to the wheel, where the cabin starts) and the details the sketch is about.
- The sketch's character, the game's car type: a concept that's more closed or taller than the type gets opened up or
  lowered to fit the type (the person decides; ask when unsure).

## Pitfalls seen
- An unconventional car (open bay, exposed wheels, cockpit far back) seen in three-quarter was modelled back to front:
  the end nearest the camera was the front. Say which end is the front back to the person first.
- A side view extruded straight across read as a flat slab ("no depth or curves"); a real cross-section
  (tumblehome, shoulder, recessed glass, proud bumpers/flares) fixed it.
- Off-white panels on an off-white background vanish from the mask at the default tolerance.
- The very last columns of a side view (tail) were shadow and lamp housings: painting the tail face from them gave
  black stripes.
- Highlights on paint matched the headlight colour until lights were removed from `allowed`.
- A one-voxel jitter of the traced roof line made the flat roof a staircase until the top was smoothed.
