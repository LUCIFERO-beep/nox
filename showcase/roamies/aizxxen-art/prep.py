"""Turn the generated AIZXXEN full-body render into transparent, layered WebP sprites.

Usage: python prep.py <source.jpg> <outdir>
Produces <outdir>/aizxxen-body.webp and <outdir>/aizxxen-head.webp (transparent), plus a preview PNG.
"""
import sys, os
from collections import deque
from PIL import Image, ImageFilter, ImageDraw

src, outdir = sys.argv[1], sys.argv[2]
os.makedirs(outdir, exist_ok=True)
im = Image.open(src).convert('RGB')
W, H = im.size
px = im.load()

# ---- background colour model: a smooth grey/white backdrop sampled from the border strips
border = []
for x in range(W):
    border.append(px[x, 2]); border.append(px[x, H - 3])
for y in range(H):
    border.append(px[2, y]); border.append(px[W - 3, y])
# robust backdrop estimator: median per row (gradient vertical)
row_bg = []
for y in range(H):
    xs = sorted(px[x, y] for x in (1, 2, W - 2, W - 3))
    row_bg.append(tuple(xs[len(xs) // 2]))
def bdist(c, bg):
    return abs(c[0] - bg[0]) + abs(c[1] - bg[1]) + abs(c[2] - bg[2])

# flood fill from the border: a pixel is backdrop if it is close to its row's backdrop colour
TH = 44
seen = bytearray(W * H)
mask = Image.new('L', (W, H), 0)
mp = mask.load()
dq = deque()
for x in range(W):
    for y in (0, H - 1):
        if not seen[y * W + x]:
            seen[y * W + x] = 1; dq.append((x, y))
for y in range(H):
    for x in (0, W - 1):
        if not seen[y * W + x]:
            seen[y * W + x] = 1; dq.append((x, y))
while dq:
    x, y = dq.popleft()
    c = px[x, y]
    bg = row_bg[y]
    if bdist(c, bg) > TH:
        continue
    mp[x, y] = 255
    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
        if 0 <= nx < W and 0 <= ny < H and not seen[ny * W + nx]:
            seen[ny * W + nx] = 1; dq.append((nx, ny))

# foreground = everything the flood fill did not take
fg = Image.eval(mask, lambda v: 0 if v else 255)
# soften the edge a little (feather) and pull the halo inwards
fg = fg.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.1))
alpha = fg.point(lambda v: 0 if v < 14 else min(255, int((v - 14) * 1.08)))
rgba = im.convert('RGBA')
rgba.putalpha(alpha)

# colour-decontaminate the fringe: pixels with partial alpha borrow colour from solid neighbours a bit inwards
# (cheap approach: shrink RGB blur near edges; keeps outlines crisp enough at display size)
rgb = rgba.convert('RGB')
blur = rgb.filter(ImageFilter.GaussianBlur(2.2))
rp, bp = rgba.load(), blur.load()
ap = alpha.load()
for y in range(H):
    for x in range(W):
        a = ap[x, y]
        if 0 < a < 235:
            k = (235 - a) / 235
            r, g, b, _ = rp[x, y]
            br, bg_, bb = bp[x, y]
            rp[x, y] = (int(r * (1 - k) + br * k), int(g * (1 - k) + bg_ * k), int(b * (1 - k) + bb * k), a)

# bounding box of the figure
bbox = rgba.getbbox()
print('src', (W, H), 'bbox', bbox)
rgba.save(os.path.join(outdir, 'aizxxen-full.png'))
mask.save(os.path.join(outdir, 'mask.png'))
print('saved aizxxen-full.png')
