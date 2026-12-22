#!/usr/bin/env python3
"""Build docs/comparison_reference_vs_hero.jpg from the reference and the current 4K hero."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "docs" / "reference.jpg"
HERO = ROOT / "docs" / "stills" / "hero_0420_4k.jpg"
OUT = ROOT / "docs" / "comparison_reference_vs_hero.jpg"


def font(name, size):
    for cand in ["Cinzel-Variable.ttf", "CormorantGaramond-SemiBold.ttf", "Italiana-Regular.ttf"]:
        p = ROOT / "assets" / "atlas" / "fonts" / cand
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size)
            except Exception:
                pass
    return ImageFont.load_default()


def main():
    W, H = 2400, 1110
    bg = (8, 8, 11)
    im = Image.new("RGB", (W, H), bg)
    d = ImageDraw.Draw(im)
    ref = Image.open(REF).convert("RGB")
    hero = Image.open(HERO).convert("RGB")
    # left: portrait reference, fit to 840 px high
    rw = int(ref.width * 840 / ref.height)
    ref_r = ref.resize((rw, 840), Image.LANCZOS)
    # right: 16:9 hero, width ~1280
    hw = 1300
    hh = int(hero.height * hw / hero.width)
    hero_r = hero.resize((hw, hh), Image.LANCZOS)
    x_ref = 60
    y_img = 128
    im.paste(ref_r, (x_ref, y_img))
    x_hero = 60 + rw + 58
    im.paste(hero_r, (x_hero, y_img + 124))
    d.rectangle([x_ref - 2, y_img - 2, x_ref + rw + 1, y_img + 841], outline=(74, 60, 42), width=2)
    d.rectangle([x_hero - 2, y_img + 122, x_hero + hw + 1, y_img + 124 + hh + 1], outline=(74, 60, 42), width=2)
    f_title = font(None, 44)
    f_label = font(None, 27)
    f_small = font(None, 19)
    d.text((60, 36), "THE LAST EQUATION  ·  SPECTACLE EDITION", font=f_title, fill=(242, 220, 178))
    d.text((60, 92), "REFERENCE  ·  supplied portrait", font=f_label, fill=(190, 168, 130))
    d.text((x_hero, y_img + 78), "HERO BEAT  ·  4.20 s  ·  3840 × 2160  ·  native WebGL2", font=f_label, fill=(190, 168, 130))
    d.text((x_hero, y_img + 160 + hh), "Same idea, pushed for scale: the black hole now owns the frame — 39 %H pure-black shadow,", font=f_small, fill=(160, 142, 112))
    d.text((x_hero, y_img + 186 + hh), "razor photon ring, cold steel rim, lensed-starlight arcs, living gold codex.", font=f_small, fill=(160, 142, 112))
    d.text((60, H - 34), "v1 → v3 change log: docs/SPECTACLE_EDITION.md", font=f_small, fill=(112, 99, 82))
    im.save(OUT, quality=93)
    (ROOT / "out" / "comparison_reference_vs_hero.jpg").write_bytes(OUT.read_bytes())
    print("wrote", OUT)


if __name__ == "__main__":
    main()
