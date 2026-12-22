#!/usr/bin/env python3
"""Generate the full-frame title plates for THE LAST EQUATION.

Outputs (3840x2160 RGBA, straight alpha, same film-space layout as the composite):
  assets/title/title_main.png / _glow.png
  assets/title/title_tag.png / _glow.png
  assets/title/prologue.png / _glow.png
  docs/title_card_preview.jpg  (mockup over a dark warm vignette)

Fonts: Cinzel (SIL OFL), Cormorant Garamond (SIL OFL), local copies in assets/atlas/fonts.
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np
import os, math

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, 'assets', 'atlas', 'fonts')
OUT = os.path.join(ROOT, 'assets', 'title')
DOCS = os.path.join(ROOT, 'docs')
os.makedirs(OUT, exist_ok=True); os.makedirs(DOCS, exist_ok=True)

W, H = 3840, 2160
CINZEL = os.path.join(FONTS, 'Cinzel-Variable.ttf')
CORMORANT = os.path.join(FONTS, 'CormorantGaramond-Variable.ttf')
ITALIANA = os.path.join(FONTS, 'Italiana-Regular.ttf')

def font(path, size):
    return ImageFont.truetype(path, size)

def tracked_width(s, f, tracking):
    """Width of a letter-spaced string (tracking in px between chars)."""
    return sum(f.getlength(ch) for ch in s) + tracking * max(0, len(s) - 1)

def draw_tracked(mask_img, s, f, tracking, cx=None, left=None, baseline=0, anchor='center'):
    d = ImageDraw.Draw(mask_img)
    total = tracked_width(s, f, tracking)
    if anchor == 'center':
        x = (cx if cx is not None else W / 2) - total / 2
    else:
        x = left
    for ch in s:
        d.text((x, baseline), ch, font=f, fill=255, anchor='ls')
        x += f.getlength(ch) + tracking
    return total

def make_mask(draw_fn):
    mask = Image.new('L', (W, H), 0)
    draw_fn(mask)
    return mask

def gradient_text(mask, y0, y1, top=(255, 242, 216), bot=(214, 177, 124), alpha=1.0):
    """RGBA layer: text filled with a vertical ivory->antique-gold gradient."""
    a = np.asarray(mask, dtype=np.float32) / 255.0
    ys = np.clip((np.arange(H, dtype=np.float32) - y0) / max(1.0, (y1 - y0)), 0.0, 1.0)[:, None]
    top_a = np.array(top, dtype=np.float32); bot_a = np.array(bot, dtype=np.float32)
    rgb = top_a[None, None, :] * (1 - ys[..., None]) + bot_a[None, None, :] * ys[..., None]
    rgb = np.broadcast_to(rgb, (H, W, 3)).copy()
    rgba = np.zeros((H, W, 4), dtype=np.float32)
    rgba[..., :3] = rgb / 255.0
    rgba[..., 3] = np.clip(a * alpha, 0, 1)
    return Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), 'RGBA')

def glow_from_mask(mask, blur, color=(255, 178, 106), alpha=0.62):
    m = mask.filter(ImageFilter.GaussianBlur(blur))
    a = np.asarray(m, dtype=np.float32) / 255.0
    a = np.clip(a * 1.9, 0, 1) * alpha
    rgba = np.zeros((H, W, 4), dtype=np.float32)
    rgba[..., 0] = color[0] / 255.0; rgba[..., 1] = color[1] / 255.0; rgba[..., 2] = color[2] / 255.0
    rgba[..., 3] = a
    return Image.fromarray((rgba * 255.0 + 0.5).astype(np.uint8), 'RGBA')

# ---------------- layout (film-space pixels at 4K) ----------------
# Art direction lockup: stacked, centred x=0.5; block y≈0.762–0.942.
F_LAST = font(CINZEL, 58)
F_EQ = font(CINZEL, 188)
F_TAG = font(CORMORANT, 47)
F_PRO = font(CINZEL, 27)

TRACK_LAST = 0.60 * 58      # 34.8 px
TRACK_EQ = 0.205 * 188      # 38.5 px
TRACK_TAG = 0.42 * 47       # 19.7 px
TRACK_PRO = 0.35 * 27       # 9.45 px

BASE_LAST = 1730
BASE_EQ = 1932
BASE_TAG = 2020
BASE_PRO = 1956
PRO_LEFT = round(0.062 * W)

def make_main():
    m1 = make_mask(lambda m: draw_tracked(m, 'THE LAST', F_LAST, TRACK_LAST, cx=W/2, baseline=BASE_LAST))
    m2 = make_mask(lambda m: draw_tracked(m, 'EQUATION', F_EQ, TRACK_EQ, cx=W/2, baseline=BASE_EQ))
    # hairlines + centre diamond above the big word, and below it
    orn = Image.new('L', (W, H), 0); d = ImageDraw.Draw(orn)
    # upper hairline flanking a small diamond between THE LAST and EQUATION
    y_rule = 1762
    for sgn in (-1, 1):
        x0 = W/2 + sgn * 92; x1 = W/2 + sgn * 520
        d.line([(x0, y_rule), (x1, y_rule)], fill=150, width=2)
        # taper ends with small dots
        d.ellipse([x1-3, y_rule-3, x1+3, y_rule+3], fill=210)
    cy = y_rule; r = 7
    d.polygon([(W/2, cy-r), (W/2+r, cy), (W/2, cy+r), (W/2-r, cy)], fill=235)
    # lower hairline with diamond
    y_rule2 = 1968
    for sgn in (-1, 1):
        x0 = W/2 + sgn * 70; x1 = W/2 + sgn * 560
        d.line([(x0, y_rule2), (x1, y_rule2)], fill=135, width=2)
        d.ellipse([x1-2.5, y_rule2-2.5, x1+2.5, y_rule2+2.5], fill=190)
    d.polygon([(W/2, y_rule2-5), (W/2+5, y_rule2), (W/2, y_rule2+5), (W/2-5, y_rule2)], fill=220)

    main = gradient_text(m2, 1815, 1932, (255, 244, 222), (214, 176, 122), 0.97)
    # small line, slightly dimmer
    last = gradient_text(m1, 1700, 1732, (247, 231, 201), (222, 191, 145), 0.92)
    # composite orn as warm gold with alpha from mask
    orn_arr = np.asarray(orn, dtype=np.float32) / 255.0
    orn_rgba = np.zeros((H, W, 4), dtype=np.float32)
    orn_rgba[..., 0] = 1.0; orn_rgba[..., 1] = 0.79; orn_rgba[..., 2] = 0.52
    orn_rgba[..., 3] = orn_arr * 0.55
    orn_img = Image.fromarray((orn_rgba * 255).astype(np.uint8), 'RGBA')
    layer = Image.alpha_composite(last, main)
    layer = Image.alpha_composite(layer, orn_img)

    # glow from big + small together
    combined_mask = Image.fromarray(np.maximum(np.asarray(m1), np.asarray(m2)).astype(np.uint8), 'L')
    glow = glow_from_mask(combined_mask, 26, (255, 177, 104), 0.54)
    # tighter glow
    glow2 = glow_from_mask(combined_mask, 8, (255, 204, 142), 0.40)
    glow = Image.alpha_composite(glow2, glow)  # keep separate? flatten additive won't add alpha properly. Just combine luminance.
    # Instead recompute additive: brightness in alpha normalized; use alpha_combined = max; acceptable.
    return layer, glow

def make_tag():
    m = make_mask(lambda m: draw_tracked(m, 'WHERE EVERY LAW FALLS SILENT', F_TAG, TRACK_TAG, cx=W/2, baseline=BASE_TAG))
    layer = gradient_text(m, 1994, 2022, (242, 226, 199), (204, 177, 137), 0.83)
    glow = glow_from_mask(m, 12, (255, 194, 126), 0.40)
    return layer, glow

def make_prologue():
    m = make_mask(lambda m: draw_tracked(m, 'EVERY LAW IS A PROMISE TO THE DARK.', F_PRO, TRACK_PRO, left=PRO_LEFT, baseline=BASE_PRO, anchor='left'))
    layer = gradient_text(m, 1934, 1956, (238, 223, 197), (202, 178, 141), 0.80)
    glow = glow_from_mask(m, 9, (255, 192, 120), 0.30)
    return layer, glow

def save_rgba(img, path):
    img.save(path, optimize=True)
    print('wrote', os.path.relpath(path, ROOT), img.size, os.path.getsize(path))

def over(dst, src):
    return Image.alpha_composite(dst, src)

def main():
    main_l, main_g = make_main()
    tag_l, tag_g = make_tag()
    pro_l, pro_g = make_prologue()
    save_rgba(main_l, os.path.join(OUT, 'title_main.png'))
    save_rgba(main_g, os.path.join(OUT, 'title_main_glow.png'))
    save_rgba(tag_l, os.path.join(OUT, 'title_tag.png'))
    save_rgba(tag_g, os.path.join(OUT, 'title_tag_glow.png'))
    save_rgba(pro_l, os.path.join(OUT, 'prologue.png'))
    save_rgba(pro_g, os.path.join(OUT, 'prologue_glow.png'))

    # Mockup over a deep warm-black background with a hint of the final black sun.
    bg = Image.new('RGB', (W, H), (4, 5, 8))
    arr = np.zeros((H, W, 3), dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    cx, cy = W*0.5, H*0.40
    r = np.sqrt(((xx-cx)/(W*0.43))**2 + ((yy-cy)/(H*0.68))**2)
    halo = np.exp(-np.clip(r-0.18, 0, 9)**2 * 20.0) * np.clip(r, 0.2, 2)
    arr[..., 0] = 4/255 + 0.16*halo*np.exp(-((yy-cy)/(H*0.30))**2)
    arr[..., 1] = 5/255 + 0.085*halo*np.exp(-((yy-cy)/(H*0.30))**2)
    arr[..., 2] = 8/255 + 0.035*halo*np.exp(-((yy-cy)/(H*0.30))**2)
    arr = np.clip(arr, 0, 1)
    bg = Image.fromarray((arr*255).astype(np.uint8), 'RGB').convert('RGBA')
    comp = over(bg, main_g); comp = over(comp, main_l)
    comp = over(comp, tag_g); comp = over(comp, tag_l)
    comp = over(comp, pro_g); comp = over(comp, pro_l)
    comp.convert('RGB').resize((1920, 1080), Image.LANCZOS).save(os.path.join(DOCS, 'title_card_preview.jpg'), quality=92)
    print('wrote docs/title_card_preview.jpg')

if __name__ == '__main__':
    main()
