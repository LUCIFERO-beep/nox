"""Cut the AIZXXEN full-body render out of its background with GrabCut, remove the corner watermark,
decontaminate edge colours and write a transparent full PNG + preview.

Usage: python matte.py <src.jpg> <out.png> [x0 y0 x1 y1]   (rect around the figure, fractions of W/H)
"""
import sys, os
import numpy as np, cv2

src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src, cv2.IMREAD_COLOR)
H, W = im.shape[:2]

# 1) watermark: bottom-right corner text; inpaint that strip from the rows just above it
wm_w, wm_h = int(W * 0.30), int(H * 0.04)
wm = im[H - wm_h - 2:H - 1, W - wm_w - 2:W - 2]
# only touch bright/outlined pixels typical of the logo; simplest: inpaint whole strip, it sits on flat backdrop
mask = np.zeros((H, W), np.uint8)
mask[H - wm_h - 2:H - 1, W - wm_w - 2:W - 2] = 255
im = cv2.inpaint(im, mask, 4, cv2.INPAINT_TELEA)

# 2) GrabCut inside a user rectangle (figure bounds as fractions of the image)
if len(sys.argv) >= 7:
    x0, y0, x1, y1 = (float(v) for v in sys.argv[3:7])
else:
    x0, y0, x1, y1 = 0.05, 0.01, 0.97, 0.995
rect = (int(x0 * W), int(y0 * H), max(10, int((x1 - x0) * W)), max(10, int((y1 - y0) * H)))

gc = np.full((H, W), cv2.GC_BGD, np.uint8)
rx, ry, rw, rh = rect
gc[ry:ry + rh, rx:rx + rw] = cv2.GC_PR_FGD
# definite background: outer 4px frame
gc[:4, :] = cv2.GC_BGD; gc[-4:, :] = cv2.GC_BGD; gc[:, :4] = cv2.GC_BGD; gc[:, -4:] = cv2.GC_BGD
bgd = np.zeros((1, 65), np.float64); fgd = np.zeros((1, 65), np.float64)
cv2.grabCut(im, gc, None, bgd, fgd, 7, cv2.GC_INIT_WITH_MASK)
m = np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)

# 3) keep only the largest connected component and fill holes
n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
if n > 1:
    big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    m = np.where(lab == big, 255, 0).astype(np.uint8)
# fill interior holes: flood the outside background, anything not reached is figure
ff = m.copy(); h2 = np.zeros((H + 2, W + 2), np.uint8)
cv2.floodFill(ff, h2, (0, 0), 128)
m = np.where(ff == 128, 0, 255).astype(np.uint8)

# 3b) enclosed bits of studio grey/white backdrop (between arm and hip, inside a hair loop):
#     a near-neutral bright pixel is backdrop when it touches the transparent area within 12 px
if '--killgrey' in sys.argv:
    b, g, r = im[..., 0].astype(np.int16), im[..., 1].astype(np.int16), im[..., 2].astype(np.int16)
    mx = np.maximum(np.maximum(b, g), r); mn = np.minimum(np.minimum(b, g), r)
    neutral_bright = ((mx - mn) < 38) & (mn > 102)
    # flood through neutral-bright pixels starting from the transparent area: whatever it reaches is backdrop
    passable = (neutral_bright | (m == 0)).astype(np.uint8)
    n2, lab2 = cv2.connectedComponents(passable, connectivity=4)
    bg_labels = np.unique(lab2[m == 0])
    reach = np.isin(lab2, bg_labels) & neutral_bright
    # only kill the bright backdrop itself, keep its dark edge pixels from the old mask as anti-aliased border
    m = np.where(reach, 0, m).astype(np.uint8)
    # give the new edge a one-pixel soft border where it meets the old figure
    edge = cv2.dilate((m == 0).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    m = np.where((m > 0) & edge & reach, 0, m).astype(np.uint8)
    # tidy: drop small islands left floating and re-fill pinholes
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    if n > 1:
        big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        m = np.where(lab == big, 255, 0).astype(np.uint8)

# 4) soften: erode 1px then feather so the fringe doesn't glow
k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
m = cv2.erode(m, k, iterations=1)
m = cv2.GaussianBlur(m, (0, 0), 1.2)
a = m.astype(np.float32) / 255.0
a = np.clip((a - 0.08) / 0.84, 0, 1)

# 5) edge colour decontamination: bleed interior colours outwards over the alpha fringe
solid = (a > 0.97).astype(np.uint8)
col = cv2.bilateralFilter(im, 5, 40, 40)
inner = cv2.erode(solid, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)
# fill colour where not inner by iterative dilation averaging
fillc = col.copy(); known = inner.astype(bool)
for _ in range(6):
    nb = cv2.dilate(fillc.astype(np.float32), np.ones((3, 3), np.float32))
    cnt = cv2.dilate(known.astype(np.float32), np.ones((3, 3), np.float32))
    avg = nb / np.maximum(cnt, 1e-6)[..., None]
    grow = (~known) & (cnt > 0.5)
    fillc[grow] = avg[grow].astype(np.uint8)
    known = known | grow
fringe = ((a > 0) & (a < 0.97))[..., None]
rgb = np.where(fringe, fillc, col)

rgba = np.dstack([rgb, (a * 255).astype(np.uint8)])
ys, xs = np.where(a > 0.02)
bbox = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
print('size', (W, H), 'figure bbox', bbox)
# crop to figure with a small margin
pad = 6
bx0, by0 = max(0, bbox[0] - pad), max(0, bbox[1] - pad)
bx1, by1 = min(W, bbox[2] + pad), min(H, bbox[3] + pad)
cv2.imwrite(out, rgba[by0:by1, bx0:bx1])
prev = os.path.splitext(out)[0] + '-prev.jpg'
dark = np.full((by1 - by0, bx1 - bx0, 3), (32, 29, 15), np.float32)
al = (rgba[by0:by1, bx0:bx1, 3:4].astype(np.float32) / 255.0)
comp = (rgba[by0:by1, bx0:bx1, :3].astype(np.float32) * al + dark * (1 - al)).astype(np.uint8)
cv2.imwrite(prev, comp, [cv2.IMWRITE_JPEG_QUALITY, 90])
print('saved', out, 'crop', (bx1 - bx0, by1 - by0))
