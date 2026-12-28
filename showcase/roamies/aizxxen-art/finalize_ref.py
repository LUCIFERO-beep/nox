# Turns the reference portrait (sakura-garden silver-haired, sapphire-eyed AI companion) into the
# full-height in-app sprite: rembg isnet-anime matte -> trim the leftover garden platform/pond on the
# lower left, fade the garden light bleeding through the hair loops on the right, gentle beauty grade,
# tight crop with padding, Lanczos upscale, WebP with alpha.
#
#   python finalize_ref.py ref-cut.png aizxxen-full.webp prev-full.jpg
import sys
import numpy as np
import cv2
from PIL import Image, ImageFilter

src, out_webp, out_prev = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert('RGBA')
a8 = np.array(im)[..., 3].astype(np.float32) / 255.0
H, W = a8.shape
rgb = np.array(im.convert('RGB'))

# 1) lower-left silhouette: the dress edge against the stone platform and pond (row -> x of the edge)
edge = [(846, 215), (856, 203), (862, 196), (868, 189), (876, 180), (882, 172), (888, 165), (894, 158),
        (900, 151), (906, 143), (912, 136), (918, 129), (924, 125), (930, 122), (936, 120), (942, 119),
        (948, 125), (952, 135), (958, 137), (964, 141), (970, 147), (976, 153), (980, 156), (984, 152),
        (990, 143), (996, 133), (1000, 127), (1006, 118), (1012, 110), (1018, 101), (1024, 94),
        (1030, 88), (1036, 82), (1042, 77), (1048, 72), (1054, 68), (1060, 62), (1066, 59), (1072, 58),
        (1078, 16), (1082, 0)]
ys = np.arange(H, dtype=np.float32)
lim = np.interp(ys, [p[0] for p in edge], [p[1] for p in edge], left=215, right=0)
xs = np.arange(W, dtype=np.float32)[None, :]
inner = np.clip((xs - lim[:, None] + 1.0) / 1.6, 0.0, 1.0)
a8 *= np.where((ys[:, None] >= 846) & (ys[:, None] < 1082), inner, 1.0)  # untouched above the platform

# 2) garden light / dark pond bleeding through the hair loops on the right: fade the warm grey and the dark
#    teal patches that sit on semi-transparent alpha inside the loop gaps (x 680..810, y 535..720).
r, g, b = (rgb[..., i].astype(np.float32) for i in range(3))
lum = (r + g + b) / 3.0
region = np.zeros((H, W), bool)
region[535:790, 672:818] = True
warm_grey = (r - b > -14) & (lum < 208) & (r - g > 4)
dark_teal = (b - r > 6) & (lum < 92)
gap = region & (a8 > 0.02) & (a8 < 0.93) & (warm_grey | dark_teal)
# grow the gap a little into the soft halo around those patches
gap = cv2.dilate(gap.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
fade = np.clip((a8 - 0.05) / 0.9, 0.0, 1.0)
fade = np.where(gap & (r - b > -18) & (lum < 212) | (gap & dark_teal), fade * 0.12, fade)
a8 = fade
# a second tiny pass for the lone warm blob between the strands around (735..765, 548..580)
blob = np.zeros((H, W), bool); blob[545:585, 728:770] = True
warm = blob & (r - b > 8) & (lum > 95) & (lum < 205)
wsoft = cv2.GaussianBlur(warm.astype(np.float32), (0, 0), 1.2)
a8 = a8 * (1.0 - 0.95 * np.clip(wsoft * 2.0, 0.0, 1.0))
# warm lantern light trapped in the lower hair loops (only hair lives right of x = 696 at these rows)
low = np.zeros((H, W), bool); low[738:794, 646:800] = True
wres = low & (g - b > -2) & (r - b > -10) & (lum > 86) & (lum < 230) & (a8 > 0.02)
lsoft = cv2.GaussianBlur(cv2.dilate(wres.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.0)
warm2 = low & (g - b > -2) & (r - b > -10) & (lum > 86) & (lum < 230)
a8 = np.where(warm2, a8 * (1.0 - 0.94 * np.clip(lsoft * 2.2, 0.0, 1.0)), a8)

# 3) soft matte edge: tiny erode + feather, keep the inside solid
m = (np.clip(a8, 0, 1) * 255).astype(np.uint8)
k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
m = cv2.erode(m, k, iterations=1)
alpha = cv2.GaussianBlur(m, (0, 0), 0.7).astype(np.float32) / 255.0
alpha = np.clip((alpha - 0.04) / 0.92, 0.0, 1.0)
# 3b) the reference frame crops her hair and hem at its own edges: dissolve those straight cuts softly
#     instead of leaving a hard line against the app backdrop.
xg = np.arange(W, dtype=np.float32)[None, :]; yg = np.arange(H, dtype=np.float32)[:, None]
ex = np.clip(xg / 30.0, 0.0, 1.0) * np.clip((W - 1 - xg) / 30.0, 0.0, 1.0)
ey = np.clip((H - 1 - yg) / 46.0, 0.0, 1.0)
smooth = lambda t: t * t * (3 - 2 * t)
alpha = alpha * smooth(ex) * smooth(ey)

# 4) beauty grade: a touch more colour and light on the figure, nothing that changes her palette
out = rgb.astype(np.float32) / 255.0
mx = out.max(axis=2, keepdims=True); mn = out.min(axis=2, keepdims=True)
out = mn + (out - mn) * 1.06                       # +6 % saturation
out = np.clip(out, 0, 1)
out = out ** 0.97                                   # gentle lift of the mids
warm = (out[..., 0] - out[..., 2])[..., None]       # keep skin / lips warm, hair cool
out = np.clip(out + 0.018 * np.clip(warm, 0, 1), 0, 1)

rgba = np.dstack([(out * 255).astype(np.uint8), (alpha * 255).astype(np.uint8)])
full = Image.fromarray(rgba, 'RGBA')
bb = full.getchannel('A').point(lambda v: 255 if v > 14 else 0).getbbox()
print('bbox', bb)
full = full.crop(bb)

# 5) tall sprite: upscale to height 1280 and sharpen lightly
target_h = 1280
scale = target_h / full.size[1]
if scale > 1:
    full = full.resize((round(full.size[0] * scale), target_h), Image.LANCZOS)
    r_, g_, b_, a_ = full.split()
    rgbp = Image.merge('RGB', (r_, g_, b_)).filter(ImageFilter.UnsharpMask(radius=1.3, percent=55, threshold=2))
    full = Image.merge('RGBA', (*rgbp.split(), a_))
print('sprite', full.size, 'aspect', round(full.size[0] / full.size[1], 4))
full.save(out_webp, 'WEBP', quality=92, method=6, exact=True)

# previews: face close-up and the figure on the app's dark teal
face = full.crop((int(full.size[0] * 0.22), int(full.size[1] * 0.05), int(full.size[0] * 0.78), int(full.size[1] * 0.45)))
fb = Image.new('RGBA', face.size, (14, 28, 32, 255)); fb.alpha_composite(face)
fb.convert('RGB').resize((round(face.size[0] * 1.5), round(face.size[1] * 1.5)), Image.LANCZOS).save(out_prev.replace('.jpg', '-face.jpg'), quality=90)
bg = Image.new('RGBA', (full.size[0] + 80, full.size[1] + 80), (12, 25, 29, 255)); bg.alpha_composite(full, (40, 40))
bg.convert('RGB').save(out_prev, quality=90)
