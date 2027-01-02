"""End-to-end example: build every recipe with the starter palette, write .vox files, render a contact sheet.

    python3 -I scripts/example.py [OUT_DIR]      # default: ./voxel-example

Then check one:  python3 -I scripts/check.py OUT_DIR/crate.vox --preview OUT_DIR/crate.png
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import recipes  # noqa: E402
from palette import MARKERS, PALETTE, ROLES  # noqa: E402
from render import render, sheet, write_png  # noqa: E402
from vox import write_vox  # noqa: E402


def main(argv):
	out = argv[0] if argv else "voxel-example"
	os.makedirs(out, exist_ok=True)
	models = {
		"crate": recipes.crate(ROLES),
		"barrel": recipes.barrel(ROLES),
		"wheel": recipes.wheel(ROLES),
		"tree": recipes.tree(ROLES),
	}
	images = []
	for name, m in models.items():
		path = os.path.join(out, name + ".vox")
		write_vox(path, m, PALETTE)
		images.append(render(m, PALETTE, px=8, hide=MARKERS))
		print("wrote", path)
	write_png(os.path.join(out, "sheet.png"), *sheet(images, 4))
	print("wrote", os.path.join(out, "sheet.png"))
	return 0


if __name__ == "__main__":
	sys.exit(main(sys.argv[1:]))
