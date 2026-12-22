#!/usr/bin/env python3
"""Prepare the final 4K typography plates from codex's approved title assets.

- Copies the approved endcard (stacked THE LAST / EQUATION + rule + tagline, pre-gilded RGBA)
  to assets/title/endcard.png and derives a soft warm halation plate from its alpha.
- Recolors codex's white prologue alpha into a warm ivory-to-gold micro-line and derives glow.
"""
from PIL import Image, ImageFilter
import numpy as np, os, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ATL = os.path.join(ROOT, 'assets', 'atlas')
OUT = os.path.join(ROOT, 'assets', 'title')
DOCS = os.path.join(ROOT, 'docs')
os.makedirs(OUT, exist_ok=True); os.makedirs(DOCS, exist_ok=True)

def glow_from_alpha(alpha, blur, color, gain=1.6, alpha_scale=0.62, tight_blur=None):
    a = np.asarray(alpha, dtype=np.float32) / 255.0
    ai = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
    wide = np.asarray(ai.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255.0
    g = wide
    if tight_blur is not None:
        tight = np.asarray(ai.filter(ImageFilter.GaussianBlur(tight_blur)), dtype=np.float32) / 255.0
        g = np.clip(wide * 1.0 + tight * 0.7, 0, 1)
    g = np.clip(g * gain, 0, 1) * alpha_scale
    rgba = np.zeros((*g.shape, 4), dtype=np.float32)
    rgba[..., 0] = color[0] / 255.0; rgba[..., 1] = color[1] / 255.0; rgba[..., 2] = color[2] / 255.0
    rgba[..., 3] = g
    return Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), 'RGBA')

def main():
    # --- endcard ---
    src = Image.open(os.path.join(ATL, 'title_endcard_gold_4k.png')).convert('RGBA')
    src.save(os.path.join(OUT, 'endcard.png'), optimize=True)
    alpha = src.getchannel('A')
    glow = glow_from_alpha(alpha, 28, (255, 184, 108), gain=1.9, alpha_scale=0.62, tight_blur=9)
    glow.save(os.path.join(OUT, 'endcard_glow.png'), optimize=True)

    # --- prologue ---
    p = Image.open(os.path.join(ATL, 'title_prologue_4k_alpha.png')).convert('RGBA')
    a = np.asarray(p.getchannel('A'), dtype=np.float32) / 255.0
    H, W = a.shape
    ys = np.clip((np.arange(H, dtype=np.float32) - 1930) / 30.0, 0, 1)[:, None]
    top = np.array([248, 234, 212], dtype=np.float32); bot = np.array([210, 182, 142], dtype=np.float32)
    rgb = top[None, None, :] * (1 - ys[..., None]) + bot[None, None, :] * ys[..., None]
    rgba = np.zeros((H, W, 4), dtype=np.float32)
    rgba[..., :3] = rgb / 255.0
    rgba[..., 3] = a * 0.86
    out = Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), 'RGBA')
    out.save(os.path.join(OUT, 'prologue.png'), optimize=True)
    glow = glow_from_alpha(p.getchannel('A'), 9, (255, 190, 120), gain=1.5, alpha_scale=0.32)
    glow.save(os.path.join(OUT, 'prologue_glow.png'), optimize=True)

    print('prepared endcard.png, endcard_glow.png, prologue.png, prologue_glow.png')

if __name__ == '__main__':
    main()
