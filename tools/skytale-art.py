#!/usr/bin/env python3
"""V1b: prepare the skyTale backdrop pictures from the Nano Banana source images (run once, results are committed).

    python3 -I tools/skytale-art.py <source dir> assets/runner/skyTale/

Source files (names as downloaded): sky.jpg, horizon.png, clouds-near.png, puff.png, ground.png.jpg.
Writes: sky.webp, ground.webp, horizon.webp, puff-1.webp … puff-5.webp. Needs only Pillow with WebP.
"""
import sys
from PIL import Image, ImageChops, ImageEnhance, ImageFilter

SRC, OUT = sys.argv[1].rstrip('/') + '/', sys.argv[2].rstrip('/') + '/'
HAZE = (207, 192, 162)          # theme haze #cfc0a2 (the horizon bottom fades into it)
EDGE = (205, 212, 232)          # colour under fully transparent pixels: like a cloud's shaded rim, no dark fringe


def save(im, name, q=82):
    im.save(OUT + name, 'WEBP', quality=q, method=6, alpha_quality=90)
    print(name, im.size)


def flatten_clear(im):
    """RGB under alpha 0 → EDGE, so bilinear filtering at cloud edges does not pull in black or stray colour."""
    rgb = Image.new('RGB', im.size, EDGE)
    mask = im.getchannel('A').point(lambda a: 255 if a > 0 else 0)
    rgb.paste(im.convert('RGB'), (0, 0), mask)
    rgb.putalpha(im.getchannel('A'))
    return rgb


def seamless(im, b):
    """Cross-fade the last b pixels of each axis into the first ones: the picture shrinks by b and then tiles.
    out[x] = img[x] past the band; inside it a blend of img[W-b+x] (continues the right edge) into img[x]."""
    w, h = im.size
    ramp = Image.linear_gradient('L').rotate(90).resize((b, h))         # 0 → 255 left to right
    out = im.crop((0, 0, w - b, h))
    out.paste(Image.composite(im.crop((0, 0, b, h)), im.crop((w - b, 0, w, h)), ramp), (0, 0))
    w -= b
    ramp = Image.linear_gradient('L').resize((w, b))                   # 0 → 255 top to bottom
    res = out.crop((0, 0, w, h - b))
    res.paste(Image.composite(out.crop((0, 0, w, b)), out.crop((0, h - b, w, h)), ramp), (0, 0))
    return res


# sky: screen-fixed background, 512×1024 (README)
save(Image.open(SRC + 'sky.jpg').convert('RGB').resize((512, 1024), Image.LANCZOS), 'sky.webp', 85)

# ground: source size kept (no upscaling), edges cross-faded so it tiles both ways. Fields muted and a little
# darker, so the bright lane ribbons stand out of it (laneContrast ≥ 1.35).
g = Image.open(SRC + 'ground.png.jpg').convert('RGB')
g = ImageEnhance.Color(g).enhance(MUTE := 0.85)
g = ImageEnhance.Brightness(g).enhance(DARK := 0.88)
save(seamless(g, 48), 'ground.webp', 80)

# horizon: the cloud band (rows with clouds), joined with its mirror image so it tiles sideways, on a
# 2048×512 canvas transparent above, fading into the haze colour below (it hides the far edge of the ground)
h = Image.open(SRC + 'horizon.png').convert('RGBA')
box = h.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
band = h.crop((0, box[1], h.width, box[3]))
pair = Image.new('RGBA', (band.width * 2, band.height))
pair.paste(band, (0, 0)); pair.paste(band.transpose(Image.FLIP_LEFT_RIGHT), (band.width, 0))
bh = round(band.height * 2048 / pair.width)
pair = pair.resize((2048, bh), Image.LANCZOS)
hz = Image.new('RGBA', (2048, 512), EDGE + (0,))
top = 512 - bh - 40
hz.alpha_composite(pair, (0, top))
fade0, fade1 = top + int(bh * .6), 512 - 40          # haze grows over the lower part of the band, solid at the bottom
haze = Image.new('RGBA', (2048, 512), HAZE + (0,))
ramp = Image.new('L', (1, 512), 0)
for y in range(512):
    t = min(1, max(0, (y - fade0) / (fade1 - fade0)))
    ramp.putpixel((0, y), round(255 * t * t * (3 - 2 * t)))
haze.putalpha(ramp.resize((2048, 512)))
hz.alpha_composite(haze)
save(flatten_clear(hz), 'horizon.webp', 82)


# cloud sprites: every whole cloud of the clouds-near sheet (it is a seamless tile: clouds cut by its edges are
# whole across the wrap, so look in a 2×2 copy), then the single cloud of puff.png. Each goes, centred, into a
# 512×320 cell: the aspect of the scenery sprite (w × 0.62), so the sprite size and keepClear bounds do not depend
# on which picture (or the painted puff) it shows.
def components(a, min_px):
    w, h = a.size; p = a.load(); seen = bytearray(w * h); out = []
    for y in range(h):
        for x in range(w):
            if p[x, y] > 8 and not seen[y * w + x]:
                seen[y * w + x] = 1; st = [(x, y)]; pts = []
                while st:
                    cx, cy = st.pop(); pts.append((cx, cy))
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and p[nx, ny] > 8:
                            seen[ny * w + nx] = 1; st.append((nx, ny))
                if len(pts) >= min_px:
                    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
                    out.append((min(xs), min(ys), max(xs) + 1, max(ys) + 1, pts))
    return out


def cut(im, comp, pad=24):
    """the cloud alone: its own pixels plus soft wisps within pad px of it, nothing of the neighbours"""
    x0, y0, x1, y1, pts = comp
    m = Image.new('L', im.size, 0); mp = m.load()
    for x, y in pts: mp[x, y] = 255
    m = m.filter(ImageFilter.MaxFilter(2 * (pad // 2) + 1)).filter(ImageFilter.MaxFilter(2 * (pad // 2) + 1))
    c = im.copy(); c.putalpha(ImageChops.multiply(im.getchannel('A'), m))
    return c.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))


def cell(c):
    c = c.crop(c.getchannel('A').getbbox())
    k = min(496 / c.width, 304 / c.height)
    c = c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)
    o = Image.new('RGBA', (512, 320), EDGE + (0,))
    o.alpha_composite(c, ((512 - c.width) // 2, (320 - c.height) // 2))
    return flatten_clear(o)


sheet = Image.open(SRC + 'clouds-near.png').convert('RGBA')
W, H = sheet.size
big = Image.new('RGBA', (2 * W, 2 * H))
for dx in (0, W):
    for dy in (0, H):
        big.paste(sheet, (dx, dy))
seen, clouds = set(), []
for comp in components(big.getchannel('A'), 20000):
    x0, y0, x1, y1, _ = comp
    if x0 == 0 or y0 == 0 or x1 == 2 * W or y1 == 2 * H:
        continue                                   # cut by the 2×2 copy's edge: it is whole elsewhere
    key = (x0 % W // 16, y0 % H // 16)
    if key in seen:
        continue
    seen.add(key); clouds.append(cut(big, comp))
puff = Image.open(SRC + 'puff.png').convert('RGBA')
clouds.append(cut(puff, max(components(puff.getchannel('A'), 20000), key=lambda c: len(c[4]))))
for i, c in enumerate(clouds, 1):
    save(cell(c), f'puff-{i}.webp', 82)
