#!/usr/bin/env python3
"""Build the afterimage "last equation" ghost-orbit arc textures.

Source: efe_expanded cell of the combined 8192² formula atlas (atlas metadata:
x=7038, y=889, w=611, h=90 in the R channel). The equation is bent along a
circular arc around the afterimage black-sun centre (0.500 W, 0.400 H),
lifted 0.008 H above the original v1 placement and enlarged ~13% for 4K
legibility. Outputs (straight-alpha RGBA, 3840×2160):

  assets/title/last_equation_arc.png       — ivory text (#fff3d6 core)
  assets/title/last_equation_arc_glow.png  — additive gold glow

The composite shader supplies the soft dark clean-lane underlay, so the arc
never fights glyph dust or the vortex behind it.
Run: python tools/make_arc.py  (needs Pillow + numpy).
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ATLAS = ROOT / "assets" / "atlas" / "formula_atlas_combined.png"
OUT = ROOT / "assets" / "title"
OUT.mkdir(parents=True, exist_ok=True)

# efe_expanded cell inside the 8192² atlas (R channel = fine-row ink)
CROP = (7038, 889, 7038 + 611, 889 + 90)
W, H = 3840, 2160
CX = 1920.0
CY = 864.0 - 17.2          # 0.008 H lift; BH centre is (0.500, 0.400) top-down
R = 0.300 * H
TEXT_W = 632.0             # 4K width of the curved equation; cap ≈ 60 px


def main():
    im = Image.open(ATLAS).convert("RGBA")
    crop = np.asarray(im.crop(CROP))[:, :, 0].astype(np.float32) / 255.0
    hsrc, wsrc = crop.shape
    span = TEXT_W / R
    scale = TEXT_W / wsrc

    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx, dy = xx - CX, yy - CY
    rr = np.hypot(dx, dy)
    tt = np.arctan2(dx, dy)                 # 0 = straight down, + = right
    u = (tt / span + 0.5) * (wsrc - 1)
    v = ((rr - R) / scale) + 45.0
    inside = (u >= 0) & (u <= wsrc - 1) & (v >= 0) & (v <= hsrc - 1)
    u0 = np.clip(np.floor(u).astype(np.int32), 0, wsrc - 2)
    v0 = np.clip(np.floor(v).astype(np.int32), 0, hsrc - 2)
    fu = np.clip(u - u0, 0, 1)
    fv = np.clip(v - v0, 0, 1)
    a = (crop[v0, u0] * (1 - fu) * (1 - fv)
         + crop[v0, u0 + 1] * fu * (1 - fv)
         + crop[v0 + 1, u0] * (1 - fu) * fv
         + crop[v0 + 1, u0 + 1] * fu * fv)
    a = np.where(inside, a, 0.0).astype(np.float32)
    a = np.clip((a - 0.025) * 1.28, 0, 1)   # crisper stroke, slightly bolder

    # Warm ivory (#fff3d6 core) text on straight alpha.
    core = np.clip(a * 1.28, 0, 1)
    out = np.zeros((H, W, 4), np.uint8)
    out[:, :, 0] = np.clip((0.93 + 0.07 * core) * 255, 0, 255)
    out[:, :, 1] = np.clip((0.84 + 0.115 * core) * 255, 0, 255)
    out[:, :, 2] = np.clip((0.69 + 0.17 * core) * 255, 0, 255)
    out[:, :, 3] = np.clip(a * 255, 0, 255)
    Image.fromarray(out, "RGBA").save(OUT / "last_equation_arc.png")

    alpha = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8), "L")
    glow = np.asarray(alpha.filter(ImageFilter.GaussianBlur(radius=15))).astype(np.float32) / 255.0
    glow = np.clip(glow * 2.3, 0, 1)
    go = np.zeros((H, W, 4), np.uint8)
    go[:, :, 0] = 255
    go[:, :, 1] = 214
    go[:, :, 2] = 158
    go[:, :, 3] = np.clip(glow * 205, 0, 255).astype(np.uint8)
    Image.fromarray(go, "RGBA").save(OUT / "last_equation_arc_glow.png")

    ys = np.where(a.max(axis=1) > 0.05)[0]
    xs = np.where(a.max(axis=0) > 0.05)[0]
    print(f"wrote {OUT/'last_equation_arc.png'} and glow")
    print(f"bbox: rows {ys.min()}–{ys.max()} ({ys.min()/H:.3f}–{ys.max()/H:.3f} top-down), "
          f"cols {xs.min()}–{xs.max()} ({xs.max()-xs.min()} px wide)")


if __name__ == "__main__":
    main()
