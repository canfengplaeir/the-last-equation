# SPECTACLE EDITION — v1 → v3 change log & design notes

> **Why this edition exists.** After v1 (“THE LAST EQUATION”) was delivered, the user
> said it was not spectacular enough and asked for a richer, more astonishing image.
> While the Spectacle pass was in review the user added a sharper note: the black hole
> still did not read as a black hole and lacked its presence. This edition answers both
> notes together: **more light, more motion and more scale — organised around a much
> larger, deeper, more convincing black hole.** v1 remains untouched in
> [`out/archive_v1/`](../out/archive_v1/).

## 1. What the user saw in v1

v1 was deliberately restrained: a tasteful gilded manuscript, clean reference-like hero
frame, thin gold ring, golden vortex afterimage. The critique was fair:

- the hero was quiet and almost all warm gold; the black hole was a black disc inside a
  glowing donut — it did not feel like the dominant object;
- collapse → whiteout was the only large visual event; the whiteout was a flat cream
  card and the afterimage was a top-down golden swirl with a small black centre;
- no cold counterpoint, no visible warped starlight / Einstein ring, no particles,
  no volumetric energy, no sense of engulfing scale;
- in the final, the golden swirl competed with the title and the readable last
  equation was lost.

## 2. The three-pass answer

| Pass | Focus | Result |
|---|---|---|
| **Spectacle pass** | More “more”: light show, jets, glyph storm, codex energy, dynamic post | A 20-frame contact sheet with shock rings, volumetric blue-white jets, hundreds of glowing glyphs, living codex veins, camera speed/roll/FOV kicks, and an afterimage that reads as an icon |
| **Black-hole pass** | More “black hole”: shadow dominance, gravity, scale, cold counterpoint | Hero shadow 36.6 → **39.0 %H**, afterimage shadow 25.6 → **35.4 %H**; closer/lower/more oblique afterimage camera; pure-black void crush; razor photon ring (σ 0.023); cold blue rim; broken lensed-starlight arcs & glints; sun-like rays tamed; dark empty space reasserted around the black sun |
| **Legibility & exposure pass** | Art/critic gates & real 8-sample brightness | Retuned 11.64–11.95 ramp (means 0.35 → 0.34 → 0.45 → 0.99), removed the HUD crosshair, protected the title zone (band mean ≈0.05–0.07), enlarged/cleaned the curved Einstein equation, verified 8-sample brightness after a GL-state bug fix (see §6) |

## 3. Spectacle layer (v2, kept — with v3 balance)

### 3.1 Light & lens (composite, screen-space)

- **Dynamic optics**: bloom / halation / anamorphic streak are now envelopes, not
  constants — calm at hero, swelled through collapse/impact, softened again for the
  afterimage. A radial 5-tap **warp rush** pulls the scene toward the black sun during
  8.6–11.95 s.
- **Event light show**: a razor hot ring, 8 short rotated diffraction spikes (replacing
  the early full-length HUD crosshair), a soft wide anamorphic flare, an expanding
  **shock ring**, and a delayed cubic whiteout (peak **12.02–12.20 s** so frame 365 at
  12.1667 s stays hidden). The whiteout is no longer flat: radial hot core, rays, and
  a pale warm gradient give it structure.
- **Afterimage halo**: a small secondary gold ring, a cold steel-blue inner rim, and a
  thin **title-bloom shock halo**. Broad ray gain is kept low so the black sun, not a
  sunburst, owns the frame.
- **Lensed starlight**: sparse broken arcs with a few tangentially smeared, twinkling
  glints wrap 1.14–1.35× the shadow radius, suggesting an Einstein ring without
  becoming a mechanical chain.
- **Title light sweep**: a narrow warm band crosses the endcard and the curved
  equation once (13.36–14.64 s) — a single quiet glint, no strobe.

### 3.2 Volumetric energy (scene, along the geodesic)

- **Bipolar relativistic jets** (`jetAt`): axis ±Y, thin white-hot spine, two helical
  strands on a fluted corkscrewing steel-blue sheath, moving shock knots, soft halo,
  relativistic beaming (β = 0.58, δ^1.9). Off at hero, ignites 6.2→11.64 s, blazes at
  the event, then returns as a pale-steel pillar in the afterimage. The lower beam is
  truncated at 4.6 rs so it never enters the title.
- **Accretion flares** (`addDisk`): three azimuthal hot knots + blue-white inner rim.
- **Prominence loops** (`prominenceAt`): three magnetic arches above the inner disk.
- **Blue inner torus** (corona).
- **Lensed shock shell** (`shockAt`): an expanding, noisy light shell around the
  event, visible before the whiteout.
- All of it is accumulated into `volAccum` and removed for captured rays and covered
  codex pixels, so the shadow stays black and the page stays crisp.

### 3.3 The glyph storm (point sprites)

- **2,540 deterministic world-space sprites** (`src/particles.js`,
  `src/shaders/glyphstorm.vert/.frag`), sampled from the 8×8 glyph atlas, rendered
  additively into the same HDR accumulation **per temporal sample**, so they inherit
  temporal AA / motion blur and feed bloom.
- Cohorts: **PEEL** (500 glyphs lift off the torn codex edge and wind in), **INFALL**
  (880 along six Keplerian strands on the three law-vortex arms), **HALO** (300 slow
  ghost-orbit glyphs after the cut), **SPARK** (660 fine dust sparks), **RIM** (200
  embers at the photon ring).
- Size mix at 4K: ~62 % dust (2–8 px), ~29 % glyph tiles (12–36 px), ~9 % hero
  symbols (40–80 px). Additive glow, gold/ivory with pale steel accents.
- Shadow is protected by an angular penumbra fade; a screen-space title guard fades
  the bottom arc before the title zone.

### 3.4 The living codex

- Ink now carries travelling **pulse waves** and a breathing radial ripple.
- FBM-ridge **gold veins** and blue-white **collapse fissures** glow through the page;
  a boundary fringe flares as the sheet tears; `uCollapse` (0.42 in the afterimage)
  keeps the remaining page warm and alive without drowning the rows.
- The vortex arms were widened (2.7/r + 0.06), brightened, and their outer radius is
  now tied to the afterimage disk (`uDiskOuter + 1.8 rs`, so ≈10.2 rs after the cut).

## 4. Black-hole rework (v3 — the user’s second note)

### 4.1 Presence & scale

| | v1 | v3 |
|---|---|---|
| Hero 4.20 s shadow | 36.6 %H | **39.0 %H** |
| Hero centre (x, y top-down) | (0.345, 0.493) | **(0.325, 0.492)** |
| Afterimage shadow | 25.6 %H | **35.4 %H** (14.2 s) |
| Afterimage centre | (0.500, 0.400) | **(0.498, 0.404)** |
| Afterimage camera | R 28.4→25.2, elev 38.4→39.8°, FOV 42° | **R 19.2→17.4, elev 24.5→26.3°, FOV 44.2°**, roll 2.2→2.8° |
| 11.64 s shadow | 86.6 %H | **84 %H** (analytic shadow; fills frame in scene) |

The hero FOV is pushed in ~4° (50→46°) around 2.55–6.9 s, so the black hole grows
~9 % while the page stays on the right (it is cropped slightly more tightly — a deliberate
scale trade). The afterimage camera was rebuilt as a closer, lower, more oblique
**black-sun portrait**: the shadow dominates, the disk crosses the front and lenses
over the top, the jets read as vertical pillars, and the horizon line is calmer.

### 4.2 Reading like a black hole

- **Pure black void**: captured rays stay black; a new shadow-interior crush
  (`col *= mix(0.42, 1.0, smoothstep(0.52, 1.0, nr))`) keeps bloom, the foreground
  disk band and stray light from turning the centre into a glowing iris.
- **Razor photon ring**: analytic ring σ reduced 0.048 → **0.023** (≈3–4 px at 4K),
  with a faint secondary ring, lower halo, and angular asymmetry
  (`0.72 + 0.28 cos(...)`): a hot thin edge, not a thick golden donut.
- **Cold steel-blue rim** (thin) and **secondary gold halo** (very thin) around the
  shadow; desaturated pale steel replaces periwinkle.
- **Lensed starlight**: broken star arcs + tangential glints + a faint Einstein ring
  around the shadow; background star density raised (`stars 0.20 → 0.28`, band 1.15).
- **Sun-rays tamed**: radial ray gain cut heavily at hero/collapse/afterimage. Event
  (11.64) keeps a strong starburst, but hero/final now have only short spikes + soft
  anamorphic band + lensed arcs.
- **Foreground haze cut**: disk smoke emission/alpha reduced, corona halved in the
  afterimage, disk outer radius cut to **8.4 rs**, disk brightness ×0.78, vortex gain
  ×0.55 and alpha ×0.72 in the afterimage; bloom/halation/streak afterimage multipliers
  reduced to 0.30 / 0.55 / 0.80. The space around the black sun is dark again.
- **Cold counterpoint**: pale-steel upper jet strengthened (afterimage ×2.9), truncated
  lower beam (4.6 rs) so it stops above the title; white-blue core to steel halo.
- **Title & equation**: the lower-third guard now fades from top-down 0.48 to 0.70 H;
  a soft dark band protects the lockup. A curved **Einstein field equation**
  “Rμν − ½ R gμν + Λ gμν = 8π G/c⁴ Tμν” was re-rendered from the atlas
  (`tools/make_arc.py`) at 632 px width (~60 px cap at 4K), lifted 0.008 H, in
  #fff3d6 on a 0.78 dark clean-lane underlay, fading in 13.24→13.52 s and out by 14.86 s.

### 4.3 Rebalanced exposure (all measured after the sample-count fix)

| t | 1-sample preview (sp11) | 8-sample 1280 | 4K master (8 samples) |
|---|---|---|---|
| 4.20 hero | 0.083 | 0.085 | **0.073–0.081** (frame timeline 0.073; 4K still 0.081) |
| 8.00 descent | 0.138 | 0.139 | **0.126–0.135** (frame timeline 0.126; 4K still ≈0.135) |
| 11.64 impact | 0.348 | 0.357 | **0.373** |
| 11.80 event | 0.337 | — | **0.333** |
| 11.95 | 0.445 | — | **0.687** |
| 12.10 whiteout | 0.992 | — | **0.971** |
| 14.20 afterimage | 0.113 | 0.112 | **0.100–0.111** (frame timeline 0.100; 4K still 0.111) |
| title band 0.70–0.755 H @ 14.2 | 0.054–0.069 | — | **0.048** (4K still; 13.55 = 0.045) |

The 8-sample preview numbers (0.085 / 0.139 / 0.357 / 0.112) match the 1-sample
numbers after the GL fix in §6; the final 4K master agrees within measurement noise
(0.073–0.081 hero, 0.126–0.135 descent, 0.373 / 0.333 / 0.687 / 0.971 event ramp,
0.100–0.111 afterimage). Whiteout ramp on the master: 11.80 = 0.333, 11.95 = 0.687,
12.10 = 0.971, 12.30 = 0.789, 12.35 = 0.549, 12.50 = 0.097.

## 5. New & changed assets

- `src/shaders/glyphstorm.vert`, `src/shaders/glyphstorm.frag`, `src/particles.js` —
  glyph storm drop-in (from the membrane spectacle lab, integrated by lead).
- `assets/title/last_equation_arc.png`, `last_equation_arc_glow.png` —
  generated by `tools/make_arc.py` (curved Einstein equation + glow).
- `audio/soundtrack_spectacle.wav` + `_320.m4a` — v3 score; `tools/make_audio_spectacle.py`;
  docs in `labs/sound/spectacle/` (v1 score untouched).
- `src/shaders/scene.frag` — jets / prominence / shock / flare / torus, living codex,
  thin photon ring, vortex re-tuning.
- `src/shaders/composite.frag` — dynamic optics, warp, shock rings, short spikes,
  lensed arcs, void crush, title guard, last-equation arc, title sweep.
- `src/timeline.js` — `spectacle(t)` + `spectacleAt(t)` envelopes (event ramp, arcs,
  title arc, sweep, jets, glyphs; exposure A boost cut 0.20→0.11).
- `src/camera.js` — whiteout onset 11.90, peak 12.02–12.20; afterimage camera override
  in `spectacleCamera()` in `src/main.js`.
- `labs/lensing/spectacle/` — `JETS.md`, sandbox shader, previews, timings.
- `labs/membrane/spectacle/` — glyph-storm drop-in, previews, README.
- `labs/sound/spectacle/` — CUE_SHEET, report, analysis, waveform/spectrogram.
- `out/archive_v1/` — v1 master, 1080p review, poster, contact sheet, QA, capture
  report, `src_v1` snapshot.

## 6. The GL-state bug the independent critic caught

The glyph pass was originally added *inside* the temporal sample loop without restoring
the scene program/VAO/sampler for the next sample. Sample `k=0` rendered correctly,
then the glyph pass left its program, its VAO and its glyph atlas on texture unit 0.
Samples `k≥1` therefore had their scene uniforms rejected (`GL_INVALID_OPERATION`) and
sampled the wrong atlas; accumulation was effectively `1/N` scene + N× glyphs. That made
8-sample previews 2–4× darker than 1-sample previews (hero mean 0.083 → 0.021), and the
first capture failed at frame 0 on a sticky `GL_INVALID_OPERATION` from `readPixels`.

**Fix** (in `src/main.js`, top of the sample loop):

```js
setCommon(scenePass);
bindTex(0, atlasTex);
gl.uniform1i(L.uAtlas, 0);
```

After the fix: 4K dry-run readback PASS (2.75 fps at the opening; final capture
1.53 fps over the whole film), no warnings; 8-sample 1280 means
4.2 = **0.085**, 8.0 = **0.139**, 11.64 = **0.357**, 14.2 = **0.112** — matching the
1-sample sheet. The first post-fix master (SHA-256 `061416d8…63cd10`) was
independently verified **PASS** by the critic; 4K frames extracted from it measured
hero mean **0.079**, 8.0 s **0.133**. A final edge-fix re-render (§6b) produced the
delivered master (`88ab1f2e…424447`); its 4K timeline measures hero 0.073, 8.0 s 0.126,
and QA measures luminance from this encoded master.

## 6b. Bright-frame matte rim — fixed in the delivered re-render

On the first post-fix master the critic found a **non-blocking** residue of the old
whiteout-border issue: the barrel mask still zeroed scene/bloom outside the barrel, so
on the now-brighter frames a rounded black rim was visible (11.64 s: top rows 0–3
luma .118 vs .51 at 12 px; left cols 0–23 .018 vs .42 at 32 px; 8.0 s .004 at edges;
11.95 s a grey edge band). That mask existed in v1 too, where the edges were dark.

**Fix** (`composite.frag`): out-of-barrel samples are now clamped and given only a
soft optical edge falloff instead of a hard black mask:

```glsl
float edgeD=min(min(vUv.x,1.0-vUv.x),min(vUv.y,1.0-vUv.y));
float inb=0.68+0.32*smoothstep(0.0,0.030,edgeD);
```

and the radial-warp taps no longer apply a hard per-tap mask. The whiteout veil path
is unchanged. Re-rendered master (SHA-256
`88ab1f2e33a22ead41e9fbcd07a23070932337dc84f860a1f49c2dbc28424447`, 241,984,228 B);
edge audit from the 4K master (quarter-res decode, after fix): 11.64 s top rows0–1
**.411** vs row4–6 .441; left cols0–5 **.371** vs cols8–14 .393; corners .321/.257
(content only — no black mask); 8.0 s top .125 vs .143, left .123 vs .137;
11.95 s top .606 / left .434; 12.1 s corners .976. No edge smear or border appears;
all other timing/audio/QA checks were re-run on this final master.

## 7. Trade-offs & honest notes

- **Afterimage camera** deviates from the locked art path (closer / lower / more
  oblique) and hero FOV is pushed in ~4°. This was needed to give the black hole
  presence; camera/title/splice **timings** remain locked to the audio cue grid.
- **Lensed star arcs, cold rim, secondary ring, short spikes and shock rings** are
  screen-space lens/light accents; the shadow, disk images, photon-ring accent and
  star deflections still come from the geodesic integration. They are not a general
  screen-space lens solver.
- **Jets / prominence / flare / shock shell** are empirical volumetric emission
  fields, not GRMHD. They are intentionally absent at the reference hero beat and
  grow through the descent.
- **The curved equation is an overlay** rendered from the atlas (not world-space
  geometry); it is a deliberate “ghost orbit” poster detail on a dark lane.
- The v1 cut remains available for comparison; the Spectacle Edition is the primary
  deliverable. The delivered master is the edge-fixed re-render; the critic-verified
  first post-fix master (`061416d8…`) is retained in the review record
  (`labs/review/REVIEW.md`) but superseded by `88ab1f2e…`.

*“Every law is a promise to the dark.”*
