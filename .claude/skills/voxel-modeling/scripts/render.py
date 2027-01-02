"""Pure-Python orthographic voxel renderer: z-buffer, per-vertex AO, sun shadow on a 1 m grid floor, outlines."""
import math
import struct
import zlib

NORMALS = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]


def _norm(v):
	l = math.sqrt(sum(c * c for c in v))
	return tuple(c / l for c in v)


def _cross(a, b):
	return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _dot(a, b):
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _hash(x, y, z):
	h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791)
	return ((h & 0xFFFF) / 65535.0)


def render(model, palette, yaw=60, pitch=32, px=12, ss=2, hide=(255,), ground=True, bg=(46, 48, 54), margin=3):
	"""Return (width, height, rows of (r, g, b)). yaw/pitch: where the viewer stands (degrees)."""
	vox = {k: c for k, c in model.v.items() if c not in hide}
	occ = set(vox)
	ps = yaw * math.pi / 180
	th = pitch * math.pi / 180
	V = (math.cos(th) * math.cos(ps), math.cos(th) * math.sin(ps), math.sin(th))
	R = _norm(_cross((0, 0, 1), V))
	U = _cross(V, R)
	ls = ps + 0.95
	L = _norm((math.cos(0.9) * math.cos(ls), math.cos(0.9) * math.sin(ls), math.sin(0.9)))
	sc = px * ss
	zg = min(k[2] for k in occ)

	# Screen bounds from the model's box plus its shadow.
	xs = [k[0] for k in occ]
	ys = [k[1] for k in occ]
	zs = [k[2] for k in occ]
	x0, x1, y0, y1, z1 = min(xs), max(xs) + 1, min(ys), max(ys) + 1, max(zs) + 1
	h = z1 - zg
	sx_, sy_ = -L[0] / L[2] * h, -L[1] / L[2] * h
	pts = []
	for X in (x0 - margin, x1 + margin, x0 + sx_ - margin, x1 + sx_ + margin):
		for Y in (y0 - margin, y1 + margin, y0 + sy_ - margin, y1 + sy_ + margin):
			for Z in (zg, z1 + 1):
				pts.append((X, Y, Z))
	sxs = [_dot(p, R) * sc for p in pts]
	sys_ = [-_dot(p, U) * sc for p in pts]
	ox, oy = -min(sxs), -min(sys_)
	W = int(max(sxs) + ox) + 1
	H = int(max(sys_) + oy) + 1
	n = W * H
	zbuf = [-1e9] * n
	col = [None] * n

	def proj(p):
		return _dot(p, R) * sc + ox, -_dot(p, U) * sc + oy

	axes = [(1, 0, 0), (0, 1, 0), (0, 0, 1)]
	for (x, y, z), c in vox.items():
		base_rgb = palette[c]
		var = 0.94 + 0.08 * _hash(x, y, z)
		for nrm in NORMALS:
			if _dot(nrm, V) <= 1e-6:
				continue
			nb = (x + nrm[0], y + nrm[1], z + nrm[2])
			if nb in occ:
				continue
			a = 0 if nrm[0] else (1 if nrm[1] else 2)
			t1, t2 = [axes[i] for i in range(3) if i != a]
			base = [x, y, z]
			if nrm[a] > 0:
				base[a] += 1
			base = tuple(base)
			# AO per corner (u, v in {0, 1}).
			ao = []
			for cv in (0, 1):
				for cu in (0, 1):
					sa = 1 if cu else -1
					sb = 1 if cv else -1
					p1 = (nb[0] + sa * t1[0], nb[1] + sa * t1[1], nb[2] + sa * t1[2])
					p2 = (nb[0] + sb * t2[0], nb[1] + sb * t2[1], nb[2] + sb * t2[2])
					p3 = (p1[0] + sb * t2[0], p1[1] + sb * t2[1], p1[2] + sb * t2[2])
					s1, s2, s3 = p1 in occ, p2 in occ, p3 in occ
					lvl = 0 if (s1 and s2) else 3 - (s1 + s2 + s3)
					ao.append(0.52 + 0.16 * lvl)
			a00, a10, a01, a11 = ao
			lam = 0.40 + 0.60 * max(0.0, _dot(nrm, L)) + (0.06 if nrm[2] > 0 else 0)
			k = lam * var
			rgb = (base_rgb[0] * k, base_rgb[1] * k, base_rgb[2] * k)
			bx, by = proj(base)
			e1 = (_dot(t1, R) * sc, -_dot(t1, U) * sc)
			e2 = (_dot(t2, R) * sc, -_dot(t2, U) * sc)
			det = e1[0] * e2[1] - e1[1] * e2[0]
			if abs(det) < 1e-6:
				continue
			d0 = _dot(base, V)
			dd1, dd2 = _dot(t1, V), _dot(t2, V)
			cxs = [bx, bx + e1[0], bx + e2[0], bx + e1[0] + e2[0]]
			cys = [by, by + e1[1], by + e2[1], by + e1[1] + e2[1]]
			py0, py1 = max(0, int(min(cys))), min(H - 1, int(max(cys)) + 1)
			pxa, pxb = max(0, int(min(cxs))), min(W - 1, int(max(cxs)) + 1)
			# u = ((px - bx) * e2y - (py - by) * e2x) / det, v = (e1x * (py - by) - e1y * (px - bx)) / det
			du, dv = e2[1] / det, -e1[1] / det
			for py in range(py0, py1 + 1):
				dy = py + 0.5 - by
				u0 = ((pxa + 0.5 - bx) * e2[1] - dy * e2[0]) / det
				v0 = (e1[0] * dy - e1[1] * (pxa + 0.5 - bx)) / det
				lo, hi = 0.0, float(pxb - pxa)
				for s0, ds in ((u0, du), (v0, dv)):
					if abs(ds) < 1e-12:
						if s0 < -1e-4 or s0 > 1 + 1e-4:
							lo, hi = 1, 0
					else:
						ta, tb = (-s0) / ds, (1 - s0) / ds
						if ta > tb:
							ta, tb = tb, ta
						lo, hi = max(lo, ta), min(hi, tb)
				if lo > hi:
					continue
				row = py * W
				for i in range(int(math.ceil(lo - 1e-6)), int(math.floor(hi + 1e-6)) + 1):
					u = u0 + i * du
					v = v0 + i * dv
					d = d0 + u * dd1 + v * dd2
					idx = row + pxa + i
					if d > zbuf[idx]:
						zbuf[idx] = d
						f = a00 * (1 - u) * (1 - v) + a10 * u * (1 - v) + a01 * (1 - u) * v + a11 * u * v
						col[idx] = (rgb[0] * f, rgb[1] * f, rgb[2] * f)

	# Shadow mask on the ground (4 cells per voxel).
	K = 4
	shadow = set()
	if ground:
		for (x, y, z) in occ:
			for i in range(3):
				for j in range(3):
					for l in range(3):
						X, Y, Z = x + i / 2.0, y + j / 2.0, z + l / 2.0
						hh = Z - zg
						gx = X - L[0] / L[2] * hh
						gy = Y - L[1] / L[2] * hh
						shadow.add((int(math.floor(gx * K)), int(math.floor(gy * K))))
		grown = set()
		for (a, b) in shadow:
			for da in (-1, 0, 1):
				for db in (-1, 0, 1):
					grown.add((a + da, b + db))
		shadow = grown

	out = [None] * n
	for py in range(H):
		for pxl in range(W):
			idx = py * W + pxl
			if col[idx] is not None:
				out[idx] = col[idx]
				continue
			if not ground:
				out[idx] = bg
				continue
			a_ = (pxl + 0.5 - ox) / sc
			b_ = -(py + 0.5 - oy) / sc
			t = (zg - b_ * U[2]) / V[2]
			gx = a_ * R[0] + b_ * U[0] + t * V[0]
			gy = a_ * R[1] + b_ * U[1] + t * V[1]
			c = bg
			fx, fy = (gx / 10.0) % 1.0, (gy / 10.0) % 1.0
			if min(fx, 1 - fx) < 0.012 or min(fy, 1 - fy) < 0.012:
				c = (bg[0] + 10, bg[1] + 10, bg[2] + 12)
			if (int(math.floor(gx * K)), int(math.floor(gy * K))) in shadow:
				c = (c[0] * 0.62, c[1] * 0.62, c[2] * 0.66)
			out[idx] = c

	# Outlines: silhouette and depth breaks.
	thr = 1.6
	ol = max(1, ss)
	res = list(out)
	for py in range(H):
		for pxl in range(W):
			idx = py * W + pxl
			if col[idx] is None:
				continue
			d = zbuf[idx]
			edge = False
			for ddx, ddy in ((ol, 0), (-ol, 0), (0, ol), (0, -ol)):
				qx, qy = pxl + ddx, py + ddy
				if 0 <= qx < W and 0 <= qy < H:
					q = qy * W + qx
					if col[q] is None or d - zbuf[q] > thr:
						edge = True
						break
			if edge:
				c = out[idx]
				res[idx] = (c[0] * 0.28, c[1] * 0.26, c[2] * 0.28)

	# Crop to the drawn voxels plus padding.
	ys_ = [i // W for i in range(n) if col[i] is not None]
	xs_ = [i % W for i in range(n) if col[i] is not None]
	pad = int(sc * 2.5)
	cx0, cx1 = max(0, min(xs_) - pad), min(W, max(xs_) + pad)
	cy0, cy1 = max(0, min(ys_) - pad), min(H, max(ys_) + pad)
	res = [res[y * W + x] for y in range(cy0, cy1) for x in range(cx0, cx1)]
	W, H = cx1 - cx0, cy1 - cy0
	# Downsample.
	Wo, Ho = W // ss, H // ss
	rows = []
	for y in range(Ho):
		row = []
		for x in range(Wo):
			r = g = b = 0.0
			for j in range(ss):
				base = (y * ss + j) * W + x * ss
				for i in range(ss):
					c = res[base + i]
					r += c[0]
					g += c[1]
					b += c[2]
			k = ss * ss
			row.append((min(255, int(r / k)), min(255, int(g / k)), min(255, int(b / k))))
		rows.append(row)
	return Wo, Ho, rows


def write_png(path, w, h, rows):
	raw = b"".join(b"\x00" + bytes(v for p in row for v in p) for row in rows)

	def chunk(t, d):
		return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

	png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
	png += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
	with open(path, "wb") as f:
		f.write(png)


def sheet(images, cols, bg=(30, 31, 36), pad=12):
	"""Lay out [(w, h, rows)] into a grid."""
	cw = max(i[0] for i in images)
	ch = max(i[1] for i in images)
	nr = (len(images) + cols - 1) // cols
	W = cols * cw + (cols + 1) * pad
	H = nr * ch + (nr + 1) * pad
	canvas = [[bg] * W for _ in range(H)]
	for k, (w, h, rows) in enumerate(images):
		cx = pad + (k % cols) * (cw + pad) + (cw - w) // 2
		cy = pad + (k // cols) * (ch + pad) + (ch - h) // 2
		for y in range(h):
			canvas[cy + y][cx:cx + w] = rows[y]
	return W, H, canvas
