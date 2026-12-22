# THE LAST EQUATION — ART DIRECTION, STORYBOARD & CAMERA BIBLE

> *Where every law falls silent.*

**Owner:** art (task-4) · **Status:** final · **Runtime:** 15.000 s · 450 frames · 30 fps · 3840×2160
**Source of truth for camera & timing:** [`labs/art/camera-path.js`](../labs/art/camera-path.js) (ES module, no dependencies)
**Plates:** [reference analysis](../labs/art/out/ref_analysis.png) · [palette](../labs/art/out/ref_palette.png) · [storyboard](../labs/art/out/storyboard.png) · [camera path](../labs/art/out/camera_path.png) · [camera tracks](../labs/art/out/camera_curves.png) · [title spec](../labs/art/out/title_layout_spec.png) · [hero blueprint](../labs/art/out/hero_blueprint.png) · [title card comp](../labs/art/out/title_card_3840x2160.png)

---

## 0. The film in one paragraph

A gilded manuscript of every law hangs beside a black hole like a sail. We begin nose-to-vellum inside its gold rows; we pull back and see the whole impossible arrangement — black sun left, wing of equations right, a molten disk between them (**the reference hero**). Then the camera falls, skimming the disk, spiralling into the vortex while the codex tears into gold law-streams. At the closest approach the photon ring flares and the frame floods warm white. Out of that white, the afterimage: a black sun at the exact centre, a thin crown of fire, one final equation orbiting it. Then, and only then, the title.

**Thesis.** Gargantua's violence × a gilded manuscript from the edge of the universe. Everything is built from three contrasts: **microscopic type vs. astronomical void**, **warm fire vs. a 0.3 % cyan rim**, and **surgical highlights in a 76 %-black frame**. The film should feel inevitable, heavy and sacred — never busy, never neon, never a UI.

**Three must-hit frames** (the rest of the film exists to deliver these):

| Hero | time | frame | what must be true |
|---|---|---|---|
| **REVEAL — reference hero** | **4.20 s** | **126** | BH at (0.345, 0.493), shadow Ø 36.6 %H = 21.3 %W; gold sail on the right 56 %W, top-left starfield clean; hot attach at (0.445, 0.41); cyan rim on the leading edge. |
| **EVENT — the last light** | **11.70 s** | **351** | Shadow ≈86 %H, photon ring flaring, law-streams crossing the horizon, camera 0.37 rs above the disk, shake at peak; reads as *falling into the picture*. |
| **SILENCE — end card** | **14.20 s** | **426** | Black sun at (0.500, 0.400), Ø 25.6 %H; thin gold ring, ghost orbit + last equation, title stacked and fully on (13.68→14.68). |

Supporting hero: **0.70 s (f21) INK** — dense gilded rows fill the frame.

---

## 1. Reference analysis — what the image actually does

Source: [`docs/reference.jpg`](reference.jpg) (525×805, portrait 0.652:1), measured in sRGB with numpy/Pillow. Raw numbers: [`labs/art/out/ref_analysis.json`](../labs/art/out/ref_analysis.json). Plate: [`ref_analysis.png`](../labs/art/out/ref_analysis.png), [`ref_palette.png`](../labs/art/out/ref_palette.png).

### 1.1 Composition geometry (normalized x/W, y/H from top-left)

| Element | Measured in the reference | Note |
|---|---|---|
| Black-hole shadow | centre **≈ (0.34, 0.46)**; dark core 0.145 W × 0.093 H (76×75 px); outer silhouette ≈ 0.19 W × 0.13 H | left of centre, slightly above the midline; rim of fire adds the rest |
| Hot spot | **(0.450, 0.412)**, L 0.974 | where the disk meets the sail — the brightest pixel in the image |
| Lower limb knot | **(0.235, 0.555)** | keeps the disk ellipse in balance; second-brightest area |
| Warm field bbox | x **0.179–0.583**, y **0.301–0.610** | only 2.5 % of pixels — the only saturated colour in the frame |
| Codex left boundary | top (0.605, 0.005) → (0.555, 0.20) → (0.485, 0.35) → (0.437, 0.47) → (0.460, 0.61) → (0.530, 0.78) → (0.60, 0.995) | S-curve hugging the shadow; a *wing*, not a wallpaper |
| Codex coverage | right ≈ **56 % W**, full height | rows fan up-right, densest near the attach, dissolving into black at far right |
| Starfield | left ≈ **42 % W**: ~60 specks > L 0.18 (median 2 px); mean L **0.019**, p95 0.025 | the void that gives scale |
| Warm : cool area | 2.5 % warm vs 0.3 % cyan → **8.4 : 1** | cyan is a rim accent only (leading edge, cold highlights) |
| Bright centroid | (0.495, 0.471) | the luminance mass sits slightly right of centre |
| Negative space | 76.3 % of pixels < 0.05; 37.1 % < 0.02 | low-key by construction |

### 1.2 Luminance and contrast (Rec.709 on sRGB JPEG values)

- mean **0.069**, median **0.023**, σ **0.119** (σ/μ = 1.73), p90 0.203, p95 0.333, p99 0.604, p99.9 0.902, max 0.997.
- **76.3 %** of pixels < 0.05 · **37.1 %** < 0.02 · **7.9 %** > 0.25 · **1.0 %** > 0.60.
- Light is concentrated: **top 10 % of pixels carry 55 % of all light**; top 20 % carry 73 %.
- 10×8 mean-luminance grid (in `ref_analysis.json`): left columns are flat ≈0.02; the fire lives on a diagonal — disk cells 0.33–0.35 at cols 2–4, rows 3–4, then the sail 0.08–0.10 to the right.

**Target for our hero frame (graded, display-referred):** mean L **0.07–0.10**, median **0.02–0.03**, <0.05 for **70–78 %** of pixels, >0.25 for **8–12 %**, >0.6 for **1–2 %** (4K bloom makes the highlight tail slightly fatter than the JPEG). If the frame reads middle-grey, it is wrong.

### 1.3 Palette — measured vs. target

| Role | Measured in reference | Art-directed target (HDR, shown sRGB) |
|---|---|---|
| Velvet black / background | `#040405`, `#0e0e11` | `#020305` → `#05080d` (never #000 on lit frames; grain + dither) |
| Warm ramp (dark→light) | `#3b241a`, `#5a3121`, `#69463a`, `#8f573d`, `#b07455`, `#d59770`, `#f0c297`, `#ddb799` (hot mean) | ember `#a13d17` → amber `#ff8a2a` → hot gold `#ffc66b` → white-hot `#fff3d6` |
| Ink | neutral `#848081` (mean), parchment `#d59770` | antique gold ink `#c9a25e` at mid values → `#ffe6b8` near the attach; never pure white except title & hot spot |
| Cyan | `#344046`, `#546e78`, `#78929c` | cold blue `#3f8db8` → cyan rim `#8fd4ff` (1–4 px + bloom fringe) |
| Indigo haze | (not in ref; supplied by 16:9 negative space) | `#0b1520` → `#1c2a3a` dust band only |
| Bloom/halation | warm peach fringe | `#e8a060` at 25–55 % mix, never magenta |

Rules: warm : cool area **8–12 : 1**. No purple, no teal shadows on the fire, no rainbow. Saturation is carried by the disk and the hot attach; the page ink stays ivory-gold and is *lit*, not glowing evenly.

### 1.4 Why it evokes awe (and what we therefore protect)

1. **Scale by contrast of kinds.** Microscopic engraved type sits on the same plane as an astronomical shadow. The eye jumps ten orders of magnitude in one glance. → keep the type *small and dense* against a *large* void.
2. **A single diagonal current.** Disk ellipse, equation rows and the sail's leading edge all rise lower-left → upper-right and pour into the void at (0.34, 0.46). It is a vortex, not a layout. → our camera roll (12.4° at hero) + a sail whose rows rise 10–14° on screen.
3. **The void is a shape.** The shadow is the darkest and most saturated black, edged by a hairline photon ring; it competes with the sail for the eye. → never wash it out with haze; keep the ring crisp, the interior true-black.
4. **Light is matter.** 2.5 % of pixels carry colour; the warm field is molten with halation; cyan is 0.3 %. → surgical highlights, strong bloom, no flat lighting; every bright thing is either fire or gold ink catching fire.
5. **The sail is a body.** A curved silhouette with a cold rim light makes the codex read as a wing, not a backdrop. → silhouette + cyan leading edge + curvature/parallax + rows that bend with the surface.
6. **Negative space earns the scale.** 42 % near-black with only ~60 specks. → **top-left x<0.45, y<0.34 and bottom-left x<0.41, y>0.68 stay starfield** in the hero beat.

### 1.5 16:9 translation (applied at t = 4.20 s)

| Reference (portrait) | Our hero (16:9) |
|---|---|
| BH (0.34, 0.46), Ø ≈0.19 W | BH **(0.345, 0.493)**, Ø **0.367 H = 20.8 % W** (793 px @4K; same *width share* as the reference silhouette) |
| warm field 0.179–0.583 W, 0.301–0.610 H | x 0.13–0.59 W, y 0.30–0.68 H; hot spot (0.460, 0.405); lower knot (0.235, 0.565) |
| codex top (0.605, 0)→attach (0.437, 0.47) | identical normalized S-curve — see §5 |
| left 42 % starfield | left 42 % starfield; **plus** a second, fainter lensed golden arc sweeping behind the hole at x 0.10–0.26, y 0.42–0.60 |
| disk tilt ~18–22° up-right | camera roll **+12.4°** + disk + surface tilt → rows rise 10–14° on screen (classic, weighty; 16° tested and rejected as too dramatic) |
| dense small rows | 45–60 visible rows across the sail height; body glyph cap 0.9–1.4 %H (19–30 px @4K); hero rows 1.3–1.9 %H |

The 16:9 hero loses nothing of the reference idea; the extra width buys the starfield and the second arc. **The lower BH placement (0.493 vs 0.46) is deliberate**: with the wider 16:9 crown of the disk and the top-right mass of the sail, 0.493 centres the luminance mass and leaves headroom.

---

## 2. Storyboard — six beats, 15.0 s, 450 frames

Full board: [`labs/art/out/storyboard.png`](../labs/art/out/storyboard.png) (3000×3660; blocking pass + timeline). Frames are `round(t×30)`; a frame `f` is exposed at `t = f/30`.

| # | Beat | Window (s) | Frames | Hero | Camera | Picture & light | Sound (locked with sound) |
|---|---|---|---|---|---|---|---|
| 01 | **INK** — *The manuscript wakes* | 0.00–2.30 | 0–68 | **0.70 (f21)** | r 11.8→14.8 · h 4.3→3.9 · az 48→29° · elev 21.5→15.2° · fov 44→46.5° · roll 9→11.8° · target on the sheet 3–8 rs ahead | Extreme close glide across the vellum. Gold rows fill the frame; a shallow glint sweeps; embers drift; disk glow bleeds in from lower left; the black sun enters bottom-left from ~1.5 s. Prologue micro-line 0.85→1.25→hold→2.05→2.45. Pull-back begins 1.3 s. | sub drone, bowed metal; tiny airy shimmer at 0.85 as the micro-line appears |
| 02 | **REVEAL** — *The black sun and the codex* | 2.30–5.40 | 69–161 | **4.20 (f126)** | r 16.3→16.4 (2.6) →14.4 · h 3.44→2.20 · az 21.5→5° · elev 12.2→8.8° · fov 48→50° · roll 12.3→11.0° | The reference hero locks at 2.6 s and holds: BH left (0.345, 0.493), shadow 35→39 %H, gold sail right 56 %W, cyan rim sweeping, stars resolve left. Slow push + orbit; foreground embers; the second lensed arc. No type. | hit at 2.30; heartbeat pulse; low brass swell; pulse + riser starts 5.40 |
| 03 | **DESCENT** — *Down toward the fire* | 5.40–8.40 | 162–251 | 7.00 (f210) | r 14.4→9.7 · h 2.20→0.85 · az 5→−24° · elev 8.8→5.0° · fov 50→53° · roll 11→5.5° · BH 0.347→0.363 | Camera falls to ~0.9 rs above the disk plane and orbits left. Shadow swells 39→54 %H; the far disk lifts over it as a lensed "hat"; filaments streak; the sail starts to curl and shed its first glyphs; embers stream past lens. | descent pulse at 5.40; rhythmic pulse; riser builds; first glyph-peel ticks 5.8–8.4 |
| 04 | **COLLAPSE** — *The laws come loose* | 8.40–11.64 | 252–348 | 9.80 (f294) | r 9.7→5.8 · h 0.85→0.38 · az −24→−72° · elev 5.0→3.9° · fov 53→56° · roll 5.5→0.5° · BH 0.363→0.487 · shadow 54→84 %H | Accelerating inward spiral, skimming 0.4–0.8 rs over the disk. The sail tears into gold law-streams wrapping the vortex; photon ring brightens; starfield peels; shake 0.30→1.00; BH drifts to centre. | accelerando: pulse tightens; riser; sub swells; grain of torn paper — 11.64 impact |
| 05 | **EVENT** — *The last light* | 11.64–13.10 | 349–392 | **11.70 (f351)** | r 5.8→4.3 · az −72→−90° · fov 56° · roll 0.2° · shake 1.0→1.45 · BH → (0.50, 0.50) · shadow 84→117 %H | Closest approach. Ring flares; streams cross the horizon; shadow envelops the frame. Whiteout onset 11.86, full 12.00–12.20, decay to 12.62. **Hidden splice at frame 365 = 12.1667 s**. Then hush; afterimage emerges; no type until 13.14. | 11.64 braam/impact → bloom swell to 12.05 → duck to hush 12.05–13.10; sub tail |
| 06 | **SILENCE** — *The black sun remains* | 13.10–15.00 | 393–449 | **14.20 (f426)** | r 28.4→25.2 (slow push) · elev 38.4→39.8° · az −19→−15.8° · fov 42° · roll 8° · BH fixed (0.500, 0.400) · shadow 23.6→26.6 %H | God's-eye afterimage: black sun, thin crown of fire, spent embers, ghost orbit + last equation. Title in 13.14→13.68 (bloom peak 13.30), hold→14.68, out→14.96. Tagline 13.36→13.82→14.62→14.92. Master fade 14.70→15.00; true black at 15.000. | resolution chord at ~13.25–13.45 (title bloom); optional soft shimmer at 13.68–13.90; clean fade 14.70–15.00 |

**Energy curve** (camera speed, window means, rs/s): 1.64 (0–1) → 4.86 (1–2.3) → 3.66 (2.3–3) → **1.15** (3–5.4, the held hero breath) → 2.75 → 2.30 (descent) → 1.73 → 2.09 → 2.42 → 3.01 → 3.36 (collapse) → **4.53** (11.64–11.9) → 4.27 (11.9–12.13) → afterimage 1.4→1.2→0.6 (slow, inexorable drift). There is **no static hold**: afterimage still moves 0.63–1.40 rs/s (≈3 % push over 2.8 s), hero moves 0.98–1.76 rs/s.

**Smallest cut is no cut.** One continuous take 0.00→12.1667, one hidden splice under the whiteout, one take 12.1667→15.00. See §3.3.

---

## 3. Camera choreography

### 3.1 World, conventions and model

- `rs = 1`, black hole at origin, accretion disk in `y = 0`, `+Y` up. Disk inner edge 3.0, outer 13 (bright region 3–8; final beat effectively <10).
- **Azimuth `az = 0°` = camera on +Z; positive az swings toward +X.** `position = (r cos(elev) sin az, r sin(elev), r cos(elev) cos az)`.
- **Roll `+` = horizon rises to the right** (image content rotated CCW). Both camera axes are rolled rigidly:
  `right' = cosρ·right0 − sinρ·up0`, `up' = cosρ·up0 + sinρ·right0` (same as lead's `proto.html` basis). `sampleCamera()` returns the **rolled** `up` *and* `right`.
- **FOV is vertical**, degrees. `tan(fov_h/2) = (16/9)·tan(fov/2)`.
- **Aim model:** `target = d·rightH + e·Y + f·fwdH`, with `rightH = (cos az, 0, −sin az)` and `fwdH = (−sin az, 0, −cos az)`. `d` slides the aim right of the BH (puts it at the left third); `e` raises/lowers the aim; `f < 0` aims at the sheet in front of the BH (INK). The module stores the derived world `target` vectors; `WORLD_KEYFRAMES` exposes them.
- **Shadow size** (static observer): `sin α = b_c·√(1−1/r)/r`, `b_c = 3√3/2 = 2.598`; screen Ø(%H) = `2 tan α / (2 tan(fov/2))`. At hero r=15.40, fov 50° → α=8.70°, Ø 36.6 %H. `shadowGeometry(sampleCamera(t))` returns centre, angular radius, pixel radii and diameter fractions for QA.
- **Interpolation:** position & target — Centripetal Catmull–Rom (Barry–Goldman, α=0.5), C1, no cusps; roll / fov / shake — monotone cubic Hermite (Fritsch–Carlson), no overshoot. `SHOT A` and `SHOT B` are separate splines; `sampleCamera(t)` selects `< 12.1667` = A, `≥` = B.
- **Tremor:** deterministic sum of incommensurate sines on position (≤0.034·amp rs), target (≤0.115·amp rs) and roll (≤0.22·amp°); amplitude track 0.00→0.05 in hero, 0.09–0.30 in descent/collapse, 1.00 at 11.64, 1.45 at 12.14, 0 on shot B. Same `t` → same offsets on every machine; no RNG, no state.
- **Whiteout envelope** is returned by `sampleCamera(t).whiteout` (0→1, ramps 11.86→12.00, holds 1.00 through 12.20, decays to 0 at 12.62) — the compositor should use it rather than re-deriving it.

### 3.2 Keyframes — world coordinates (`WORLD_KEYFRAMES`, rs / degrees)

Position and look-at are in world units (rs). r/h/az/elev are the authored orbit values; roll & fov in degrees.

| t (s) | shot | position (x, y, z) | target (x, y, z) | r | h | elev° | fov° | roll° | shake |
|---|---|---|---|---|---|---|---|---|---|
| 0.000 | A | 8.16, 4.32, 7.35 | 7.58, 3.55, 4.33 | 11.80 | 4.32 | 21.5 | 44.0 | 9.0 | 0.00 |
| 0.550 | A | 7.89, 4.26, 7.89 | 6.79, 3.25, 4.03 | 11.95 | 4.26 | 20.9 | 44.0 | 9.5 | 0.00 |
| 1.300 | A | 7.59, 4.15, 9.71 | 5.68, 2.30, 3.05 | 13.00 | 4.15 | 18.6 | 45.0 | 11.0 | 0.00 |
| 1.900 | A | 6.92, 3.88, 12.49 | 4.53, 1.25, 1.15 | 14.80 | 3.88 | 15.2 | 46.5 | 11.8 | 0.005 |
| 2.300 | A | 5.84, 3.44, 14.82 | 3.76, −1.09, −0.84 | 16.30 | 3.44 | 12.2 | 48.0 | 12.3 | 0.010 |
| 2.600 | A | 4.71, 3.13, 15.40 | 3.86, −1.32, −1.18 | 16.40 | 3.13 | 11.0 | 49.0 | 12.6 | 0.015 |
| 3.000 | A | 3.55, 2.72, 15.36 | 3.88, −1.27, −0.89 | 16.00 | 2.72 | 9.8 | 50.0 | 12.5 | 0.020 |
| 3.900 | A | 2.41, 2.49, 15.21 | 3.84, −1.20, −0.61 | 15.60 | 2.49 | 9.2 | 50.0 | 12.5 | 0.030 |
| 4.700 | A | 1.81, 2.35, 14.70 | 3.70, −1.08, −0.45 | 15.00 | 2.35 | 9.0 | 50.0 | 12.0 | 0.040 |
| 5.400 | A | 1.24, 2.20, 14.18 | 3.56, −0.93, −0.31 | 14.40 | 2.20 | 8.8 | 50.0 | 11.0 | 0.050 |
| 6.200 | A | −0.45, 1.70, 12.88 | 3.24, −0.65, 0.31 | 13.00 | 1.70 | 7.5 | 51.0 | 9.5 | 0.090 |
| 7.000 | A | −2.00, 1.27, 11.35 | 2.78, −0.43, 0.79 | 11.60 | 1.27 | 6.3 | 52.0 | 8.0 | 0.150 |
| 7.800 | A | −3.20, 0.98, 9.85 | 2.24, −0.25, 1.09 | 10.40 | 0.98 | 5.4 | 52.0 | 6.5 | 0.230 |
| 8.400 | A | −3.93, 0.85, 8.83 | 1.91, −0.16, 1.24 | 9.70 | 0.85 | 5.0 | 53.0 | 5.5 | 0.300 |
| 9.200 | A | −4.74, 0.76, 7.73 | 1.46, −0.09, 1.19 | 9.10 | 0.76 | 4.8 | 54.0 | 4.5 | 0.400 |
| 10.000 | A | −5.43, 0.65, 6.24 | 0.86, −0.02, 0.95 | 8.30 | 0.65 | 4.5 | 55.0 | 3.2 | 0.530 |
| 10.700 | A | −5.74, 0.54, 4.64 | 0.34, 0.00, 0.58 | 7.40 | 0.54 | 4.2 | 56.0 | 2.0 | 0.680 |
| 11.200 | A | −5.87, 0.47, 3.19 | 0.10, 0.00, 0.29 | 6.70 | 0.47 | 4.0 | 56.0 | 1.0 | 0.820 |
| 11.640 | A | −5.50, 0.39, 1.79 | 0.03, 0.00, 0.10 | 5.80 | 0.39 | 3.9 | 56.0 | 0.5 | 1.000 |
| 11.900 | A | −4.92, 0.33, 0.82 | 0.00, 0.00, 0.03 | 5.00 | 0.33 | 3.8 | 56.0 | 0.3 | 1.250 |
| 12.1667 | A | −4.29, 0.28, 0.00 | 0.00, 0.00, 0.00 | 4.30 | 0.28 | 3.7 | 56.0 | 0.2 | 1.450 |
| 12.1667 | B | −7.25, 17.64, 21.04 | −0.29, −2.94, −0.10 | 28.40 | 17.64 | 38.4 | 42.0 | 8.0 | 0.00 |
| 13.000 | B | −6.65, 17.29, 20.46 | −0.28, −2.87, −0.09 | 27.60 | 17.29 | 38.8 | 42.0 | 8.0 | 0.00 |
| 13.800 | B | −6.02, 16.85, 19.68 | −0.27, −2.79, −0.08 | 26.60 | 16.85 | 39.3 | 42.0 | 8.0 | 0.00 |
| 14.500 | B | −5.58, 16.45, 19.08 | −0.26, −2.72, −0.08 | 25.80 | 16.45 | 39.6 | 42.0 | 8.0 | 0.00 |
| 15.000 | B | −5.27, 16.13, 18.63 | −0.26, −2.67, −0.07 | 25.20 | 16.13 | 39.8 | 42.0 | 8.0 | 0.00 |

*These are the actual saved keyframe values; `sampleCamera` interpolates between them. Note the aim point sits ~1.2 rs below the BH at hero (target y ≈ −1.2): with roll 12.4° this puts the BH at y=0.493 — not at the aim point.*

### 3.3 Framing readout (sampled every frame; `tools/dump_camera.mjs`, 31/31 checks pass)

| t | r | h | az° | elev° | BH x | BH y | shadow Ø %H | shadow Ø %W | fov° | roll° | speed rs/s |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 0.00 | 11.80 | 4.32 | 48.0 | 21.5 | 0.047 | 0.896 | 70.2 | 45.2 | 44.0 | 9.0 | 0.55 |
| 0.70 | 12.06 | 4.24 | 43.9 | 20.6 | 0.187 | 0.784 | 60.1 | 36.3 | 44.1 | 9.7 | 2.16 |
| 1.30 | 13.00 | 4.15 | 38.0 | 18.6 | 0.257 | 0.692 | 51.5 | 30.4 | 45.0 | 11.0 | 3.53 |
| 2.30 | 16.30 | 3.44 | 21.5 | 12.2 | 0.342 | 0.492 | 36.1 | 20.9 | 48.0 | 12.3 | 5.01 |
| 2.60 | 16.40 | 3.13 | 17.0 | 11.0 | 0.343 | 0.490 | 35.1 | 20.4 | 49.0 | 12.6 | 3.61 |
| 3.00 | 16.00 | 2.72 | 13.0 | 9.8 | 0.345 | 0.490 | 35.2 | 20.5 | 50.0 | 12.5 | 2.17 |
| **4.20** | **15.40** | **2.44** | **8.2** | **9.1** | **0.345** | **0.493** | **36.6** | **21.3** | **50.0** | **12.4** | **0.98** |
| 5.40 | 14.40 | 2.20 | 5.0 | 8.8 | 0.347 | 0.496 | 39.1 | 22.7 | 50.0 | 11.0 | 1.76 |
| 7.00 | 11.60 | 1.28 | −10.0 | 6.3 | 0.352 | 0.503 | 46.4 | 27.0 | 52.0 | 8.0 | 2.63 |
| 8.40 | 9.70 | 0.85 | −24.0 | 5.0 | 0.363 | 0.507 | 54.2 | 31.4 | 53.0 | 5.6 | 2.00 |
| 9.20 | 9.10 | 0.77 | −31.5 | 4.8 | 0.381 | 0.508 | 56.2 | 32.2 | 54.0 | 4.4 | 2.07 |
| 10.00 | 8.30 | 0.66 | −41.0 | 4.5 | 0.413 | 0.511 | 59.7 | 34.0 | 55.0 | 3.3 | 2.16 |
| 10.70 | 7.40 | 0.53 | −51.0 | 4.2 | 0.448 | 0.507 | 65.2 | 36.9 | 56.0 | 1.9 | 3.09 |
| 11.20 | 6.70 | 0.48 | −61.5 | 4.0 | 0.478 | 0.507 | 72.0 | 40.6 | 56.0 | 1.0 | 2.57 |
| **11.64** | **5.80** | **0.38** | **−72.0** | **3.9** | **0.487** | **0.506** | **84.1** | **47.3** | **56.0** | **0.4** | **3.59** |
| 11.90 | 5.00 | 0.32 | −80.5 | 3.8 | 0.498 | 0.519* | 98.3 | 55.3 | 56.0 | 0.0 | 4.87 |
| 12.00 | 4.73 | 0.31 | −84.0 | 3.8 | 0.497 | 0.495* | 105.1 | 59.1 | 56.0 | 0.3 | 3.04 |
| 12.13 | 4.39 | 0.30 | −88.8 | 3.7 | 0.501 | 0.498* | 116.0 | 65.3 | 56.0 | 0.3 | 4.27 |
| **12.17 B** | **28.40** | **17.64** | **−19.0** | **38.4** | **0.500** | **0.400** | **23.6** | **13.2** | **42.0** | **8.0** | — |
| 13.30 | 27.24 | 17.13 | −17.6 | 39.0 | 0.500 | 0.400 | 24.6 | 13.8 | 42.0 | 8.0 | 1.40 |
| **14.20** | **26.14** | **16.62** | **−16.6** | **39.5** | **0.500** | **0.400** | **25.6** | **14.4** | **42.0** | **8.0** | **1.20** |
| 15.00 | 25.20 | 16.13 | −15.8 | 39.8 | 0.500 | 0.400 | 26.6 | 14.9 | 42.0 | 8.0 | 0.63 |

\* at 11.9–12.13 the shake (amp 1.25–1.45) is intentionally visible on the BH position (±0.02); nominal target is (0.500, 0.500).
Speed = |dP/dt| from central differences (per-frame camera step max **0.237 rs** at t=2.03 — no teleports inside a take). The only discontinuity is the hidden splice: 4.29 rs from the BH at 12.1667 → 28.4 rs at 12.1667B.

### 3.4 Verdict — continuous take or cut?

**Recommendation: ONE continuous accelerating take 0.00–12.1667 s + ONE motivated "horizon-blink" hidden splice at 12.1667 s (frame 365) + ONE continuous afterimage take 12.1667–15.00 s. There is never a visible hard cut.**

Why:
1. **The fall must feel irreversible.** A hard cut at the peak would release the tension; an uninterrupted accelerating inward spiral (window means 1.73→4.53 rs/s; shadow 54→98→117 %H) delivers the "falling into the picture" feeling. A cut would turn it into two shots.
2. **A physical return is impossible.** Once the camera is 0.3 rs above the disk at r=4.3, there is no honest way to pull back to a god's-eye in 2 s without the move looking like a rewind. The god's-eye is an *afterimage*, not a camera move.
3. **The flash is the edit.** At 12.00–12.20 the frame is 100 % warm-white with anamorphic bloom; at 12.1667 the camera path swaps (last plunge frame **364** = 12.1333 s; first afterimage frame **365** = 12.1667 s) while the whole frame is clipped to white. The reveal of the afterimage happens as the bloom clears (12.20→12.62). No viewer can perceive a cut; the splice is exactly frame-accurate and deterministic.
4. **The afterimage then still moves** — r 28.4→25.2, az −19→−15.8°, elev 38.4→39.8° — a 3 % push and gentle orbit so the last 2.8 s never freeze; the hold is *emotional*, not static.
5. **Rejected alternatives:** (a) hard cut at 12.0 — breaks the single-fall thesis and produces a visible edit at the exact moment of maximum attention; (b) continuous pull-back out of the plunge — physically dishonest, reads as a zoom-out, and needs a 6× radius change in <1 s; (c) two-shot with cut at 13.1 — leaves the 11.64–13.1 bloom orphaned and loses the reference's final "black sun remains" punch.

Implementation: **do not blend the two camera states**. Use the hard swap at frame 365 (`t < 12.1667 ? A : B`), covered by whiteout = 1.0 from 12.00–12.20 (so frame 365 is at whiteout peak). If a cross-dissolve is ever needed for a softer look, dissolve the *rendered images* 364→365 under the white, never the camera parameters.

**Whiteout / bloom timing (picture-space):** onset 11.86 → full 12.00; hold 12.00–12.20; clear 12.20→12.62. Peak exposure should clip cleanly to a warm white (`#fff4e4`-ish, not pure #fff), with anamorphic horizontal streak and a 2–4 frame chromatic fringe at the edges. Then hush: 12.62–13.14 has no type, low motion, only afterimage and dying embers.

### 3.5 Module contract (`labs/art/camera-path.js`)

```js
import { sampleCamera, TIMELINE, BEATS, WORLD_KEYFRAMES, SPLICE_T,
         shadowGeometry, projectPoint, cameraAtFrame, DURATION, FPS, FRAMES } from './camera-path.js';

const cam = sampleCamera(t);        // t seconds, clamped 0..15
// cam = {
//   t, frame, shot: 'plunge'|'afterimage', beat: 'ink'|'reveal'|'descent'|'collapse'|'event'|'silence',
//   position:[x,y,z], target:[x,y,z], up:[x,y,z], forward:[x,y,z], right:[x,y,z],   // up/right are ROLLED
//   roll:degrees, fov:degrees, fovRad,
//   shake:0..1.45, shakeOffset:{pos,tgt,roll},      // already applied to the returned vectors
//   orbit:{r,az,elev}, focus, whiteout:0..1
// };
```

- `sampleCamera().position/target/roll/fov` are all a renderer needs: build the camera basis from them exactly as `lead/proto.html` does (both axes rolled). If you instead consume `cam.up`, use `cam.right` too (both are rolled) — mixing `up`(rolled) with a freshly-computed unrolled right will shear the frame.
- `cam.whiteout` is the compositor's bloom envelope (0→1→0, above). `cam.shakeOffset` is informational; the returned vectors already include it.
- `projectPoint(Q, cam, 16/9)` → `{x,y,z,ndcX,ndcY,visible}` (normalized screen, y down). `shadowGeometry(cam)` → `{center, angularRadiusDeg, radiusPx, diameterFracH, diameterFracW, r}`.
- `TIMELINE` (exported, frozen): beats, hero frames, whiteout, splice, prologue/title/tagline fades, master fade. Use these constants in the compositor and sound cue sheet; they are the single source of truth.
- `globalThis.LAST_EQUATION_CAMERA` is attached for classic `<script>` use.
- QA: `node labs/art/tools/dump_camera.mjs` → prints the keyframe table, dynamics, 31 checks and writes `labs/art/out/camera_samples.json` (per-frame world state + framing).
- Validated against the lead's real WebGL2 prototype at t=4.20: shadow lands at (0.345, 0.493) and reads as the intended hero; see `.tmp/lead/out/artcheck_finalpath_hero.png`.

---

## 4. Lighting direction

**Three sources, one key, one rim, no fill.**

| Source | World / screen placement | Colour | Character |
|---|---|---|---|
| **Warm key — the disk** | below and slightly in front; on the hero frame the light mass climbs from the lower-left through the attach at screen (0.44, 0.41); at t=4.2 it is ~8° below camera and to the left | ember `#a13d17` → amber `#ff8a2a` → gold `#ffc66b` → white-hot `#fff3d6` | grazing, hard-ish, with wide halation; it should **raking-light the vellum** so glyph edges catch fire and grooves fall to umber (`#1c140c`) |
| **Photon ring / hot attach** | the shadow rim and the disk–sail attach (0.445, 0.41) | ivory `#fff3d6`, 4–10× the page exposure in linear HDR | surgical: thin (1–3 px core at 4K) + 30–90 px warm bloom; never a fat glow |
| **Cyan rim** | leading (left) edge of the sail, the disk's cool limb, the inner shadow edge | `#8fd4ff` at the edge → `#3f8db8` falloff | thin, 1–4 px + bloom fringe; means "cold space light", not a second key. Total cyan ≈ 0.3 % of area |
| **Indigo haze** (fill) | star field only; diagonal band lower-left → upper-right; a cool faint halo inside the outer ring | `#0b1520`–`#1c2a3a` | ≤ 3–5 % of local luminance; background must still read near-black |

**Hero-frame lighting recipe (t=4.2):**
- Key direction on the sail: from the attach (left, slightly below) → toward upper-right. Ink brightness peaks in the first 10–25 % of the sail after the boundary and falls **35–45 %** toward the right edge; the bottom fifth drops into shadow. Rows nearest the attach pass through gold → white-hot; far rows are antique gold on near-black vellum.
- The top-left third of the sail catches the **cyan rim** along the boundary: a razor-cold line against the warm page (this single detail is what makes the sail feel 3D and "physical").
- Stars behind the sail must be **occluded by the vellum**; stars in the left void remain crisp. Slight dust silhouetting is welcome; no stars over ink.
- The shadow interior: true near-black `#010203` with no bounce light except a 1–2 px cold line inside the photon ring. Do not add a fill inside the shadow.
- Disk: molten filaments, strong Doppler asymmetry (approaching limb brighter/cooler → amber; receding limb deep ember); lensed far side forms the "hat" above the shadow; keep the bottom arc hot and the top arc slightly cooler/dimmer for depth.
- Halation/Bloom thresholds (linear HDR, before tone-map): bloom from >0.8; anamorphic horizontal streak 2–5 % frame width for pixels >4.0; halation (blurred, warm-peach) for >1.2. Target: hero highlight tail 1–2 % pixels >0.6 display; no large clipped white areas except the Event and the title.

**Final beat (t=13.1–15.0) lighting:** the crown should be **thin and golden**, not a fat white donut. Keep bright emission mostly r 3.2–6.0 rs, a faint filament skirt to r≈8, **and effectively extinguish disk emission beyond r≈10 rs** so the bottom 26 % of the frame stays near-black for the title. Ghost orbit (glyph embers + last equation) at r≈9.1–10.5. Sun center (0.500, 0.400), Ø 25.6 %H at 14.2. A soft warm aura (0.03–0.08 linear) around the ring is fine; keep the title zone clean. Bottom vignette 0.44 + soft title oval 0.20 (as in the comp) is recommended.

---

## 5. Hero composition blueprint (t = 4.20 s)

Plate: [`hero_blueprint.png`](../labs/art/out/hero_blueprint.png). All coordinates normalized to the 3840×2160 frame.

| Landmark | x | y |
|---|---|---|
| Shadow centre | **0.345** | **0.493** |
| Shadow Ø | 0.367 H (793 px) = 0.208 W | — |
| Hot spot (disk meets sail) | 0.460 | 0.405 |
| Lower limb knot | 0.235 | 0.565 |
| Warm field bbox | 0.13–0.59 | 0.30–0.68 |
| Second lensed arc | 0.10–0.26 | 0.42–0.60 |
| Starfield zones (keep clean) | x < 0.45 | y < 0.34 |
| | x < 0.41 | y > 0.68 |
| **Codex left boundary** (in order) | 0.600 → 0.575 → 0.540 → 0.500 → 0.458 → 0.440 → 0.435 → 0.448 → 0.475 → 0.520 → 0.565 → 0.600 | 0.000 → 0.100 → 0.220 → 0.310 → 0.385 → 0.425 → 0.500 → 0.570 → 0.660 → 0.770 → 0.880 → 0.995 |

- **Codex coverage:** right ≈ 56 %W, full height; rows rise up-right **10–14°** on screen at hero; 45–60 visible rows; body glyph cap 0.9–1.4 %H, hero rows 1.3–1.9 %H. (The lead's current prototype rows are 3–4× that size; shrink the atlas UV scale accordingly. Dense, small rows are non-negotiable for the "manuscript" feeling.)
- **Top-left must remain starfield.** The sail's top-left corner sits at (0.600, 0.000). If the page extends left of x≈0.52 for y<0.32, the reference composition breaks. (Lead has fixed the boundary; keep this as a regression check.)
- **Leading-edge rim:** cyan 1–4 px along the boundary above the attach; from the attach downward the edge falls into a shadowed fold (no cyan) so the sail reads as wrapping the disk.
- **Negative space:** left 42 % contains 35–70 visible stars (2–4 bright, rest 1–2 px), mean L 0.02; faint indigo diagonal band. Nothing else — no UI, no grid, no glyph particles over the void except ≤8 drifting embers near the bottom-left.
- **Motion at hero:** slow push (r 16.4→14.4, 2.6→5.4 s), 2°/s orbit, roll easing 12.6→11.0°, fov 49→50°; the disk rotates/shears; the page flow drifts; cyan rim sweeps along the boundary; embers cross. No dead hold.

**Shareable sheet boundary to membrane** (world, hero proxy): the reference landmarks back-project to a sail spanning x 2.1–19.6, y −9.3…+5.2, z −1.9…+4.5, hugging the BH on the right and bowing toward the camera. The art-dept proxy grid lives in `labs/art/out/sheet_proxy.json` (for blocking only — membrane/lead own the real geometry). Row direction: along +X with ~10–14° screen rise; hero attach near (x≈2.5–3.5, y≈0.5–1.5, z≈1.5–3).

---

## 6. Lens, finish, colour grade

**Lens feel — large-format anamorphic, 45–52° kingdom:**
- Vertical FOV: 44° (INK) → 46.5° (1.9) → 48–50° (hero) → 51–53° (descent) → 54–56° (collapse/event) → **42°** (afterimage, slightly longer, reverent). The 42° drop at the splice is hidden by the whiteout; it makes the afterimage feel compressed/iconic.
- Roll: 9–12.6° in INK→hero (dutch, horizon rising right), easing to 0 by 11.6; afterimage 8°.
- Subtle barrel distortion (k1 ≈ −0.015…−0.025) and chromatic aberration growing toward edges (R/B radial offset 0.5–1.5 px at 4K; peaks during Event), no fisheye.
- Anamorphic horizontal bloom/streak on the hottest highlights (2–4 % frame width, additive, orange-gold, not blue); vertical halation slightly tighter. Bloom must be multi-scale (tight 4–8 px, mid 20–40 px, wide 80–160 px at 4K).
- Vignette: 0.35–0.45 corners, stronger on the bottom in afterimage (protect the title), none obvious in the centre.
- Grain: animated fine grain, σ ≈ 0.008–0.012 display units at 4K; plus ±1 LSB dither before 8-bit. No static noise; grain should sit more in mid/dark than in clipped highlights.

**Grade:**
- ACES/filmic tone map; exposure calibrated so hero stats hit: mean L 0.07–0.10, median 0.02–0.03, 70–78 % below 0.05, 8–12 % above 0.25, 1–2 % above 0.6.
- Black point: after tone map, lift the deepest shadows into `#020305`–`#05080d` (never pure #000 in lit frames); keep shadow hue slightly blue, highlight slightly warm. No crush of the page's umber grooves.
- Saturation: disk + attach 1.0–1.15×; page ink 0.85–1.0× (ivory, not yellow); shadows –10 % saturation. Avoid neon; keep the warm:cool area ratio 8–12:1; no purple, no teal cast on warm light.
- White point: only the title, the Event bloom and the hot spot exceed ~0.9 display. Bloom adds warm peach (`#e8a060`).
- Optional subtle bloom "breathing" per beat (×0.85 in INK → ×1.0 hero → ×1.15 collapse → ×1.4 event → ×0.8 afterimage).

---

## 7. Title & typography

Final look is a **stacked lockup**. Assets: codex placed 4K overlays in `assets/atlas/` — `title_endcard_4k_alpha.png` (stacked main + hairline + tagline placed 1:1) or separate `title_main_stacked_4k_alpha.png`, `title_tagline_4k_alpha.png`, `title_rule_4k_alpha.png`; opening line `title_prologue_4k_alpha.png`. My comp ([`title_card_3840x2160.png`](../labs/art/out/title_card_3840x2160.png)) composites exactly those three overlay layers (tinted: title `#fff3d6`, tagline `#dac9ae`, rule `#c9a25e`).

**4K layout (measured ink boxes from `atlas_metadata.json` → `titles.final_4k_layout`):**

| Element | Type | Size / tracking | Ink box (4K) | Baseline | Notes |
|---|---|---|---|---|---|
| THE LAST | Cinzel 540, `#fff3d6` | cap 58 px · +0.58 em | x 1554–2286 (732 px), y 1649–1711 | y **1708** (0.791 H) | cap top 0.763 H |
| EQUATION | Cinzel 540, `#fff3d6` | cap 162 px · +0.20 em | x 1140–2699 (1559 px), y 1736–1960 | y **1900** (0.880 H) | cap top 0.805 H; **Q tail to y=1960** |
| hairline | 211×2 px, `#c9a25e` @ 47 % | x 1814–2025 | y **1984** (0.919 H) | — | 24 px clear of Q tail |
| WHERE EVERY LAW FALLS SILENT | Cormorant Garamond 540, `#dac9ae` | cap 30 px · +0.42 em | x 1258–2582 (1324 px), y 2016–2050 | y **2048** (0.948 H) | 58 px below Q tail |
| PROLOGUE (opening only) | Cormorant Garamond 540, ivory 72 % | cap 18 px · +0.34 em | x 238–1153 (915 px), y 1936–1957 | y **1955** (0.905 H) | left ink 0.062 W; text incl. period |

- Block: **cap top 1649 (0.764 H) → tagline bottom 2050 (0.949 H)**; bottom margin 110 px (5.1 %). Centered x = 1920.
- **Spacing gotcha:** the Cinzel Q descends **60 px** below baseline at cap 162. Do not put a rule or tagline within 20 px of y=1960. (The earlier 1918-baseline proposal collided; final 1900/1984/2048 is fixed.)
- Title colour is the film's only pure warm-white; give it a soft warm glow (blur alpha 3 & 16, 0.28/0.58 mix, `#ffae57`-ish, ≤0.38 additive) and keep the rest of the frame below it. No drop shadow, no outline, no gradient fill on the type.

**Timing (frame-accurate, from `TIMELINE`):**

| Element | in | full | hold until | out | notes |
|---|---|---|---|---|---|
| Prologue micro-line | **0.85** (f26) | 1.25 (f38) | 2.05 (f62) | 2.45 (f74) | bottom-left x=0.062 W, baseline 0.905 H, cap 18 px; no opening logotype |
| TITLE | **13.14** (f394) | **13.68** (f410) | 14.68 (f440) | 14.96 (f449) | bloom peak **13.30**; reading window 13.68–14.68 (1.0 s) |
| TAGLINE | 13.36 (f401) | 13.82 (f415) | 14.62 (f439) | 14.92 (f448) | follows the title by 0.22 s |
| Master fade (all picture) | 14.70 | — | — | 15.00 | linear-ish smooth; true black at 15.000 |

All fades are **opacity only** (smoothstep in/out); optional +6 px upward drift over the title's in-phase, no slide/zoom/bounce. Bloom is additive and peaks at 13.30 — a warm halo swell over the title, never a white flash. After 13.68 nothing moves except embers/glyph orbit and the slow push. Fade curves plotted in [`title_layout_spec.png`](../labs/art/out/title_layout_spec.png).

**Opening restraint:** no opening logotype. One 18 px-cap, +0.34 em micro-line, lower-left: **“EVERY LAW IS A PROMISE TO THE DARK.”** It fades in over 0.4 s, holds ~0.8 s, is gone by 2.45 s. It is the only type before the title and should never compete with the gold rows.

**Why stacked:** a single-line title at this scale (2300 px) is elegant but generic; the small “THE LAST” over a monumental “EQUATION” creates the same micro-vs-macro rhyme as the film — small litany over the big law. It also sits in the lower third like a monument, leaving the black sun alone above it.

**Restraint checklist:** no logo mark, no credits, no subtitle, no rules/orbits above the title, no letter-by-letter flicker, no glitch, no underline except the 211 px hairline, no text over the sun/ring.

---

## 8. Pacing, edit rhythm & must-hit QA

- **Do not hold longer than ~0.7 s without changing something.** Every beat has at least one continuous motion: camera position/roll/fov, page flow, disk shear, embers, glyph peel, ghost-orbit drift. The title hold (13.68–14.68) still pushes 1.2 rs/s and has glyph orbit + embers.
- **Breath before the final image:** 12.62–13.14 is the quietest second of the film — no type, no riser, only afterimage, ring settling, faint ember tick. Let the music breathe too.
- **Build → climax → hush:** energy peaks at 11.64–11.90; the afterimage is a long exhale; the title lands 12 frames after the hush starts (in-frame) and blooms at 13.30.
- **Frame budget:** 450 frames = 365 plunge frames + 85 afterimage frames. Splice between f364 and f365. Whiteout peak f360–f366. Title f394–f449. Master fade f441–f449.

**QA gates (art):**

| Gate | Check | Where |
|---|---|---|
| Camera invariants | 31/31 checks: hero BH x 0.31–0.38, y 0.44–0.54, shadow 28–40 %H, r 14–17, |h| 2–3.5; final BH (0.50, 0.40) ±0.02, shadow 23–31 %H; FOV 42–56; roll 0–17; max frame step <0.35 rs; collapse speed accelerates | `node labs/art/tools/dump_camera.mjs` |
| Hero render | shadow centre (0.345±0.015, 0.493±0.015), Ø 0.36–0.37 H; top-left x<0.48,y<0.33 is starfield; sail visible right 50–58 %W; hot attach bright | compare to `ref_analysis.png`; `hero_blueprint.png` |
| Hero histogram | mean L 0.07–0.10; <0.05 for 70–78 % of pixels; >0.25 for 8–12 % | measure the 4K hero PNG |
| No visible cut | frame 364→365 hidden under `whiteout=1`; no camera blend | inspect 4K frames 360–370 |
| Final frame | BH (0.500, 0.400); title ink as in §7; bottom y>0.74 dark; title fully on by 13.68 | `title_layout_spec.png`; `title_card_3840x2160.png` |
| End | black at 15.000; title out by 14.96; no residual afterimage > L 0.01 | last 5 frames |
| Type | only prologue micro-line + title + tagline + hairline; title = only pure warm-white | — |

---

## 9. Coordination notes, decisions & open items

**Locked with lead (messages, 17:5x–18:0x):**
- Roll convention flipped to match the lead's CCW basis; hero roll reduced 16° → **12.5° max** (lead's note: more classic, weighty). Aim offsets re-solved; validated against the lead's WebGL2 prototype (`.tmp/lead/out/artcheck_finalpath_hero.png` at t=4.20 reads correctly: BH ~ (0.345, 0.493), shadow ~36 %H).
- Hidden splice at **frame 365 = 12.1667 s** under the whiteout; lead confirmed this works conceptually.
- Lead is reshaping the sheet boundary so the top-left stays starfield; adding a spiral "law vortex" around the BH for shot B. Shot B parameters (r≈26, elev≈39.5°, fov 42°, roll 8°) are designed for it.
- Title fades exactly as specified; codex shipped the stacked overlays and prologue to these numbers (measured ink boxes above).
- Art→sound cue sheet sent: 2.30, 5.40, 8.40, 11.64, 11.86, 12.00–12.20, 12.1667 splice, 12.62 hush, 13.14/13.30/13.68 title, 13.82, 14.62, 14.68, 14.70, 14.96, 15.00.

**Important handoff details:**
- `sampleCamera()`'s `right`/`up` are both rolled after the basis fix. If the lead's runtime builds its own basis from `position/target/roll` (as `proto.html` does), nothing changes. If it consumes `cam.up`, it must also use `cam.right` (not recompute an unrolled right).
- `whiteout` is provided by `sampleCamera(t).whiteout`; use it (or `TIMELINE.whiteout`) so the splice stays covered.
- Title assets are 1:1 placed at 3840×2160: `title_endcard_4k_alpha.png` (all three layers combined), or separate main/tagline/rule for independent timed fades + prologue for the opening.
- For the final frame, **extinguish disk emission beyond r≈10 rs** (or darken with a radial falloff) so y>0.74 H stays clean for the title; the current prototype's wide ring is too hot/white at the bottom. Grade the crown toward gold/ember; save white for the title.
- Current prototype's hero page rows are 3–4× too large; aim for 45–60 visible rows, body glyph cap 0.9–1.4 %H. The reference's manuscript feel depends on dense small type. (The codex atlas R channel is dense enough; scale UVs down.)
- The second golden lensed arc behind the hole (left, x 0.10–0.26, y 0.42–0.60) is an "ADD" for 16:9; keep it thin and faint, never a second disk.
- If hero roll is ever revisited, stay in **11–13°**; 16° was tested and rejected as over-dramatic.

**Known gaps in the art comps (intentional):**
- `title_card_*.png` is a **design comp**, not a render: the ring/disk are a 2D procedural target (turbulent annulus + photon ring + glyph orbit + last equation), not the geodesic film. The real final frame must come from lead's WebGL2 renderer; the comp pins placement, scale, colour and type.
- `storyboard.png` panels are blocking frames from an independent numpy Schwarzschild integrator (art dept, 480×270 → upscaled) + proxy sail rows; INK panel is an atlas close-up comp. They validate composition/sightlines, not final look.
- The sheet proxy (`sheet_proxy.json`) is a hero-screen-derived sail, not the membrane's real geometry; only used for blocking and the top-down footprint.
- `title_card_3840x2160.png` uses codex's placed overlay layers, tinted; if codex re-exports with changed metrics, re-run `labs/art/tools/title_card.py` to refresh.

---

## 10. File index & reproduction

```
labs/art/camera-path.js            camera module (single source of truth for camera + TIMELINE)
labs/art/package.json              {"type":"module"} so Node can import camera-path.js directly
labs/art/out/
  ref_analysis.png  ref_palette.png  ref_analysis.json     measured reference plate / palette / numbers
  storyboard.png  storyboard_preview.png                   six-beat board + timeline (3000×3660)
  camera_path.png                                          top-down + meridional + keyframe table + verdict
  camera_curves.png                                        nine-track QC plate (450 frames)
  hero_blueprint.png                                       16:9 hero composition blueprint (t=4.20)
  title_card_3840x2160.png  title_card_1920x1080.png  title_card_bg_1920x1080.png
  title_layout_spec.png  title_layout.json                 type spec, safe zones, fade curves
  camera_samples.json                                      per-frame camera state + shadow geometry
  sheet_proxy.json                                         art-dept sail proxy (blocking only)
  block/t*.png, block/_panel_*.png                         blocking frames & composed panels
labs/art/tools/
  analyze_reference.py    ref_analysis / palette plates
  blocking_render.py      independent numpy Schwarzschild blocking renderer
  sheet_proxy.py          hero-landmark sail proxy
  storyboard.py           six-beat board
  camera_diagrams.py      camera_path.png + camera_curves.png
  title_card.py           final-frame design comp (composites codex overlays)
  title_layout.py         layout/timing spec plate
  hero_blueprint.py       hero composition blueprint
  solve_aim.mjs           authoring helper: solves aim d/e for target BH screen positions
  dump_camera.mjs         validator + camera_samples.json (31 checks)
  artlib.py               shared Pillow type/plate helpers
```

Reproduce (Python: `C:/Users/王/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe`, Node 24):

```powershell
cd singularity
node labs/art/tools/dump_camera.mjs            # camera validation + camera_samples.json
python labs/art/tools/sheet_proxy.py
python labs/art/tools/blocking_render.py 4.2 labs/art/out/block/t4.20.png 480 270   # (for each panel time)
python labs/art/tools/storyboard.py
python labs/art/tools/analyze_reference.py
python labs/art/tools/camera_diagrams.py
python labs/art/tools/title_card.py
python labs/art/tools/title_layout.py
python labs/art/tools/hero_blueprint.py
```

**Companion docs:** [`BRIEF.md`](../BRIEF.md) · [`labs/art/out/title_layout.json`](../labs/art/out/title_layout.json) · [`labs/art/out/ref_analysis.json`](../labs/art/out/ref_analysis.json) · codex `assets/atlas/atlas_metadata.json` → `titles`.

*— art, THE LAST EQUATION (director / cinematographer / art director)*

---

## 11. Addendum — SPECTACLE EDITION / BLACK-HOLE REWORK (v3)

After v1 shipped, the user asked for a richer, more astonishing picture, then said the
black hole did not read as a black hole and lacked its presence. The art department’s
Round-3 verdict: the first version where the **black hole, not the gold, owns the frame**.
The locked v1 camera path below remains the base; v3 adds these art decisions:

- **Push the hero black hole in.** FOV 50→46° (2.55–6.9 s); measured hero centre
  (0.325 W, 0.492 H), shadow **39.0 %H** (v1: 0.345/0.493, 36.6 %H). Page crop is a
  little tighter; the reference idea (BH left, dense codex right, open starfield
  top-left) is preserved.
- **Redesign the afterimage as an oblique black-sun portrait.** v1’s top-down
  golden-swirl galaxy made the BH a small dark centre. v3 overrides the afterimage
  camera: R 19.2→17.4 rs, az −24→−18.5°, elev 24.5→26.3°, FOV 44.2→43.7°, roll
  2.2→2.8° → shadow **35.4 %H at (0.498, 0.404)**, the disk crosses in front and
  lenses overhead, jets become vertical pillars. The “sun” is now an eclipse.
- **Void first.** Pure-black interior; shadow-interior crush; disk outer radius cut to
  8.4 rs; afterimage disk/vortex/corona/bloom/halation/streak pulled back; dust and
  gold swirl get out of the middle. Measured title band y 0.70–0.755 H at 14.2 s:
  **≈0.05–0.07** (sp7/v2 had 0.237, v1 0.125).
- **Razor edge, not a neon donut.** Photon ring σ 0.048→0.023 with a faint secondary
  ring, thin cold steel-blue rim and gold halo; desaturated blue; short 8-ray spikes
  replace the full-length reticle crosshair; broad sun-rays are heavily reduced at
  hero and in the afterimage.
- **Gravity made visible.** Broken lensed-starlight arcs + tangentially smeared
  twinkling glints + a faint Einstein ring; stronger cold starfield; disk lensing
  arcs; a pale-steel polar jet as cold counterpoint; 2,540 glyph-storm particles on
  coherent Keplerian streams. Art’s rule: cap the storm at ≤5–8 % of pixels, keep the
  left void clean, keep one hot point (the attach / photon ring).
- **Event in three acts.** 11.64–11.9 crisp hot ring + short spikes + shock ring on a
  still-black shadow (measured mean 0.35 → 0.34, no early wash); 11.90→12.02 ramp;
  12.02–12.20 full warm-cream peak (splice 12.1667 hidden); 12.2→12.5 radial after-
  burst and afterimage birth. Whiteout is no longer flat.
- **Restore the rhyme.** A curved, legible Einstein field equation
  “Rμν − ½ R gμν + Λ gμν = 8π G/c⁴ Tμν” sits on a dark clean lane above the title
  (≈60 px cap at 4K), fading in with the title and out before the master fade. It is
  the law that defines the black hole — the title’s other half.
- **Traps honoured.** No rainbow CA, no full-frame lens-flare, no confetti, no
  electric cyan/magenta; title block never crossed; no strobe; final sun centre
  fixed; splice hidden; post-planet/“Stargate” ring stacks removed after the first
  rework preview (beaded-grid lensed arcs were rejected as mechanical).

Art direction and Round-3 measurement notes live in the session record; the
deliverable change log is [SPECTACLE_EDITION.md](SPECTACLE_EDITION.md).
