"""Trace a reference image into a voxel side profile. Pure Python 3.9+, no dependencies (reads 8-bit PNGs).

The workflow (see references.md): know which view the image is (e.g. the car's LEFT side, front to the image's left),
cut the subject out of a plain background, scale it to real metres, then sample it on the voxel grid:

    from trace import read_png, subject_mask, profile, clean_patches, preview
    img = read_png("ref.png")
    mask = subject_mask(img)                       # True on the subject (largest blob that isn't the background)
    prof = profile(img, mask, box=(x0, y0, x1, y1), metres=(4.0, 2.0), voxel=0.05, palette=pal, allowed=[...])
    # prof.cells[(u, v)] = palette index; u = column from the box's LEFT edge, v = row from its BOTTOM edge
    clean_patches(prof, 12, keep=[lights])         # no text / logos / dirt specks
    preview("trace.png", prof, pal)

`box` is the part of the image (pixels) that maps onto `metres` (length, height). Columns run left→right in the image;
the caller decides which way is front (a left-side view of a car has its front on the image's left).
CLI:  python3 -I trace.py ref.png [--box x0 y0 x1 y1]   → prints the image size, background colour and subject bounds.
"""
import struct
import sys
import zlib
from collections import Counter, deque


def read_png(path):
	"""(width, height, rows) with rows[y][x] = (r, g, b). 8-bit greyscale / RGB / RGBA / grey+alpha, non-interlaced."""
	data = open(path, "rb").read()
	if data[:8] != b"\x89PNG\r\n\x1a\n":
		raise ValueError("not a PNG (save the reference as PNG)")
	pos, idat = 8, b""
	w = h = depth = colour = interlace = None
	while pos < len(data):
		n, kind = struct.unpack(">I4s", data[pos:pos + 8])
		chunk = data[pos + 8:pos + 8 + n]
		if kind == b"IHDR":
			w, h, depth, colour, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
		elif kind == b"IDAT":
			idat += chunk
		elif kind == b"IEND":
			break
		pos += 12 + n
	if depth != 8 or interlace != 0 or colour not in (0, 2, 4, 6):
		raise ValueError("only 8-bit, non-interlaced grey/RGB/RGBA PNGs")
	bpp = {0: 1, 2: 3, 4: 2, 6: 4}[colour]
	raw = zlib.decompress(idat)
	stride = w * bpp
	rows, prev = [], bytearray(stride)
	i = 0
	for _ in range(h):
		f = raw[i]
		line = bytearray(raw[i + 1:i + 1 + stride])
		i += 1 + stride
		for x in range(stride):
			a = line[x - bpp] if x >= bpp else 0
			b = prev[x]
			c = prev[x - bpp] if x >= bpp else 0
			if f == 1:
				line[x] = (line[x] + a) & 255
			elif f == 2:
				line[x] = (line[x] + b) & 255
			elif f == 3:
				line[x] = (line[x] + (a + b) // 2) & 255
			elif f == 4:
				p = a + b - c
				pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
				line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
		prev = line
		if colour in (0, 4):
			rows.append([(line[x * bpp],) * 3 for x in range(w)])
		else:
			rows.append([tuple(line[x * bpp:x * bpp + 3]) for x in range(w)])
	return w, h, rows


def _dist(a, b):
	return sum((p - q) ** 2 for p, q in zip(a, b)) ** 0.5


def background(img):
	"""The background colour: the median of the border pixels."""
	w, h, rows = img
	border = [rows[0][x] for x in range(w)] + [rows[h - 1][x] for x in range(w)] + [rows[y][0] for y in range(h)] + [rows[y][w - 1] for y in range(h)]
	return tuple(sorted(c[i] for c in border)[len(border) // 2] for i in range(3))


def subject_mask(img, tolerance=38, bg=None):
	"""True where the subject is: pixels unlike the background, the largest connected blob, holes inside it filled."""
	w, h, rows = img
	bg = bg or background(img)
	fg = [[_dist(rows[y][x], bg) > tolerance for x in range(w)] for y in range(h)]
	label = [[0] * w for _ in range(h)]
	best, best_n, n_label = 0, 0, 0
	for y in range(h):
		for x in range(w):
			if not fg[y][x] or label[y][x]:
				continue
			n_label += 1
			q, count = deque([(x, y)]), 0
			label[y][x] = n_label
			while q:
				cx, cy = q.popleft()
				count += 1
				for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
					if 0 <= nx < w and 0 <= ny < h and fg[ny][nx] and not label[ny][nx]:
						label[ny][nx] = n_label
						q.append((nx, ny))
			if count > best_n:
				best, best_n = n_label, count
	mask = [[label[y][x] == best for x in range(w)] for y in range(h)]
	# Fill holes: background reachable from the border stays background, the rest is subject.
	outside = [[False] * w for _ in range(h)]
	q = deque((x, y) for y in range(h) for x in (0, w - 1) if not mask[y][x])
	q.extend((x, y) for x in range(w) for y in (0, h - 1) if not mask[y][x])
	for x, y in q:
		outside[y][x] = True
	while q:
		cx, cy = q.popleft()
		for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
			if 0 <= nx < w and 0 <= ny < h and not mask[ny][nx] and not outside[ny][nx]:
				outside[ny][nx] = True
				q.append((nx, ny))
	return [[not outside[y][x] for x in range(w)] for y in range(h)]


def bounds(mask):
	ys = [y for y, row in enumerate(mask) if any(row)]
	xs = [x for x in range(len(mask[0])) if any(mask[y][x] for y in ys)]
	return min(xs), min(ys), max(xs), max(ys)


class Profile:
	"""A traced side: cells[(u, v)] = palette index; u = column from the box's left, v = row from its bottom."""

	def __init__(self, cols, rows_, voxel):
		self.cols, self.rows, self.voxel, self.cells = cols, rows_, voxel, {}

	def column(self, u):
		"""(lowest, highest) filled row of column u, or None."""
		vs = [v for (uu, v) in self.cells if uu == u]
		return (min(vs), max(vs)) if vs else None


def profile(img, mask, box, metres, voxel, palette, allowed=None, fill=0.5, smooth=True):
	"""Samples the image inside `box` (x0, y0, x1, y1 pixels) onto a grid of `voxel`-metre cells covering `metres`
	(length, height). A cell is filled when at least `fill` of its pixels are subject; its colour is the most common
	nearest palette entry among them (restricted to `allowed` indices). `smooth` replaces lone colours by their
	neighbours' majority, which removes text, logos and pixel noise."""
	w, h, rows = img
	x0, y0, x1, y1 = box
	cols, nrows = int(round(metres[0] / voxel)), int(round(metres[1] / voxel))
	sx, sy = (x1 - x0) / cols, (y1 - y0) / nrows
	choices = [i for i in (allowed or palette.keys())]
	cache = {}

	def nearest(c):
		if c not in cache:
			cache[c] = min(choices, key=lambda i: _dist(palette[i], c))
		return cache[c]

	prof = Profile(cols, nrows, voxel)
	for u in range(cols):
		for v in range(nrows):
			px0, px1 = x0 + u * sx, x0 + (u + 1) * sx
			py1 = y1 - v * sy
			py0 = py1 - sy
			hits, total, votes = 0, 0, Counter()
			for py in range(int(py0), max(int(py0) + 1, int(py1))):
				for px in range(int(px0), max(int(px0) + 1, int(px1))):
					if 0 <= px < w and 0 <= py < h:
						total += 1
						if mask[py][px]:
							hits += 1
							votes[nearest(rows[py][px])] += 1
			if total and hits / total >= fill:
				prof.cells[(u, v)] = votes.most_common(1)[0][0]
	if smooth:
		for _ in range(2):
			new = dict(prof.cells)
			for (u, v), c in prof.cells.items():
				around = Counter(prof.cells[k] for k in ((u + 1, v), (u - 1, v), (u, v + 1), (u, v - 1)) if k in prof.cells)
				if around and around[c] == 0:
					new[(u, v)] = around.most_common(1)[0][0]
			prof.cells = new
	return prof


def clean_patches(prof, min_cells, keep=()):
	"""Repaints connected patches of one colour smaller than `min_cells` with the colour around them (text, logos, dirt),
	except colours in `keep` (lights, small accents you want). Returns how many patches it repainted."""
	seen, repainted = set(), 0
	for start, colour in list(prof.cells.items()):
		if start in seen or colour in keep:
			continue
		patch, edge, q = [], Counter(), deque([start])
		seen.add(start)
		while q:
			cell = q.popleft()
			patch.append(cell)
			u, v = cell
			for n in ((u + 1, v), (u - 1, v), (u, v + 1), (u, v - 1)):
				c = prof.cells.get(n)
				if c is None:
					continue
				if c == colour and n not in seen:
					seen.add(n)
					q.append(n)
				elif c != colour:
					edge[c] += 1
		if len(patch) < min_cells and edge:
			fill = edge.most_common(1)[0][0]
			for cell in patch:
				prof.cells[cell] = fill
			repainted += 1
	return repainted


def preview(path, prof, palette, px=6, bg=(30, 31, 36)):
	"""A flat PNG of the traced side (for checking the trace against the reference)."""
	from render import write_png
	w, h = prof.cols * px, prof.rows * px
	out = [[bg] * w for _ in range(h)]
	for (u, v), c in prof.cells.items():
		for y in range((prof.rows - 1 - v) * px, (prof.rows - v) * px):
			for x in range(u * px, (u + 1) * px):
				out[y][x] = tuple(palette[c])
	write_png(path, w, h, out)


if __name__ == "__main__":
	img = read_png(sys.argv[1])
	mask = subject_mask(img)
	print("size", img[0], img[1], "background", background(img), "subject bounds (x0, y0, x1, y1)", bounds(mask))
