"""Voxel model building + MagicaVoxel .vox I/O (format version 150). Pure Python 3.9+, no dependencies.

Coordinates are MagicaVoxel's: x right, y FRONT, z UP. (Unity importers usually map (x, y, z) -> (x, z, y).)
Colours are palette indices 1..255 (0 = empty). Markers are just reserved indices; the project decides which.
"""
import hashlib
import math
import struct


class Model:
	"""Sparse voxel model: (x, y, z) -> palette index."""

	def __init__(self):
		self.v = {}

	# ---- single voxels -------------------------------------------------------------------------------------

	def set(self, x, y, z, c):
		if c:
			self.v[(x, y, z)] = c
		else:
			self.v.pop((x, y, z), None)

	def get(self, x, y, z):
		return self.v.get((x, y, z), 0)

	# ---- solids --------------------------------------------------------------------------------------------

	def box(self, x0, x1, y0, y1, z0, z1, c):
		"""Fill an inclusive box with colour c (0 carves it out)."""
		for x in range(min(x0, x1), max(x0, x1) + 1):
			for y in range(min(y0, y1), max(y0, y1) + 1):
				for z in range(min(z0, z1), max(z0, z1) + 1):
					self.set(x, y, z, c)

	def cylinder(self, axis, a0, a1, cu, cv, radius, colour):
		"""Solid cylinder along axis ('x', 'y' or 'z') from a0 to a1 inclusive, centred on (cu, cv) in the other two axes
		(continuous coordinates: a voxel's centre is n + 0.5). colour is an index or f(dist, angle) -> index (0 = skip)."""
		r = int(math.ceil(radius)) + 1
		for a in range(min(a0, a1), max(a0, a1) + 1):
			for i in range(int(cu - r), int(cu + r) + 1):
				for j in range(int(cv - r), int(cv + r) + 1):
					du, dv = i + 0.5 - cu, j + 0.5 - cv
					d = math.hypot(du, dv)
					if d > radius:
						continue
					c = colour(d, math.atan2(dv, du)) if callable(colour) else colour
					if not c:
						continue
					if axis == "x":
						self.set(a, i, j, c)
					elif axis == "y":
						self.set(i, a, j, c)
					else:
						self.set(i, j, a, c)

	# ---- recolouring and removal ---------------------------------------------------------------------------

	def recolor(self, pred, c):
		"""Recolour existing voxels where pred(x, y, z, colour)."""
		for k, col in list(self.v.items()):
			if pred(k[0], k[1], k[2], col):
				self.v[k] = c

	def remove(self, pred):
		for k, col in list(self.v.items()):
			if pred(k[0], k[1], k[2], col):
				del self.v[k]

	def surface(self, k):
		"""True when voxel k has an empty face neighbour (it can be seen)."""
		x, y, z = k
		return any((x + dx, y + dy, z + dz) not in self.v
			for dx, dy, dz in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)))

	# ---- composition ---------------------------------------------------------------------------------------

	def place(self, other, dx, dy, dz, rot=0, mirror_x=False):
		"""Merge another model (normalised first): optional x mirror, then rot * 90 deg about z, then offset."""
		src = other.normalized()
		sx, sy, _ = src.size()
		for (x, y, z), c in src.v.items():
			if mirror_x:
				x = sx - 1 - x
			w, d = sx, sy
			for _ in range(rot % 4):
				x, y = d - 1 - y, x
				w, d = d, w
			self.set(x + dx, y + dy, z + dz, c)

	def mirrored_x(self):
		"""Left-right mirror image (normalised)."""
		m = self.normalized()
		sx = m.size()[0]
		out = Model()
		out.v = {(sx - 1 - x, y, z): c for (x, y, z), c in m.v.items()}
		return out

	def mirror_half(self, centre_twice):
		"""Copy every voxel across the plane x = centre_twice / 2 (pass 2 * centre so even widths work)."""
		for (x, y, z), c in list(self.v.items()):
			self.set(centre_twice - 1 - x, y, z, c)

	# ---- bounds --------------------------------------------------------------------------------------------

	def bounds(self):
		xs = [k[0] for k in self.v]
		ys = [k[1] for k in self.v]
		zs = [k[2] for k in self.v]
		return min(xs), min(ys), min(zs), max(xs), max(ys), max(zs)

	def size(self):
		x0, y0, z0, x1, y1, z1 = self.bounds()
		return x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1

	def normalized(self, align=1):
		"""A copy moved so its lowest voxel sits at 0 — or, with `align` > 1, moved only by whole multiples of `align`
		(the lowest voxel lands in 0..align-1), so a project whose grid cells are align³ voxels keeps its grid lines."""
		x0, y0, z0, _, _, _ = self.bounds()
		x0, y0, z0 = (v - v % align for v in (x0, y0, z0))
		m = Model()
		m.v = {(x - x0, y - y0, z - z0): c for (x, y, z), c in self.v.items()}
		return m


# ---- .vox I/O ------------------------------------------------------------------------------------------------

def _chunk(cid, content, children=b""):
	return cid + struct.pack("<ii", len(content), len(children)) + content + children


def vox_bytes(model, palette, align=1):
	"""The file's bytes (model normalised, see Model.normalized). palette: {index: (r, g, b)}; index i goes to RGBA slot
	i - 1 (MagicaVoxel)."""
	m = model.normalized(align)
	sx, sy, sz = (v + 1 for v in m.bounds()[3:])
	assert max(sx, sy, sz) <= 256, "a .vox model is at most 256 voxels per side"
	size = _chunk(b"SIZE", struct.pack("<3i", sx, sy, sz))
	body = struct.pack("<i", len(m.v)) + b"".join(struct.pack("<4B", x, y, z, c) for (x, y, z), c in sorted(m.v.items()))
	xyzi = _chunk(b"XYZI", body)
	rgba = b"".join(struct.pack("<4B", *(tuple(palette.get(i + 1, (0, 0, 0))) + (255,))) for i in range(256))
	main = _chunk(b"MAIN", b"", size + xyzi + _chunk(b"RGBA", rgba))
	return b"VOX " + struct.pack("<i", 150) + main


def write_vox(path, model, palette, align=1):
	data = vox_bytes(model, palette, align)
	with open(path, "wb") as f:
		f.write(data)
	return hashlib.sha256(data).hexdigest()


def read_vox(path):
	"""First model + palette: returns (dims, Model, {index: (r, g, b)})."""
	data = open(path, "rb").read()
	assert data[:4] == b"VOX ", "not a .vox file"
	pos = 8 + 12  # header + MAIN chunk header
	m, pal, dims = Model(), {}, None
	while pos < len(data):
		cid = data[pos:pos + 4]
		n, children = struct.unpack("<ii", data[pos + 4:pos + 12])
		content = data[pos + 12:pos + 12 + n]
		if cid == b"SIZE" and dims is None:
			dims = struct.unpack("<3i", content)
		elif cid == b"XYZI" and not m.v:
			count = struct.unpack("<i", content[:4])[0]
			for i in range(count):
				x, y, z, c = struct.unpack("<4B", content[4 + i * 4:8 + i * 4])
				m.set(x, y, z, c)
		elif cid == b"RGBA":
			for i in range(255):
				pal[i + 1] = struct.unpack("<4B", content[i * 4:i * 4 + 4])[:3]
		pos += 12 + n + children
	return dims, m, pal


def file_hash(path):
	with open(path, "rb") as f:
		return hashlib.sha256(f.read()).hexdigest()
