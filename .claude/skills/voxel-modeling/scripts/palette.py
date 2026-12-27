"""Starter palette: a small, neutral palette with every colour role the recipes use. Pure Python, no dependencies.

Use it when a project has no palette of its own yet, or to try the recipes straight away:

    from palette import PALETTE, ROLES
    m = recipes.crate(ROLES)
    write_vox("crate.vox", m, PALETTE)

A real project should own its palette (append-only indices; see templates/project-section.md) and its own role map.

    python3 -I palette.py OUT.png [--offset 1]   # palette image; --offset 1 = MagicaVoxel's (pixel 0 is index 1)
"""
import os
import sys

# index: (role, (r, g, b)). Indices are append-only: never renumber, only add.
ENTRIES = {
	1: ("body", (64, 112, 150)),          # painted metal
	2: ("body_dark", (42, 76, 104)),
	3: ("metal", (110, 114, 122)),
	4: ("metal_dark", (52, 54, 60)),
	5: ("steel", (170, 176, 184)),
	6: ("rubber", (36, 36, 40)),
	7: ("tread", (60, 60, 64)),
	8: ("glass", (70, 116, 140)),
	9: ("light", (255, 228, 150)),
	10: ("accent", (232, 178, 40)),
	11: ("accent_dark", (30, 30, 32)),
	12: ("wood", (164, 116, 70)),
	13: ("wood_dark", (112, 76, 44)),
	14: ("leaf", (98, 156, 72)),
	15: ("leaf_dark", (62, 110, 52)),
	16: ("bark", (90, 64, 44)),
	17: ("stone", (132, 128, 120)),
	18: ("stone_dark", (88, 86, 82)),
	19: ("rust", (128, 74, 40)),
	20: ("brass", (198, 152, 68)),
	# markers: reserved indices at the top of the palette; they never render (see style-guide.md, "Markers")
	253: ("marker_pivot", (255, 0, 255)),
	254: ("marker_attach", (0, 255, 255)),
	255: ("marker_axle", (0, 255, 0)),
}

PALETTE = {i: rgb for i, (_, rgb) in ENTRIES.items()}
"""Palette index -> (r, g, b), for write_vox / render."""

ROLES = {name: i for i, (name, _) in ENTRIES.items()}
"""Colour role -> palette index, the `P` every recipe takes."""

MARKERS = (253, 254, 255)


def rows(offset=0):
	"""The palette as one 256-pixel row; offset 1 puts index i at pixel i - 1 (MagicaVoxel's palette images)."""
	row = [(0, 0, 0)] * 256
	for i, rgb in PALETTE.items():
		if 0 <= i - offset < 256:
			row[i - offset] = rgb
	return [row]


def main(argv):
	if not argv or argv[0].startswith("-"):
		print(__doc__)
		return 2
	offset = 1 if "--offset" in argv and argv[argv.index("--offset") + 1] == "1" else 0
	sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
	from render import write_png
	write_png(argv[0], 256, 1, rows(offset))
	print("wrote %s (offset %d)" % (argv[0], offset))
	return 0


if __name__ == "__main__":
	sys.exit(main(sys.argv[1:]))
