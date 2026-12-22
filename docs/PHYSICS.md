# PHYSICS & RENDERING NOTES — THE LAST EQUATION

This film is a physically-motivated, art-directed visualization. Everything that looks like gravity is computed from null geodesics of the Schwarzschild exterior; everything that looks like plasma is an art-directed turbulence model, not a GRMHD simulation. This note separates the two honestly and records the numbers.

## 1. Units and spacetime

- Schwarzschild radius `rs = 1`; `G = c = 1`; black-hole mass parameter `M = rs/2 = 0.5`.
- Black hole at the origin; accretion disk in the `y = 0` plane; `+Y` up.
- Photon sphere `r = 1.5`; critical impact parameter `b_c = 3√3/2 = 2.598076211`.
- Camera orbits at `r ≈ 5.8–16.4 rs` in the plunge. The v1 art path uses `25–28.4 rs` for the afterimage; the Spectacle Edition overrides that take to a closer `17.4–19.2 rs` black-sun portrait (see §9.4). It never enters the horizon.
- Disk inner edge `r_in = 3.0 rs` (the Schwarzschild ISCO); outer visible disk `r_out = 13.2 rs`.

### Null geodesics

A photon in the Schwarzschild exterior can be integrated in a pseudo-Cartesian form that reproduces the exact Schwarzschild orbit equation `d²u/dφ² + u = 3M u²` (`u = 1/r`):

```
x'' = −1.5 · h² · x / r⁵ ,     h = |x × v|  (conserved)
```

The conserved angular momentum squared `h²` is computed once from the camera position and initial ray direction and held fixed. The step is RK4. In `src/shaders/scene.frag`:

```
dt = clamp(0.055·(r − 0.52), 0.022, 0.47)
if r < 3.5           dt *= 0.86
if |y| < 0.6 & r<20  dt = min(dt, 0.22)
MAX_STEPS = 240; horizon capture r < 1.005; escape r > 42 moving outward
```

Crossings of the `y = 0` plane are found by sign change + linear interpolation, then handed to the disk, vortex, and photon-ring code. The formula membrane is *not* composited in screen space: it is a world-space heightfield `z = H(x,y,t)` intersected along the same bent geodesic (sign test + 6 bisections), so lensing and occultation are consistent with the fire and shadow.

### Validation (companion lab, same equation)

`labs/lensing/` contains the independent validation suite used to sign off the lensing model. Highlights from `labs/lensing/out/validation-report.json` and `labs/lensing/REPORT.md`:

| Check | Result |
|---|---|
| Recovered critical impact parameter `b_c` at camera radii 10–16 rs | `2.598075` vs analytic `2.598076` (relative error −3.8×10⁻⁷) |
| Distant observer (`r = 4000 rs`) | `2.598400` (+0.0125%) |
| Photon sphere 1-orbit drift at `r = 1.5` | `1.5×10⁻¹²`; 1.49 captured / 1.51 escaped |
| Deflection: b=2.7 / 3 / 6 / 50 | 2.9235 / 1.7204 / 0.4527 / 0.04123 rad |
| Einstein-ring angle at D=15 / 13.2 rs | 24.44° / 26.36° (plus inner relativistic rings 10.22° / 11.62°) |
| Adaptive RK4 vs fine reference | max |Δα| 4.2×10⁻⁶ rad; shadow edge shift 0.000 px @720p |
| Finite-camera shadow formula | `h0_c = b_c / √(1 + b_c²/r³)`; hero r=15.4 → shadow Ø 38.8 %H at FOV 50° |

The final scene shader adapts the same geodetic equation and disk/atmosphere code; the camera, disk and sheet integration were re-tuned inside the final renderer. The v1 art-camera shadow at the hero frame was 36.6 %H at `(0.345, 0.493)`; the Spectacle Edition pushes the hero FOV in 50→46°, giving **39.0 %H at `(0.325, 0.492)`** (measured from the current camera in §9.4), and the afterimage shadow **35.4 %H at `(0.498, 0.404)`** at 14.2 s.

## 2. Accretion disk

An optically-thin emissive plane at `y = 0`, sampled at each photon-plane crossing so the far side is lensed into arcs above/below the shadow, with higher-order images crossing again.

- **Kinematics:** Keplerian angular velocity `Ω(r) = √(0.5/r³)`; the visual advection multiplier is 6, and a log-spiral phase `spiral·log(r)` winds the turbulence. The orbital speed used for Doppler transfer is `β = √(0.5/r)/√(1−1/r)`, capped at 0.90 (≈0.5 c at the ISCO).
- **Turbulence:** sheared polar coordinates `u = 12.6·ln r`, `v = Ω·t·6/2π + spiral·ln r/2π`; periodic azimuthal `fbmC` fields at 6/10/14/21/28/42 cells, domain-warped to flame tongues; ridged thin filaments, smoke body, advected hot spots, dark lanes. This is **art-directed procedural turbulence**, not MHD.
- **Relativistic transfer:** Doppler factor `δ = 1/[γ(1−β·n_obs)]`; gravitational factor `√(1−1/r)/√(1−1/r_cam)`; combined `g = δ·grav` (`doppler = 1`). Observed temperature `T_obs = T_em · g^1.25` (with hot-strand/flare boosts); emissivity scales with `g^2.9 + 0.085`; colour comes from an art-directed blackbody-like heat ramp (deep ember → amber → gold → white-hot → blue-white). Approaching inner limb runs white-blue; receding side is ember-orange.
- **Radiative transfer:** front-to-back accumulation `col += trans·radiance`, `trans *= 1−alpha` at every crossing; `alpha` reaches 0.975. Lensed inner edge produces the crisp golden rim inside the shadow; the analytic photon ring adds the thin bright contour.
- **Atmosphere:** volumetric corona sampled at each geodesic midpoint (2-octave shear noise; Gaussian vertical profile with scale height `H = 0.14 + 0.05r`), scaled by `uCoronaGain = 0.35`. It is accumulated separately and **discarded for captured rays**, so the shadow interior remains black; it is also removed for pixels fully covered by the codex.

### Photon ring

Two contributions:

1. **Lensed disk images** — geodesic integration naturally wraps the inner disk into thin arcs around the shadow (front/back and higher-order images).
2. **Analytic ring** — at the end of the geodesic, a thin Gaussian in impact parameter `b = |x×v|` centred on `b_c = 2.598`, `σ = 0.048`, plus a warm halo (`σ = 0.175`), colour `(1.0, 0.68, 0.34)`; attenuated by `trans` so the codex can occlude it. This is an art-directed accent that guarantees a continuous clean ring at all camera distances. The exact finite-camera critical curve is slightly smaller than `b_c`; at the closest camera (r≈5.8) the accent reads as a halo just outside the numerically captured shadow, which is intentional.

## 3. The formula codex (spacetime membrane)

The codex is a single-sided heightfield `z = H(x,y,t)` in world space:

```
z = 0.30x + 0.19y − 0.80
  + 0.64 sin(0.38x + 0.17y − 0.20t) + 0.27 sin(0.77y − 0.30x + 0.14t)
  + 0.16 sin(1.45x + 0.85y + 0.30t) · smoothstep(0,6,x)
  + 1.55 smoothstep(5,10.5,y) · (0.62 + 0.38 sin(0.30x + 0.25t + 1))
  + 0.55 smoothstep(8,16,x) · (0.6 + 0.4 sin(0.5y − 0.2t))
  − 2.25 exp(−|(x,y)−(1.35,0.40)|²/12) · (0.85 + 0.15 sin(1.2r − 0.8t))
  + 0.30 sin(3φ − 0.85 ln r + 0.35t) · smoothstep(10,2,r)
  + uCollapse · 0.65 sin(2.1φ − 1.2 ln r + 0.8t) · exp(−0.14r)
```

with `φ = atan2(y−0.5, x−1.2)`. The domain boundary `xmin(y)` sweeps up-right from `0.92` at disk height to `10.7` near the top, leaving the top-left sky open; below the disk it recedes right so the fire and lower-left starfield remain clear. A ragged, noise-eroded boundary and holes (growing with `uCollapse`) let the vellum tear as the hole's grip tightens.

- **Mapping:** world `(x,y)` → 8192² atlas at `1.22` zoom (≈ 78 manuscript rows across the page, approaching the reference's density), `u = (x+2.6)/22` etc. mapped around centre; rows scroll toward the hole by a flow that accelerates near the inner edge and with `uCollapse`; two low-amplitude UV ripples make the vellum breathe. U is sampled with repeat so the tileable atlas can wrap off-screen.
- **Intersection:** sign test along the bent geodesic on `z − H(x,y,t)`, 6 bisection iterations, mask, then shading. Rays hit at most a few times; transmittance is tracked.
- **Occlusion policy:** the codex is the nearest "solid" on the right. To keep it crisp gold-on-black, disk emission and corona accumulated *in front* of a fully covered page pixel are removed after integration (`cover = smoothstep(0.02,0.50,sheetHit)`), rather than added on top. Rays still pass through ragged holes, and the sky remains behind.
- **Lighting:** warm key from the inner disk with `1/(4+r²)` falloff, cool directional key from upper-left, moving cool sweep across the rows, Fresnel cyan rim on upward-facing folds, warm boundary lip, gold emissive ink, specular glints on the ridges, soft `textureLod` glow. Base vellum is near-black; the page catches light mostly through ink and rim.
- **Atlas:** see below. The fine channel is 64 rows / 124 px pitch; hero equations are 8 large plates. `docs/atlas_combined_preview.jpg` shows the combined sheet.

## 4. Equatorial law vortex

At each disk-plane crossing (after the disk), a 3-arm log-spiral ribbon is added for `r ∈ [6.5,15.2]`:

```
s = φ + 2.2 ln(r/6.5) + 0.085t
a = s mod (2π/3) − π/3 ;  half-width w_ang = 2.15/r + 0.055
u = 0.115t + 0.42k + 0.52·φ/2π·3 + 2.05 ln(r/6.5) + 0.22·a/w
v = 0.02 + 0.31(0.5+0.5a/w) + 0.33·mod(k,3)
```

Gold ink, torn with two-octave noise, fades in during DESCENT/COLLAPSE and takes over in the afterimage. It is a ghost of the codex's last pages orbiting the black sun; its dotted arcs are individual glyph rows at 4K. This is a purely artistic device.

## 5. Starfield and deep sky

A lensed procedural sky (`skyColor(normalize(v))` after escape):

- 4 cube-face star layers at scales 5.2 / 11.5 / 27 / 56, sparse densities (.13/.17/.085/.030), heavy-tailed brightness, blackbody-ish tint, PSF with sub-pixel core and subtle diffraction spikes only for the brightest stars; ~150–250 visible points in a hero frame.
- An indigo/teal galactic band with fBm clouds and dust lanes, normal `(0.16, −0.94, −0.26)`, plus faint large-scale haze.
- No stock sky. Stars are sampled in the *escaped* direction, so the black hole lenses the field into arcs and an Einstein ring.

## 6. Post-processing

- **8 samples / frame** at 4K: Halton sub-pixel jitter + temporal offsets across `0.58/30 s` shutter (motion blur) accumulated additively in RGBA16F (`uWeight = 1/8`). Temporal sampling never crosses the splice at 12.1667 s.
- **Bloom:** exposure-aware 13-tap bright downsample (threshold 0.82, soft knee 0.55) → 6-level mip chain (`1/2 … 1/64`).
- **Anamorphic streak:** 29-tap horizontal Gaussian at quarter and eighth resolution, two scales; warm tint; weighted low. Deliberately restrained (0.03) so the codex stays crisp; it reads on the hottest inner arcs and highlights.
- **Composite:** barrel distortion (0.016), radial chromatic aberration (0.0022), six bloom taps, warm halation (0.015), streak, sparse procedural foreground embers, exposure from the timeline, cool-saturation lift, ACES, gamma, split-tone grade (cool velvet shadows / warm highlights), vignette, protected lower third for the lockup (`finalDark`), whiteout flash, typography, highlight rolloff, animated 4K grain + dither, master fade. Out-of-barrel pixels receive zero scene/bloom but still get the whiteout veil, so the 12.0–12.2 s flash fills the entire frame edge to edge with no rounded dark border.
- **Whiteout / splice:** cubic warm flash peaks to a 95.5 % cream veil at whiteout=1; frame 365 at 12.1667 s is fully white while the camera switches to the afterimage take. The veil clears quickly by ≈12.45 s. No hard cut is ever visible.
- **Typography:** codex's gold endcard (stacked THE LAST / EQUATION + hairline + tagline) and warm ivory prologue, composited at 1:1 on the 3840×2160 frame with full-frame glow plates. Timings: prologue 0.85→1.25→2.05→2.45 s; title 13.14→13.68→14.68→14.96 s; tagline included in endcard; master fade 14.70→15.00 s.

## 7. What is physically computed vs. art-directed

| Physically computed | Art-directed / approximate |
|---|---|
| Null geodesic paths, shadow, Einstein ring, multiple disk images, lensing of sky and codex | Disk turbulence & hotspots (sheared fBm, no MHD) |
| Doppler beaming + gravitational redshift direction & strength | Art-directed heat ramp / colour; exponents tuned for dynamic range |
| Keplerian shear & orbital frequency | Visual orbit multiplier 6; slightly exaggerated flow speed |
| Photon sphere, critical impact parameter, capture/escape | Analytic thin photon-ring accent around b_c; finite-camera correction omitted |
| World-space lensed formula sheet & vortex (same geodesic path) | Sheet heightfield, tears, flow, lighting (not a physical membrane); occasional foreground haze intentionally removed over page |
| Lens-shaped sky (stars lensed by geodesics) | Procedural starfield / galactic band (not a real catalogue) |
| 16:9 camera orbit & two-take splice | Storyboard/timing, title lockup, sound score |
| Metric / lensing validation (companion lab) | Kerr spin / frame dragging **not** simulated — this is a Schwarzschild black hole |

No claim is made that the picture is a GR ray-tracing simulation (no GRMHD, no radiative transfer solver, no polarization, no Kerr spin). It is a real-time-capable, code-native cinematic visualization built on Schwarzschild null geodesics and a strong art direction.

## 8. Reproducibility

- `src/shaders/scene.frag` is the complete scene integrator; `src/shaders/composite.frag` is the final look.
- `src/camera.js` = `labs/art/camera-path.js` (final art camera, 31/31 checks).
- `src/timeline.js` holds beat envelopes and exposure curve.
- Atlas sources and the MathJax asset list live in `tools/atlas-sources.mjs`; `tools/combine_atlas.py` builds the combined fine+hero atlas (local stroke gutters). Title assets are generated by `tools/make_titles.py` (lead's original lockup) and `tools/prep_titles.py` (codex's approved endcard + prologue).
- Audio: `tools/make_audio.py` + `tools/audio_dsp.py`; analysis/figures in `labs/sound/`.
- Capture & encode: `tools/capture.mjs`; benchmark in `labs/pipeline/`.

Validation artifacts: `labs/lensing/out/validation-report.json` (+ overlay/chart), `labs/art/out/camera_metrics.txt` (+ 31-check log), `labs/pipeline/bench/*`, `labs/sound/analysis.json`, and root `out/capture-report.json`.

## 9. Spectacle Edition (v3) addendum

The base notes above describe the v1 pipeline; the numbers below are what the current
master actually runs. The change log and measured exposure are in
[SPECTACLE_EDITION.md](SPECTACLE_EDITION.md).

### 9.1 Additional volumetric fields (scene)

- **Jets** — `jetAt(m, vm, rCam)` in `scene.frag`: axis ±Y, `ay = |m.y|` from 1.30 rs,
  radius `Rj = 0.30 + 0.05 ay + 0.62 smoothstep(5,16,ay)` (fluted by ±16 %), white-hot
  spine `exp(-(rho/(0.12+0.022 ay))²)`, two-strand helical sheath, moving knots,
  soft halo, `launch` weight near the base, `pillar` falloff `0.20+0.80 e^{-0.115 ay}`,
  length mask from `uJetUpperLen` / `uJetLowerLen`, and beaming
  `δ = 1/(1.197(1−0.58 cosT))`, `beam = δ^1.9` along the beam direction. Pale steel
  ramp `(0.26,0.42,0.74) → (0.58,0.74,0.96) → white`; warm-white only at the launch.
  Gain: 0 at hero, builds from 6.2 s; event multiplier 1.36; afterimage ×2.2–2.9, with
  the lower beam truncated at 4.6 rs and the upper at 6.2 rs.
- **Flare knots / inner rim** in `addDisk`: three azimuthal Gaussian knots
  (r ≈ 3.45/5.10/7.60 rs, drifting at 0.38 rad/s), with a blue-white inner rim boost.
- **Prominence loops** — three elliptical plasma arches (r 3.9–5.9 rs, heights
  2.0–3.1 rs), temperature ramp ember→steel-blue→warm white at the apex.
- **Blue inner torus** in `coronaAt`: r ≈ 3.05 rs, |y| scale 0.62 rs, 3-fold azimuthal
  modulation.
- **Lensed shock shell** — `shockAt`: noisy shell `exp(-((r−uShockR)/0.40)²)` at
  2.25→7.45 rs during 11.46–12.0 s, blue→warm white.
- All are accumulated in `volAccum` (weight ×dt) and removed for captured rays and for
  codex-covered pixels, like the v1 corona. Nothing new can fill the shadow.

### 9.2 Glyph storm

- `src/particles.js` builds **2,540** sprites, 64 bytes (16 floats) each:
  `aPos0(3), aCohort, aGlyph, aSize, aBirth, aLife, aColor(3), aSeed, aSpin, aLane,
  aLift, aBright`; cohorts PEEL 500 / INFALL 880 / HALO 300 / SPARK 660 / RIM 200.
  Orbits and sheet-edge peel ports are analytic in `uTime`; no simulation state.
- `glyphstorm.vert` projects world-space positions through the same camera basis as the
  scene; a 4-tap tangential speed smear; screen-space angular shadow penumbra
  (`uShadowAlpha`) fades sprites inside the apparent shadow; a title guard fades lower
  halo sprites for t > splice. `glyphstorm.frag` samples the 8×8, 2048² glyph atlas at
  an explicit mip (`textureLod`) with 4-tap smear and additive output ×`uWeight`.
- Rendered inside the sample loop after the scene triangle, additive (`ONE, ONE`) into
  the RGBA16F accumulation; weight `1/N`, so it inherits temporal AA / motion blur and
  feeds bloom/streak. Shadow-safe by construction: the shadow shadow is drawn black in
  the scene and sprites fade by shadow angle.
- **Sample-state rule:** after the sprite pass, the next sample must restore
  `scenePass` program + `emptyVAO` + `atlasTex` on unit 0. This is now done at the top
  of the sample loop; missing it caused a 2–4× dark 8-sample render (see
  SPECTACLE_EDITION §6).

### 9.3 New post constants / envelopes

| Element | Value / formula |
|---|---|
| Photon-ring accent | `ring = exp(-((b−b_c)/0.023)²)`, `ring2 = exp(-((b−b_c−0.024)/0.016)²)`, `halo = exp(-((b−b_c)/0.090)²)`; gains `4.6·ring·(0.72+0.28 cos(...))`, `0.9·ring2`, `0.22·halo`, ×`uRingGain` |
| Void crush (composite) | `col *= mix(0.42, 1.0, smoothstep(0.52, 1.0, rd/uBHR))` inside the shadow before the whiteout |
| Radial warp | 5 taps at 0, 1/4, 1/2, 3/4, 1 × `uWarp` × 0.088 of the radial vector from `uBHC`; weight 0.34/0.24/0.18/0.14/0.10; envelope peaks 0.30 (pre-event) + 0.16·evLate |
| Event ramp `evLate` | `smoothstep(11.58,11.95,t)·(1−smoothstep(12.05,12.35,t))`; bloom ×(1+1.35 evLate), halation ×(1+1.25 evLate), streak ×(1+2.1 evLate), ray flare +0.62 evLate |
| Whiteout | camera onset 11.90, peak **12.02–12.20**, clear 12.62; composite cubic flash + radial core + rays; 95.5 % cream veil at peak; splice 12.1667 fully covered |
| Short spikes | 8 angles `0.30 + i·π/4 + 0.10 sin(...)`, length `0.085+0.055·uBHR`, radial Gaussian `exp(-(v/(0.0024+0.0032 uBHR))²)`; no cardinal full-length crosshair |
| Lensed arcs | 3 radial bands at 1.14/1.245/1.35·`uBHR` (±0.014 breathing), `aw 0.0060–0.0112`, long sin segments + 4 tangentially smeared gaussian glints per band; broken, twinkling |
| Cold rim / secondary ring | thin gaussians at 1.015 and 1.075·`uBHR`; reduced in hero, raised in afterimage |
| Afterimage optics | disk outer 8.4 rs; disk bright ×0.78; vortex gain ×0.55 and alpha ×0.72; corona ×0.55; bloom ×(1+0.30 after), halation ×(1+0.55 after), streak ×(1+0.80 after); flare 0.20; jet ×2.9 (gain 0.78–0.88) |
| Title guard / band | `guard = 1 − uFinalDark·smoothstep(0.52,0.30,vUv.y)`; extra `× (1−0.28·tz)` in the lower band; finalDark grade 0.68 + tz darkening; title-glow 0.55; sweepGain 1.1× |
| Last-equation arc | 632 px wide curved text from atlas `efe_expanded` at R=648 px around (0.500, 0.400 H), lifted 0.008 H; alpha 13.24→13.52→14.55→14.86 s; dark lane `1−0.78·under` + `1−0.30·lane`, glow 0.78, sweep |

### 9.4 Camera additions

- Afterimage override in `spectacleCamera()`: `R=19.2−1.8u`, `az=(−24+5.5u)°`,
  `el=(24.5+1.8u)°`, `fov=44.2−0.5u°`, `roll=2.2+0.6u°` (+ slow breathing), target
  below BH so the centre lands at (0.50, 0.40 H top-down): measured (0.498, 0.404),
  shadow 35.4 %H at 14.2 s, 34.4 %H at 13.5 s. The art-path afterimage keys in
  `camera.js` remain intact for reference; the override lives in `src/main.js`.
- Hero push-in: FOV 50→46° over 2.55–3.9 s, restoring by 5.5–6.9 s; measured hero
  (0.325, 0.492), shadow 39.0 %H. Closest-approach shadow 84 %H at 11.64 s.
- Existing shake/roll/FOV kicks get an extra event component (evLate-gated) and a roll
  kick up to 3° through collapse. Timings of the splice and audio cues are unchanged.

### 9.5 Sound v3

`tools/make_audio_spectacle.py` builds on the v1 generator: extra glass twinkles and
shimmer in INK; offbeat war-drum toms + D1 throb + tremolo strings + brass pulses in
DESCENT; a jet inhale/ignition (9.18–10.0 s) and turbulent jet bed with second-stage
sweep; bigger collapse; heavier 11.64 impact with shock rumble, ring bells and an
extra taiko/kick; lusher whiteout; same hush; higher choir/strings/horns + celesta
glints + longer tail at the title. Measured: −1.20 dBFS peak, −13.99 LUFS, LRA 6.6,
0 clipped samples, 15.000 s / 720,000 samples, 48 kHz stereo 24-bit; AAC 320 kbps.
Source audio SHA-256 `8023a520aa8432d657eda86fbb404cb153c1ba07ba8b842ee651b925f01201d9`.

### 9.6 New validation gates

- 8-sample 1280 means after the GL fix: 4.2 = 0.085, 8.0 = 0.139, 11.64 = 0.357,
  14.2 = 0.112; 4K master hero (frame 126) measured **0.079** — matches the 1-sample
  sheet within 5 %, ruling out sample-count darkening.
- 1-sample luminance curve (post-fix): 11.64 = 0.348, 11.80 = 0.337, 11.95 = 0.445,
  12.10 = 0.992; title band 0.70–0.755 H at 14.2 = 0.054; hero 0.083; final 0.113.
- 15 s 960×540 / 1-sample motion preview: 450 frames, 30 fps, clean splice; frame
  means 11.64 .333 → 11.95 .285 → 12.05 .980 → 12.17 .975 → 12.30 .798 → 12.40 .464
  → 12.50 .106. No temporal spikes outside the designed event.
- The final 4K audit numbers are in `out/qa-report.json` / `docs/QA.md`; the v1
  measurements remain preserved under `out/archive_v1/`.
