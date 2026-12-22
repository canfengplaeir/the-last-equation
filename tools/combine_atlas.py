#!/usr/bin/env python3
"""Combine the two coverage channels of the Codex atlas into a single clean sheet.

The raw atlas stores dense fine equations in R and 15 large 'hero' plates in G, both over the
same 8192x8192 area. Sampling both directly overprints the hero equations on top of the fine
rows. This tool clears the fine ink inside padded hero-formula boxes, producing a combined
RGBA PNG (R = fine rows with hero gutters, G = hero equations) that reads as a hierarchy:
15 monumental equations framed by dense manuscript rows.

Inputs : assets/atlas/formula_atlas_rg8.png + atlas_metadata.json
Output : assets/atlas/formula_atlas_combined.png (8192x8192 RGBA, B=0, A=255)
         assets/atlas/formula_atlas_combined_rg8.raw (optional raw RG channels)
         docs/atlas_combined_preview.jpg (1024 thumbnail)
"""
from PIL import Image, ImageFilter
import numpy as np, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ATL = os.path.join(ROOT, 'assets', 'atlas')
SRC = os.path.join(ATL, 'formula_atlas_rg8.png')
META = os.path.join(ATL, 'atlas_metadata.json')
OUT = os.path.join(ATL, 'formula_atlas_combined.png')
RAW = os.path.join(ATL, 'formula_atlas_combined_rg8.raw')
DOCS = os.path.join(ROOT, 'docs')
os.makedirs(DOCS, exist_ok=True)

def main():
    im = Image.open(SRC).convert('RGBA')
    W, H = im.size
    a = np.asarray(im).copy()
    R = a[..., 0].astype(np.float32) / 255.0
    G = a[..., 1].astype(np.float32) / 255.0
    meta = json.load(open(META, encoding='utf-8'))

    # Build a LOCAL gutter: erase fine rows only in a halo around the hero-ink strokes
    # (not the whole 992px plate). This preserves the dense manuscript rows while making
    # sure no fine glyph collides with a hero glyph. The eroded lines read like a palimpsest.
    gs = np.asarray(Image.fromarray((np.clip(G * 255.0, 0, 255)).astype(np.uint8)).resize((1024, 1024), Image.BOX),
                    dtype=np.float32) / 255.0
    gm = Image.fromarray((gs > 0.035).astype(np.uint8) * 255)
    # dilate ~56 px at full res (7 px at 1/8 res), plus a small vertical safety margin
    gm = gm.filter(ImageFilter.MaxFilter(9))
    gm = gm.resize((W, H), Image.BILINEAR).filter(ImageFilter.GaussianBlur(10))
    g = np.asarray(gm, dtype=np.float32) / 255.0
    g = np.clip(g * 1.7, 0.0, 1.0)
    R2 = R * (1.0 - g)

    # A touch of ink brightening on the fine rows for a cleaner mid-tone read after downsampling.
    # (The shader applies lighting; here we only shape contrast slightly.)
    R2 = np.clip(R2 * 1.08, 0, 1)
    G2 = np.clip(G * 1.0, 0, 1)

    out = np.zeros((H, W, 4), dtype=np.uint8)
    out[..., 0] = (R2 * 255.0 + 0.5).astype(np.uint8)
    out[..., 1] = (G2 * 255.0 + 0.5).astype(np.uint8)
    out[..., 3] = 255
    Image.fromarray(out, 'RGBA').save(OUT, optimize=True)
    print('wrote', os.path.relpath(OUT, ROOT), os.path.getsize(OUT) // 1024, 'KB')

    # raw RG for fast upload if ever desired
    raw = np.empty((H, W, 2), dtype=np.uint8)
    raw[..., 0] = out[..., 0]; raw[..., 1] = out[..., 1]
    raw.tofile(RAW)
    print('wrote', os.path.relpath(RAW, ROOT), os.path.getsize(RAW) // 1048576, 'MB')

    # preview: warm gold composite
    rr = out[..., 0].astype(np.float32) / 255.0
    gg = out[..., 1].astype(np.float32) / 255.0
    prev = np.zeros((H, W, 3), dtype=np.float32)
    prev[..., 0] = np.clip(rr * 1.0 + gg * 0.95, 0, 1)
    prev[..., 1] = np.clip(rr * 0.64 + gg * 0.82, 0, 1)
    prev[..., 2] = np.clip(rr * 0.24 + gg * 0.56, 0, 1)
    Image.fromarray((prev * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(
        os.path.join(DOCS, 'atlas_combined_preview.jpg'), quality=92)
    print('wrote docs/atlas_combined_preview.jpg')

    # stats
    print('fine coverage mean (pre):', round(float(R.mean()) * 255, 3), ' post:', round(float(R2.mean()) * 255, 3))
    print('hero coverage mean:', round(float(G.mean()) * 255, 3))

if __name__ == '__main__':
    main()
