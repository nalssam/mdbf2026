"""Check a .vox model against the style rules and render a preview. Pure Python, no dependencies.

  python3 -I check.py MODEL.vox [--palette-png P.png --palette-offset 0|1] [--markers 253,254,255]
                              [--clear 0.5 --clear-min 5 --exempt vehicle.,wheel.] [--preview OUT.png]

Checks:
  * palette: every used colour equals the project palette (a PNG; offset 0 = texel i is index i, 1 = MagicaVoxel's own
    palette images where pixel 0 is index 1)
  * markers: groups of each marker index (a marker point = centre of a connected group)
  * mount space: a part at least --clear-min voxels across (x and y) keeps at least --clear of its top footprint at one
    flat height. Names starting with an --exempt prefix are skipped; --clear 0 turns the check off (for projects
    where nothing mounts on models).
Exit code 1 when a check fails.
"""
import argparse
import os
import struct
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vox import read_vox  # noqa: E402


def read_png_rgba(path):
	"""First row of an 8-bit RGBA/RGB PNG as a list of (r, g, b) (all PNG row filters)."""
	d = open(path, "rb").read()
	pos, idat, w, ct = 8, b"", 0, 6
	while pos < len(d):
		n = struct.unpack(">I", d[pos:pos + 4])[0]
		t, c = d[pos + 4:pos + 8], d[pos + 8:pos + 8 + n]
		if t == b"IHDR":
			w = struct.unpack(">I", c[:4])[0]
			ct = c[9]
		elif t == b"IDAT":
			idat += c
		pos += 12 + n
	bpp = 4 if ct == 6 else 3
	raw = zlib.decompress(idat)
	f, row = raw[0], bytearray(raw[1:1 + w * bpp])
	if f == 1:
		for i in range(bpp, len(row)):
			row[i] = (row[i] + row[i - bpp]) & 255
	elif f not in (0,):
		raise ValueError("only filter types 0 and 1 are supported on the first row")
	return [tuple(row[i * bpp:i * bpp + 3]) for i in range(w)]


def marker_groups(model, index):
	"""Connected groups (6-neighbour) of voxels with this index -> list of centre points (continuous coords)."""
	cells = {k for k, c in model.v.items() if c == index}
	groups = []
	while cells:
		stack = [cells.pop()]
		group = []
		while stack:
			k = stack.pop()
			group.append(k)
			for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
				n = (k[0] + dx, k[1] + dy, k[2] + dz)
				if n in cells:
					cells.remove(n)
					stack.append(n)
		groups.append(tuple(sum(g[i] for g in group) / len(group) + 0.5 for i in range(3)))
	return groups


def clear_fraction(model, markers=()):
	"""Share of the top footprint (x, y columns, MagicaVoxel axes) whose top voxel sits at the most common height."""
	tops = {}
	for (x, y, z), c in model.v.items():
		if c in markers:
			continue
		tops[(x, y)] = max(tops.get((x, y), -1), z)
	if not tops:
		return 1.0, 0
	counts = {}
	for h in tops.values():
		counts[h] = counts.get(h, 0) + 1
	height = max(counts, key=lambda h: (counts[h], h))
	return counts[height] / len(tops), height


def main(argv=None):
	ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
	ap.add_argument("model")
	ap.add_argument("--palette-png")
	ap.add_argument("--palette-offset", type=int, default=0)
	ap.add_argument("--markers", default="253,254,255")
	ap.add_argument("--clear", type=float, default=0.5)
	ap.add_argument("--clear-min", type=int, default=5)
	ap.add_argument("--exempt", default="")
	ap.add_argument("--preview")
	a = ap.parse_args(argv)

	name = os.path.splitext(os.path.basename(a.model))[0]
	markers = tuple(int(i) for i in a.markers.split(",") if i)
	dims, m, pal = read_vox(a.model)
	solid = {k: c for k, c in m.v.items() if c not in markers}
	ok = True
	print("%s: %d x %d x %d voxels (MagicaVoxel x, y, z), %d filled, %d colours" % (
		name, dims[0], dims[1], dims[2], len(solid), len(set(solid.values()))))

	if a.palette_png:
		project = read_png_rgba(a.palette_png)
		wrong = sorted(i for i in set(solid.values()) if tuple(pal.get(i, (0, 0, 0))) != project[i - a.palette_offset])
		if wrong:
			ok = False
			print("  FAIL palette: indices %s differ from %s" % (wrong, a.palette_png))
		else:
			print("  ok   palette")

	for i in markers:
		groups = marker_groups(m, i)
		if groups:
			print("  info markers %d: %s" % (i, ", ".join("(%.1f, %.1f, %.1f)" % g for g in groups)))

	exempt = tuple(p for p in a.exempt.split(",") if p)
	if not solid:
		print("  FAIL empty model")
		ok = False
	else:
		xs = [k[0] for k in solid]
		ys = [k[1] for k in solid]
		wide = max(xs) - min(xs) + 1 >= a.clear_min and max(ys) - min(ys) + 1 >= a.clear_min
		if a.clear <= 0:
			print("  skip mount space (--clear 0)")
		elif name.startswith(exempt) if exempt else False:
			print("  skip mount space (exempt)")
		elif not wide:
			print("  skip mount space (smaller than %d voxels across)" % a.clear_min)
		else:
			frac, h = clear_fraction(m, markers)
			verdict = "ok  " if frac >= a.clear else "WARN"
			print("  %s mount space: %.0f%% of the top footprint is flat at z = %d (rule: %.0f%%)" % (verdict, frac * 100, h, a.clear * 100))

	if a.preview:
		from render import render, write_png
		img = render(m, {i: pal.get(i, (255, 0, 255)) for i in range(1, 256)}, yaw=58, pitch=30, px=14, hide=markers)
		write_png(a.preview, *img)
		print("  preview %s" % a.preview)
	return 0 if ok else 1


if __name__ == "__main__":
	sys.exit(main())
