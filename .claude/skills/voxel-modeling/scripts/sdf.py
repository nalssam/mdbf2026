"""Smooth solids in metres, voxelised at any voxel size (the "round where it reads" style rule).

Model a part as signed-distance shapes (negative = inside) in metres, MagicaVoxel axes (x right, y FRONT, z UP), then
voxelise: every voxel whose centre is inside is filled with the colour a paint function picks. Because the shapes are
in metres, the same part can be voxelised at 0.1 m or 0.05 m. Pure Python 3.9+, no dependencies.

    from sdf import rbox, cyl, voxelise
    def solid(p):            # p = (x, y, z) metres; return a palette index, or 0/None for empty
        d = rbox(p, (0, 0, 0), (0.6, 0.4, 0.3), corner=0.1, edge=0.05)
        return 3 if d <= 0 else 0
    model = voxelise(solid, lo=(0, 0, 0), hi=(0.6, 0.4, 0.3), voxel=0.05)

`lo` should be a whole multiple of the project's grid voxel so files share grid lines (cells are counted from 0).
"""
import math

from vox import Model


def length(*a):
	return math.sqrt(sum(x * x for x in a))


def _round_rect(px, py, hx, hy, r):
	qx, qy = abs(px) - hx + r, abs(py) - hy + r
	return min(max(qx, qy), 0.0) + length(max(qx, 0.0), max(qy, 0.0)) - r


def rbox(p, lo, hi, corner=0.0, edge=0.0):
	"""Box from lo to hi; plan (x-y) corners rounded by `corner`, top and bottom edges by `edge` (both ≤ half a side)."""
	c = [(a + b) / 2 for a, b in zip(lo, hi)]
	h = [(b - a) / 2 for a, b in zip(lo, hi)]
	r = min(max(corner, edge), h[0], h[1])
	edge = min(edge, h[2], r)
	d2 = _round_rect(p[0] - c[0], p[1] - c[1], h[0], h[1], r)
	wx, wz = d2 + edge, abs(p[2] - c[2]) - h[2] + edge
	return min(max(wx, wz), 0.0) + length(max(wx, 0.0), max(wz, 0.0)) - edge


def box_axes(p, lo, hi, axis, corner=0.0):
	"""Box rounded only about `axis` (0, 1, 2): its edges parallel to that axis rounded by `corner` (a beam, a slab)."""
	u, w = [i for i in range(3) if i != axis]
	cu, cw = (lo[u] + hi[u]) / 2, (lo[w] + hi[w]) / 2
	r = min(corner, (hi[u] - lo[u]) / 2, (hi[w] - lo[w]) / 2)
	d2 = _round_rect(p[u] - cu, p[w] - cw, (hi[u] - lo[u]) / 2, (hi[w] - lo[w]) / 2, r)
	da = max(lo[axis] - p[axis], p[axis] - hi[axis])
	return min(max(d2, da), 0.0) + length(max(d2, 0.0), max(da, 0.0))


def cyl(p, axis, centre, r, a0, a1):
	"""Cylinder along axis 0/1/2, through `centre` (the other two coordinates in order), from a0 to a1."""
	u, w = [i for i in range(3) if i != axis]
	dr = length(p[u] - centre[0], p[w] - centre[1]) - r
	da = max(a0 - p[axis], p[axis] - a1)
	return min(max(dr, da), 0.0) + length(max(dr, 0.0), max(da, 0.0))


def cone(p, axis, centre, r0, r1, a0, a1):
	"""Truncated cone along an axis: radius r0 at a0 to r1 at a1 (approximate distance; fine for voxelising)."""
	u, w = [i for i in range(3) if i != axis]
	t = 0.0 if a1 == a0 else min(max((p[axis] - a0) / (a1 - a0), 0.0), 1.0)
	dr = length(p[u] - centre[0], p[w] - centre[1]) - (r0 + (r1 - r0) * t)
	da = max(a0 - p[axis], p[axis] - a1)
	return max(dr, da)


def ellipsoid(p, centre, radii):
	"""Ellipsoid (approximate distance, exact sign)."""
	k = length(*((p[i] - centre[i]) / radii[i] for i in range(3)))
	return (k - 1.0) * min(radii)


def sphere(p, centre, r):
	return length(*(p[i] - centre[i] for i in range(3))) - r


def torus(p, axis, centre, major, minor):
	"""Ring around an axis through `centre` (x, y, z)."""
	u, w = [i for i in range(3) if i != axis]
	q = length(p[u] - centre[u], p[w] - centre[w]) - major
	return length(q, p[axis] - centre[axis]) - minor


def capsule(p, a, b, r):
	"""Rounded rod from point a to point b."""
	ab = [b[i] - a[i] for i in range(3)]
	ap = [p[i] - a[i] for i in range(3)]
	t = max(0.0, min(1.0, sum(ap[i] * ab[i] for i in range(3)) / max(1e-9, sum(x * x for x in ab))))
	return length(*(ap[i] - ab[i] * t for i in range(3))) - r


def union(*ds):
	return min(ds)


def cut(d, by):
	"""d with `by` carved out."""
	return max(d, -by)


def voxel_cells(lo, hi, voxel):
	"""Integer cell ranges for a domain (cell n spans [n, n + 1] voxels from 0); lo/hi in metres."""
	return [range(int(math.floor(lo[i] / voxel + 1e-6)), int(math.ceil(hi[i] / voxel - 1e-6))) for i in range(3)]


def voxelise(solid, lo, hi, voxel, model=None):
	"""Fills a Model with solid(p) at every voxel centre in [lo, hi] (metres). Cells are absolute: cell n's centre is at
	(n + 0.5) * voxel, so a domain starting below 0 gives negative cells (shift them before writing)."""
	m = model if model is not None else Model()
	rx, ry, rz = voxel_cells(lo, hi, voxel)
	for x in rx:
		px = (x + 0.5) * voxel
		for y in ry:
			py = (y + 0.5) * voxel
			for z in rz:
				c = solid((px, py, (z + 0.5) * voxel))
				if c:
					m.set(x, y, z, c)
	return m


def marker(m, point, voxel, index):
	"""Marker voxels whose group centre is `point` (metres): one voxel per axis where the point is a voxel centre, a pair
	where it's on a boundary."""
	def cells(u):
		u = u / voxel
		if abs(u - round(u)) < 1e-6:
			return [int(round(u)) - 1, int(round(u))]
		return [int(math.floor(u))]
	for x in cells(point[0]):
		for y in cells(point[1]):
			for z in cells(point[2]):
				m.set(x, y, z, index)
