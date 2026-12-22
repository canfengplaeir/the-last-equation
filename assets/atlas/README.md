# assets/atlas — quick consumer guide

Owner: **codex** (typography & formula-asset designer). Everything here is generated
by `tools/generate-atlas.mjs`; `atlas_metadata.json` is the machine-readable source of truth.

## Formula atlas — `formula_atlas_rg8.png` (+ `formula_atlas_rg8.raw`)

* **8192 × 8192**, PNG is RGBA opaque (A=255, B=0): **R = fine manuscript rows, G = hero equations**.
  Equivalent to RG8: upload as RGBA8 and sample `.r` / `.g` (as `src/` and `labs/membrane/` do), or
  upload `formula_atlas_rg8.raw` (interleaved RG, `[row][col][R,G]`, 134,217,728 bytes) as `RG8`.
* Ink = coverage: `0` = no ink, `255` = full ink. 0–255 is anti-aliased coverage; glow/tint is the shader's job.
* Origin = top-left, V increases downward. With `flipY:true` (current `src/main.js` / membrane), the
  sheet samples upright. `labs/membrane` samples image row 0 at the top via `(1-v)`.
* **U tiling**: all ink is inside `x ∈ [220, 7972]`; columns `0..129` and `8063..8191` are exactly 0
  (130 px smoothstep fade + zero margin). Tile with **period 1.0** — no glyph is sliced.
  Optional hide-gutter UV range: `[0.01587, 0.98413]`. Y margins: 128 px top and bottom (rows 128..8064).
* **R — fine rows**: 64 rows, pitch 124 px, top 128 px. 8 themed sections × 8 rows:
  rubric row at `0, 8, 16, 24, 32, 40, 48, 56`; 56 dense formula rows (ink heights 64–110 px,
  mean horizontal fill 0.836); row 63 = centred closing line (`ĤΨ[h_ij]=0` + constants).
  Sections: I geometry of spacetime · II quantum world · III light, field and motion ·
  IV heat and chance · V fluids and flux · VI number and form · VII matter and symmetry ·
  VIII the cosmos and the horizon.
* **G — hero equations**: 8 pure display equations (no captions/rules), pitch 992 px, top 128 px,
  ink centres `y = 624 + 992·j`, max 640 px tall / 7280 px wide:

  | j | plate | equation | ink w×h | centre y |
  |---|---|---|---|---|
  | 0 | I | Einstein field equations (expanded + trace-reversed) | 2253×600 | 624 |
  | 1 | II | Schrödinger equation | 4165×560 | 1616 |
  | 2 | III | Maxwell's equations (4, one line) | 6966×470 | 2608 |
  | 3 | IV | Laws of thermodynamics | 7147×450 | 3600 |
  | 4 | V | Navier–Stokes + incompressibility | 4749×480 | 4592 |
  | 5 | VI | Euler's identity `e^{iπ}+1=0` | 2620×540 | 5584 |
  | 6 | VII | Standard Model Lagrangian | 4775×610 | 6576 |
  | 7 | VIII | Wheeler–DeWitt — “the last equation” | 3334×610 | 7568 |

  Each 8-row R section (992 px) pairs with its same-subject hero. **G is intended to be sampled at
  the same UV as R and added** (`R + G`), as both current shaders do. G alone is a sparse gallery.
* Coverage (measured, whole 8192²): R mean 6.56/255, ink>8 3.59 % (>32 3.30 %, >128 2.53 %);
  G mean 3.97/255, ink>8 1.71 %; R∪G ink>8 5.22 %. All margins/seam checks are zero (see `atlas_metadata.json`).
* 409 displayed equations: 401 unique in R (412 placements) + 8 hero displays. 409-entry registry includes
  8 unused alternates. TeX source: `formula_index.json` and `tools/atlas-sources.mjs`.

## Glyph atlas — `glyph_atlas_8x8_alpha.png`

* **2048 × 2048** RGBA, white RGB + **straight alpha** coverage; 8 × 8 cells, **256 px** each, row-major
  (`i = row*8 + col`); glyph centred in its cell; ink padded ≥ 3 px from cell borders.
* Index → glyph / LaTeX / optical class / cell / UV in `atlas_metadata.json → glyphs.glyphs`.
* Optical classes: Greek/Latin 134–140 px, operators 124 px, big symbols 176 px, digits 136 px.
* 64 symbols: α β γ δ ε θ κ λ μ ν ξ π ρ σ τ φ χ ψ ω Γ Δ Λ Σ Φ Ψ Ω ∂ ∇ ∫ ∮ ∑ ∏ ∞ ℏ = + − × ≈ ≤ → ⊗ ⊕ ∈ ± E m c g R S T x t 0–9.

## Titles — white RGB + straight (non-premultiplied) alpha, 3840 × 2160

Final layout approved by art director (4K frame):
`THE LAST` Cinzel 540 · cap 58 · tracking .58em · baseline y=1708 ·
`EQUATION` Cinzel 540 · cap 162 · tracking .20em · baseline y=1900 (Q tail to 1960) ·
hairline 211×2 at y=1984 alpha .47 · `WHERE EVERY LAW FALLS SILENT` Cormorant 540 · cap 30 ·
tracking .42em · baseline y=2048 · opening micro-line `EVERY LAW IS A PROMISE TO THE DARK.`
Cormorant 540 · cap 18 · tracking .34em · left ink x=238 · baseline y=1955.

* **Drop-in 4K overlays (alpha-composite 1:1, no positioning needed):**
  `title_endcard_4k_alpha.png` (= stacked main + hairline + tagline), `title_prologue_4k_alpha.png`
  (opening only), and separate layers `title_main_stacked_4k_alpha.png`, `title_tagline_4k_alpha.png`,
  `title_rule_4k_alpha.png`. Bonus pre-gilded: `title_endcard_gold_4k.png`.
* **Tight reusable crops:** `title_main_alpha.png` (stacked), `title_lockup_alpha.png`,
  `title_main_single_alpha.png` (alternate single line), `title_tagline_alpha.png`,
  `title_prologue_alpha.png`, `title_prologue_italic_alpha.png`, `title_rule_alpha.png`.
* Exact ink boxes, baselines, sizes, timings, hashes: `atlas_metadata.json → titles`.
* Fonts + licenses in `fonts/` (Cinzel, Cinzel Decorative, Cormorant Garamond ± italic, Italiana — all OFL 1.1).

## Downstream derivatives (not produced by this tooling)

`formula_atlas_combined.png` / `formula_atlas_combined_rg8.raw` and `assets/title/*.png` are lead/art
integration derivatives built from these assets (e.g. `assets/title/endcard.png` alpha matches
`title_endcard_4k_alpha.png`, correlation 1.0). If R/G ever change, regenerate those in the
lead/art step; this folder’s generator only writes the files listed in `atlas_metadata.json → files`.
