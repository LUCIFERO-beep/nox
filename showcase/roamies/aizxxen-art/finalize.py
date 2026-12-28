"""Finish the AIZXXEN full-body sprite: clean the matte, enrich colour, redden the eyes, export WebP.

Usage: python finalize.py <cut.png> <out.webp> <out-preview.jpg>
"""
import sys
import numpy as np, cv2

src, out_webp, out_prev = sys.argv[1], sys.argv[2], sys.argv[3]
rgba = cv2.imread(src, cv2.IMREAD_UNCHANGED)
H, W = rgba.shape[:2]
bgr = rgba[..., :3].astype(np.float32)
a = rgba[..., 3].astype(np.float32) / 255.0

# 1) keep the isnet-anime matte; only trim and feather the edge (the pale ash hair is nearly grey, so no colour-keying)
a8 = (a * 255).astype(np.uint8)
k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
a8 = cv2.erode(a8, k, iterations=1)
a = cv2.GaussianBlur(a8, (0, 0), 0.8).astype(np.float32) / 255.0
a = np.clip((a - 0.05) / 0.9, 0, 1)
# 2) colour grade: gentle saturation + warm contrast so she pops on the dark teal app background
hsv = cv2.cvtColor(bgr.astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
hsv[..., 1] = np.clip(hsv[..., 1] * 1.16, 0, 255)
bgr = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
# warm gold rim on hair highlights (lighter, warm pixels)
r, g, b = bgr[..., 2], bgr[..., 1], bgr[..., 0]
warm_hi = np.clip((r - b - 18) / 70, 0, 1) * np.clip((r - 150) / 80, 0, 1)
bgr[..., 2] += warm_hi * 10
bgr[..., 1] += warm_hi * 4
# mild S-curve contrast around mid grey
norm = bgr / 255.0
norm = np.clip(norm + 0.055 * np.sin((norm - 0.5) * np.pi * 2) * -1, 0, 1)
bgr = norm * 255.0

# 3) crimson eyes: tint the iris pixels (brown/grey-dark pixels inside the two eye ellipses) toward ruby
def eye_tint(cx, cy, rx, ry, strength=0.8):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    m = np.clip(1.0 - (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2), 0, 1) ** 0.75
    lum = 0.114 * bgr[..., 0] + 0.587 * bgr[..., 1] + 0.299 * bgr[..., 2]
    # only the dark iris and pupil take the ruby hue; catchlights (bright pixels) stay white
    iris = np.clip((150 - lum) / 70, 0, 1)
    w = (m * iris * strength)[..., None]
    t = np.clip(lum / 150.0, 0, 1)[..., None]
    dark = np.array([34, 10, 86], np.float32)      # deep wine rim (BGR)
    mid = np.array([44, 40, 190], np.float32)      # ruby
    light = np.array([70, 92, 236], np.float32)    # warm glow
    ruby = np.where(t < 0.5, dark + (mid - dark) * (t / 0.5), mid + (light - mid) * ((t - 0.5) / 0.5))
    shade = np.clip(lum / 92.0, 0.6, 1.12)[..., None]
    return bgr * (1 - w) + np.clip(ruby * shade, 0, 255) * w

# eye centres (full-frame pixels)
bgr = eye_tint(327.0, 104.0, 12.5, 8.5)
bgr = eye_tint(369.5, 99.5, 12.5, 8.5)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
def blend(cx, cy, rx, ry, col, amount, power=1.0):
    m = np.exp(-((((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2) ** power)) * amount
    m = (m * np.clip((a * 2 - 0.5), 0, 1))[..., None]
    return bgr * (1 - m) + np.array(col, np.float32) * m

# soft rose blush on the cheeks
bgr = blend(149 + 168, 12 + 112, 15, 10, [122, 122, 255], 0.2)
bgr = blend(149 + 236, 12 + 108, 14, 10, [122, 122, 255], 0.2)
# juicy rosy lips (mouth sits just below the nose tip, around full-frame (338, 128))
bgr = blend(351.0, 143.5, 11.0, 4.4, [104, 66, 222], 0.34, 1.35)
# glossy lower-lip highlight and a tiny upper-lip light
bgr = blend(351.5, 145.4, 3.4, 1.1, [240, 228, 255], 0.4, 1.2)
# gently brighten the face so the skin reads luminous
face_glow = np.exp(-(((xx - 345) / 46) ** 2 + ((yy - 108) / 36) ** 2))
bgr = bgr * (1 + 0.07 * face_glow[..., None])
# soften the under-eye shadows with warm light
bgr = blend(329, 111, 12, 4.5, [200, 214, 255], 0.16)
bgr = blend(369, 106, 12, 4.5, [200, 214, 255], 0.16)

out = np.dstack([np.clip(bgr, 0, 255).astype(np.uint8), (a * 255).astype(np.uint8)])
# 4) crop to the figure with a small margin, then upscale a little for crisp display
ys, xs = np.where(a > 0.03)
pad = 10
x0, y0, x1, y1 = max(0, xs.min() - pad), max(0, ys.min() - pad), min(W, xs.max() + pad + 1), min(H, ys.max() + pad + 1)
out = out[y0:y1, x0:x1]
oh, ow = out.shape[:2]
target_h = 1200
sc = target_h / oh
out = cv2.resize(out, (int(round(ow * sc)), target_h), interpolation=cv2.INTER_LANCZOS4)
cv2.imwrite(out_webp, out, [cv2.IMWRITE_WEBP_QUALITY, 92])
# preview over the app background
al = out[..., 3:4].astype(np.float32) / 255.0
bgc = np.array([32, 29, 16], np.float32)
prev = out[..., :3].astype(np.float32) * al + bgc * (1 - al)
cv2.imwrite(out_prev, prev.astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
# face close-up preview too
fy0 = int(out.shape[0] * 0.02); fy1 = int(out.shape[0] * 0.27)
fx0 = int(out.shape[1] * 0.30); fx1 = int(out.shape[1] * 0.95)
face = out[fy0:fy1, fx0:fx1]
al2 = face[..., 3:4].astype(np.float32) / 255.0
prev2 = face[..., :3].astype(np.float32) * al2 + bgc * (1 - al2)
cv2.imwrite(out_prev.replace('.jpg', '-face.jpg'), cv2.resize(prev2.astype(np.uint8), None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC), [cv2.IMWRITE_JPEG_QUALITY, 92])
print('crop', (ow, oh), '->', out.shape[1], out.shape[0])
