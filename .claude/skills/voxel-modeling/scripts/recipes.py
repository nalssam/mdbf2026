"""Parametric recipes: small generic models built from smooth solids in metres (sdf.py), voxelised at any voxel size.

Every recipe takes P, a role -> palette index map, so it works with any project palette (scripts/palette.py has a
starter map, ROLES). Coordinates are MagicaVoxel's (x right, y front, z up); sizes are in metres. See ../recipes.md.

Roles: body, metal, metal_dark, steel, rubber, tread, wood, wood_dark, leaf, leaf_dark, bark, rust.
"""
import math
import random

from sdf import cyl, ellipsoid, rbox, union, voxelise
from vox import Model


def crate(P, size=0.5, voxel=0.05):
	"""Wooden crate: rounded edges, plank lines, a dark frame on every edge. The top stays flat (things stack on it)."""
	f = size * 0.12
	plank = size / 4

	def solid(p):
		if rbox(p, (0, 0, 0), (size, size, size), corner=2 * voxel, edge=1.5 * voxel) > 0:
			return 0
		if sum(1 for i in range(3) if p[i] < f or p[i] > size - f) >= 2:
			return P["wood_dark"]
		return P["wood_dark"] if p[2] % plank < voxel else P["wood"]
	return voxelise(solid, (0, 0, 0), (size, size, size), voxel)


def barrel(P, radius=0.3, height=0.9, voxel=0.05, seed=5):
	"""Steel drum along z: bulged body, two rolling hoops, a lighter lid with a bung, light rust speckle."""
	rng = random.Random(seed)
	c = (radius + 2 * voxel, radius + 2 * voxel)
	hoops = (height * 0.3, height * 0.7)

	def solid(p):
		z = p[2]
		bulge = radius * (1.0 - 0.08 * ((z - height / 2) / (height / 2)) ** 2)
		hoop = any(abs(z - h) < voxel for h in hoops)
		if cyl(p, 2, c, bulge + (voxel if hoop else 0.0), 0.0, height) > 0:
			return 0
		if z > height - voxel:
			bung = math.hypot(p[0] - c[0] - radius * 0.5, p[1] - c[1]) < voxel * 1.2
			return P["metal_dark"] if bung else P["steel"]
		if hoop:
			return P["metal_dark"]
		return P["rust"] if rng.random() < 0.06 else P["body"]
	w = 2 * (radius + 2 * voxel)
	return voxelise(solid, (0, 0, 0), (w, w, height), voxel)


def wheel(P, radius=0.43, width=0.3, voxel=0.1):
	"""Tyre along x; x = 0 is the outer (detailed) face: tread blocks, dished rim, bright hub. A right-hand wheel is
	this one turned 180° about z, not mirrored."""
	r = radius / voxel
	n = int(math.ceil(r * 2))
	cc = n / 2.0
	m = Model()
	for x in range(max(2, int(round(width / voxel)))):
		for y in range(n):
			for z in range(n):
				d = math.hypot(y + 0.5 - cc, z + 0.5 - cc)
				if d > r:
					continue
				a = math.atan2(z + 0.5 - cc, y + 0.5 - cc)
				if d > r - 1.3:
					col = P["tread"] if (d > r - 0.7 and int((a + math.pi) / (2 * math.pi) * 14) % 2) else P["rubber"]
				elif d > 1.4:
					col = P["metal"] if x != 1 else P["metal_dark"]
					if x == 0 and d < r - 1.6:
						continue
				else:
					col = P["steel"] if x == 0 else P["metal_dark"]
				m.set(x, y, z, col)
	return m


def tree(P, height=2.4, crown=0.8, voxel=0.1, seed=11):
	"""Stylised tree: a tapering trunk and a crown of three overlapping blobs, leaves shaded darker underneath."""
	rng = random.Random(seed)
	cx = cy = crown * 1.4
	trunk_top = height * 0.55
	blobs = [((cx, cy, height - crown * 0.8), (crown, crown, crown * 0.8)),
		((cx - crown * 0.5, cy + crown * 0.2, height - crown * 1.4), (crown * 0.7,) * 3),
		((cx + crown * 0.45, cy - crown * 0.3, height - crown * 1.3), (crown * 0.65,) * 3)]

	def solid(p):
		if union(*(ellipsoid(p, c, r) for c, r in blobs)) <= 0:
			return P["leaf_dark"] if p[2] < height - crown * 1.3 or rng.random() < 0.12 else P["leaf"]
		r = crown * 0.18 * (1.0 - 0.4 * p[2] / trunk_top)
		if p[2] <= trunk_top and cyl(p, 2, (cx, cy), r, 0.0, trunk_top) <= 0:
			return P["bark"]
		return 0
	return voxelise(solid, (0, 0, 0), (cx * 2, cy * 2, height), voxel)
