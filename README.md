# THE LAST EQUATION

> *Where every law falls silent.*

**SPECTACLE EDITION (v3)** — a **15-second, 4K, 30 fps** cosmic spectacle built from scratch in hand-written **raw WebGL2 + GLSL** — no Three.js, no engine, no stock imagery, no stock footage. A supermassive Schwarzschild black hole devours a colossal gilded codex of mathematics. The accretion disk burns as a filamentary river of plasma; the formula sheet bends, tears, and spirals into the shadow; the last pages orbit the black sun in a ghost halo. A fully procedural score rises to a braam at 11.64 s, drops into a hush, and resolves in D major as the title arrives.

The supplied portrait reference (black hole at left, dense golden equations sweeping right, sparse stars, deep black) is re-imagined for 16:9 at the hero beat **0:04.2** and expanded into a complete camera-driven sequence: **INK → REVEAL → DESCENT → COLLAPSE → EVENT → SILENCE**.

This is the **Spectacle Edition**, rebuilt after two rounds of user feedback: v1 felt too restrained, and its black hole did not read as a black hole. v3 answers with a much larger, deeper, pure-black shadow (hero ≈39 %H, afterimage ≈35 %H), a razor photon ring with a cold steel-blue rim, broken lensed-starlight arcs, a closer/oblique black-sun finale, volumetric bipolar jets, a 2,540-sprite glyph storm, living codex veins/pulses, dynamic warp/rays/shock rings, a readable curved Einstein field equation above the title, and a bigger v3 score with jet ignition and a longer title bloom. The full v1 → v3 design and measurement record is in [docs/SPECTACLE_EDITION.md](docs/SPECTACLE_EDITION.md); v1 is preserved in [out/archive_v1/](out/archive_v1/).

| | |
|---|---|
| **Master** | [out/THE_LAST_EQUATION_4K_master.mp4](out/THE_LAST_EQUATION_4K_master.mp4) — 3840×2160 · 30 fps · 15.000 s · 450 frames · H.264 High@L5.1 · yuv420p · BT.709 · **129.1 Mb/s / 242.0 MB (230.8 MiB)** · x264 slow CRF 14 · AAC 320 kbps 48 kHz stereo · faststart · SHA-256 `88ab1f2e33a22ead41e9fbcd07a23070932337dc84f860a1f49c2dbc28424447` |
| **Review copy** | [out/THE_LAST_EQUATION_4K_master_1080p.mp4](out/THE_LAST_EQUATION_4K_master_1080p.mp4) — 1920×1080 H.264 High@L4.1 CRF 18, **30.5 MB** (29.0 MiB), audio copy |
| **Poster** | [out/poster.jpg](out/poster.jpg) · 4K end-card frame |
| **Contact sheet** | [docs/contact_sheet.jpg](docs/contact_sheet.jpg) · 20-frame Spectacle Edition overview from the encoded master |
| **Stills** | [docs/stills/](docs/stills/) · 4K frames from the master (hero, opening, close, climax, afterimage) |
| **Reference comparison** | [docs/comparison_reference_vs_hero.jpg](docs/comparison_reference_vs_hero.jpg) · supplied portrait vs the 16:9 hero frame |
| **Score (v3)** | [audio/soundtrack_spectacle.wav](audio/soundtrack_spectacle.wav) (48 kHz stereo 24-bit, −13.99 LUFS, peak −1.20 dBFS) · [audio/soundtrack_spectacle_320.m4a](audio/soundtrack_spectacle_320.m4a) · [cue sheet & analysis](labs/sound/spectacle/) |
| **Change log** | [docs/SPECTACLE_EDITION.md](docs/SPECTACLE_EDITION.md) — v1 → v3 design notes, black-hole rework, measured exposure, the GL sample-state bug |
| **v1 archive** | [out/archive_v1/](out/archive_v1/) — master, 1080p review, QA, poster, contact sheet and `src_v1` snapshot |
| **Source** | [src/](src/) (runtime), [tools/](tools/) (asset + render tooling), [assets/](assets/) (atlas & title plates) |
| **Art bible** | [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) |
| **Physics & rendering notes** | [docs/PHYSICS.md](docs/PHYSICS.md) |
| **QA report** | [docs/QA.md](docs/QA.md), [out/qa-report.json](out/qa-report.json), [out/capture-report.json](out/capture-report.json) |
| **R&D labs** | [labs/](labs/) — lensing validation, codex atlas pipeline, membrane studies, camera diagrams, score analysis, capture benchmark |

![THE LAST EQUATION — end card](docs/poster.jpg)

---

## Watch

```powershell
# from singularity/
start out/THE_LAST_EQUATION_4K_master.mp4
```

Headphones recommended. The 4K master is H.264 (plays everywhere); the 1080p review copy is lighter for laptops. Exact specs and QA numbers are in [docs/QA.md](docs/QA.md).

### Interactive preview (the actual film, live in WebGL)

```powershell
cd singularity
node tools/serve.mjs
# open  http://127.0.0.1:8080/src/index.html?ui=1
```

- `?ui=1` → interactive player: play/pause, timeline scrub, sound toggle, Space / arrow keys. Defaults to a 1440×810 preview so playback stays interactive.
- `/src/index.html` without params → fixed 3840×2160 poster frame (drag the timeline only when `ui=1`). First load decodes the 8K atlas; give it a few seconds.
- Any `?w=1280&h=720&t=4.2&samples=1` works for stills.

### Re-render the master from source

Requirements: Windows with Edge (ANGLE D3D11 hardware WebGL2), Node 24, `ffmpeg`/`ffprobe` on PATH, `playwright-core` (already installed in the workspace `node_modules`). Project is self-contained in `singularity/`.

```powershell
cd singularity
node tools/capture.mjs --app src/index.html --audio audio/soundtrack_spectacle.wav `
  --out out/THE_LAST_EQUATION_4K_master.mp4 --review `
  --report out/capture-report.json
```

The harness serves the page locally, launches Edge headless, renders all 450 frames at 3840×2160 through the **default framebuffer**, reads back RGBA, POSTs raw frames to a Node sink, and pipes them to ffmpeg. Defaults: 90-frame resumable segments in `out/…mp4.parts`, x264 `slow` CRF 14, two-second GOP, 1080p review transcode, ffprobe assertions, faststart. The command above muxes the Spectacle Edition score; `--audio auto` would pick the v1 `audio/soundtrack_master.wav`. Interrupted? Re-run the identical command with `--resume`. To re-encode from a raw frame dump: `--dump-frames` / `--from-frames`. Benchmarks and options: [labs/pipeline/](labs/pipeline/) and `node tools/capture.mjs --help`.

### Rebuild generated assets

```powershell
# formula atlas (8192² RGBA; R=fine rows, G=hero equations) — MathJax → SVG → Edge → Pillow
node tools/generate-atlas.mjs
python tools/combine_atlas.py       # local-gutter fine+hero combination used by the film
python tools/prep_titles.py         # codex-approved 4K endcard + prologue glow plates
python tools/make_arc.py            # curved "last equation" ghost-orbit textures (from the atlas)
python tools/make_audio.py          # v1 15 s procedural score
python tools/make_audio_spectacle.py  # v3 Spectacle Edition score (same generator + build_spectacle)
```

Python with Pillow/numpy: `C:/Users/王/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe` on this machine (system Python is bare). MathJax 3.2.2 `tex-svg-full` is vendored offline in `labs/codex/vendor/`; all fonts are local OFL files in `assets/atlas/fonts/`.

---

## The film

| Time | Beat | What happens |
|---|---|---|
| 0.00–2.30 | **INK** | From black, the codex ignites. Giant golden equations drift past an extreme close glide; the black hole enters lower-left as a dark presence behind the torn page edge. Prologue: *“EVERY LAW IS A PROMISE TO THE DARK.”* (0.85–2.45 s) |
| 2.30–5.40 | **REVEAL** | Pull back to the reference hero: a 39 %H pure-black shadow at left-third (0.325 W, 0.492 H), razor warm photon ring + cold blue rim, lensed accretion arcs, starlight bent into broken arcs, a towering gold-on-black **living** codex (pulses, veins, a cold sweep) climbing over the hole. Hero frame: **4.20 s**. |
| 5.40–8.40 | **DESCENT** | The camera drops toward the fire, orbiting left; the disk opens up, the inner limb turns blue-white, the first pale-blue **jets** ignite, glyphs begin to lift from the page and spiral toward the hole, the page starts to shred. |
| 8.40–11.64 | **COLLAPSE** | Accelerating inward arc: shadow swells from 54 % to 84 %H; glowing fissures and torn teeth; golden law-vortex arms; hundreds of glyphs and sparks stream into the disk; prominence loops, accretion flare knots, a lensed shock shell and camera tremor/FOV/roll kicks build. |
| 11.64–12.17 | **EVENT** | Hard braam / sub drop on 11.64. The shadow overfills the frame; a hot-ring starburst + short rotated spikes + expanding shock ring build; a warm-white radial flash peaks **12.02–12.20** and hides the splice at **frame 365 / 12.1667 s** into the afterimage take. |
| 12.17–15.00 | **SILENCE** | Hush. A closer, lower, more oblique **black-sun portrait**: 35 %H pure-black shadow, thin photon ring, lensed disk arcs, a pale-steel polar jet, glyph ghost-orbit and broken lensed starlight; the curved Einstein field equation appears above the title **THE LAST EQUATION** / *WHERE EVERY LAW FALLS SILENT* (13.14→13.68 s) with one light sweep; fades to true black by 15.000 s. |

**Structure:** one continuous accelerating plunge (0–12.1667 s, 12 keyframes) → hidden splice under 100 % whiteout → one continuous high afterimage take (12.1667–15.0 s, 5 keyframes). Camera, title and sound timings are frame-accurate and all three are derived from the same locked timeline in [src/camera.js](src/camera.js).

**Camera (Spectacle Edition):** the locked art-department path is kept in `src/camera.js`; `spectacleCamera()` overlays the v3 energy (impact shake, roll kick, FOV kick, hero push-in) and, after the splice, a new **black-sun portrait**: `R = 19.2 → 17.4 rs`, azimuth −24→−18.5°, elevation 24.5→26.3°, FOV 44.2→43.7°, roll 2.2→2.8°. Hero FOV is pushed in 50→46° around 2.55–6.9 s. Measured framing: hero **shadow 39.0 %H at (0.325, 0.492)**, afterimage **shadow 35.4 %H at (0.498, 0.404)**, closest approach shadow 84 %H at 11.64. The splice at 12.1667 s, all camera/sound cue times, and the title timing are unchanged. Full v1 camera keyframes: [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) and [labs/art/](labs/art/); v3 changes: [docs/SPECTACLE_EDITION.md](docs/SPECTACLE_EDITION.md).

---

## How it works

```
camera.js (locked orbit + tremor + whiteout)
timeline.js (beats → tear, vortex, exposure, title fades)
           + spectacle(t) / spectacleAt(t) → rays, shock rings, sweep, jets, flares, arcs
        │
        ▼
scene.frag — one geodesic loop per sample
  ├─ Schwarzschild null geodesic (RK4, h²-conserving, 240 steps)
  ├─ accretion disk + flare knots + blue inner rim (y=0 crossings, Doppler, redshift)
  ├─ volumetric corona, prominence loops, lensed shock shell (captured-ray gated)
  ├─ bipolar helical jets along ±Y (white-hot spine, relativistic beaming)
  ├─ living formula codex heightfield (pulses, veins, fissures, gold/cyan lighting)
  ├─ equatorial law vortex (3 log-spiral gold arms)
  ├─ starfield + indigo galactic band (sampled in the escaped direction)
  └─ razor photon-ring accent at b_c = 2.598 (σ 0.023, asymmetric)
        │  + 2,540 world-space glyph-storm point sprites (per-sample additive)
        │  8× Halton jitter + temporal shutter accumulation, RGBA16F
        ▼
bloom_down.frag  → 6-level exposure-aware 13-tap bloom chain
streak.frag      → two-scale anamorphic horizontal streak
        ▼
composite.frag — barrel + CA → 5-tap radial warp → dynamic bloom/halation/streak
  → embers → shock rings, short spikes, lensed star arcs, cold rim → void crush
  → whiteout veil → ACES → grade → vignette + title guard → dark clean lane
  → curved Einstein-equation arc → title (endcard + glow, light sweep)
  → 4K grain + dither → master fade
        ▼
default framebuffer (3840×2160) → readPixels → raw HTTP → ffmpeg
```

### 1. Gravity that is actually integrated

Photons follow the Schwarzschild null-geodesic orbit equation through the exact pseudo-Cartesian acceleration `a = −1.5 h² x / r⁵`. The resulting shadow, Einstein ring, secondary disk images and lensed starfield emerge from the same integration. The codex and law vortex are **world-space geometry sampled along that same bent path** — not a screen overlay. The companion validation lab recovered `b_c = 2.598075` (analytic 2.598076), the photon sphere, and deflection angles to 10⁻⁶ rad; see [docs/PHYSICS.md](docs/PHYSICS.md) and [labs/lensing/](labs/lensing/).

### 2. The codex

- **Atlas:** 8192×8192, R = 64 dense manuscript rows (409 real LaTeX formulas, 8 themed sections: geometry of spacetime, quantum world, light & field, heat & chance, fluids & flux, number & form, matter & symmetry, cosmos & horizon), G = 8 monumental hero equations (Einstein field equations, Schrödinger, Maxwell, thermodynamics, Navier–Stokes, Euler's identity, Standard Model Lagrangian, Wheeler–DeWitt “the last equation”).
- **Combined sheet:** `tools/combine_atlas.py` erases fine ink only in a dilated halo around the hero strokes, preserving a dense palimpsest; the shader samples R for fine ink and G for hero ink.
- **Worldspace:** a dynamic heightfield with a funnel into the hole, billowing top edge, spiral corrugation, and a boundary that hugs the shadow and retreats below it. It is intersected along the lensed photon path, torn by noise + `uCollapse`, flows toward the hole, and is lit by a warm key from the inner disk, cool upper-left fill, moving sweep and cyan Fresnel rim.
- **Occlusion:** the vellum is treated as the nearest solid on its side: foreground disk smoke is removed over fully covered page pixels so the page reads as crisp gold-on-black instead of a glowing fog.

### 3. The fire

The disk is a Keplerian, sheared polar turbulence field with domain-warped ridged filaments, smoke body, advected hotspots and dark lanes, sampled only at photon-plane crossings. Relativistic Doppler beaming and gravitational redshift set both temperature and brightness. The approaching inner limb turns blue-white while the receding side falls to ember-orange. On top of it sit three azimuthal flare knots and a blue-white inner rim, three prominence loops, an expanding lensed event shock shell, and **bipolar relativistic jets** along ±Y: a white-hot spine, two helical strands on a fluted steel-blue sheath, moving knots, and relativistic beaming (β = 0.58, δ^1.9). The afterimage keeps the upper jet brighter and truncates the lower beam above the title. All volumetrics are discarded for captured rays so the shadow stays genuinely black, and removed over covered codex pixels. A razor photon-ring accent at `b_c = 2.598` (σ 0.023, bright 4.6×, angularly asymmetric) sits outside the numerically captured boundary.

### 4. The look

8 samples per frame (subpixel jitter + 0.58/30 s temporal shutter) give clean 4K edges and real motion blur. Six-level exposure-aware bloom, a two-scale anamorphic streak, warm halation, barrel + CA, ACES, split-tone grade and grain are now **time-varying**: calm at hero, swelling through collapse/impact (dynamic bloom up to ~3.4×, streak ~4.5×), pulled back for the afterimage. A 5-tap radial warp rush, 8 short rotated diffraction spikes, a soft anamorphic band, expanding shock rings, a cold-blue inner rim, a secondary gold ring, broken lensed-starlight arcs and a shadow-interior void crush build the black-hole presence. The lower third is guarded by a screen-space fade + dark band; a single light sweep crosses the title and the curved Einstein field equation. The title is codex's 4K gold endcard + prologue with derived glow plates; the curved equation is generated by `tools/make_arc.py` from the atlas. Full values: [docs/PHYSICS.md §6](docs/PHYSICS.md), [docs/SPECTACLE_EDITION.md](docs/SPECTACLE_EDITION.md).

### 5. The sound

Original 15.000 s **Spectacle Edition** score, synthesized from scratch in Python/numpy: the same D minor / Phrygian four-note *Last Equation* motif (D–A–E–F), sub drone D1, bowed-metal strings, temple bowl and glass glyph bells as v1 — now with glass twinkles + rising shimmer at the opening, offbeat war-drum toms and a deeper pulse through the descent, a **jet ignition** (inhale 9.18 → blast 9.58 → jet roar + turbine whine + second stage) and bigger collapse, a heavier 11.64 impact (extra taiko/kick, brass power chord, shock rumble and ring bells), a lusher whiteout, the same hush, and a more radiant D-major title bloom with high choir/strings/horns, a D–F♯–A celesta glint cascade and a longer luminous tail. Mastered to **−1.20 dBFS peak, −13.99 LUFS, LRA 6.6 LU**, 48 kHz stereo 24-bit; AAC 320 kbps mux. Full cue sheet and analysis: [labs/sound/spectacle/CUE_SHEET.md](labs/sound/spectacle/CUE_SHEET.md), [labs/sound/spectacle/report.md](labs/sound/spectacle/report.md); v1 score/docs remain in [labs/sound/](labs/sound/) and [audio/soundtrack_master.wav](audio/soundtrack_master.wav).

---

## Agent team & R&D

This film was built as a coordinated production: 1 lead + 6 specialist subagents, followed by an independent critic/QA agent. A second **Spectacle Edition** pass re-activated art, lensing, membrane and sound, then critic; each lab retains its working code, evidence and reports.

| Agent | Task | Delivered | In the final film |
|---|---|---|---|
| **lead** | direction, integration, sheet/vortex, post, titles, final look | `src/`, `tools/`, this README, physics/QA docs | scene pipeline, codex heightfield + vortex, composite, title composition, v2 atlas combination |
| **lensing** | geodesic + accretion disk + starfield + photon ring; **Spectacle jets** | [labs/lensing/REPORT.md](labs/lensing/REPORT.md) · [labs/lensing/spectacle/JETS.md](labs/lensing/spectacle/JETS.md) · validation (31 checks) · benchmark · stills | final disk turbulence, relativistic transfer, corona, 4-layer starfield + band; **bipolar helical jets, accretion flare knots, prominence loops, blue inner torus, lensed shock shell** (merged into `src/shaders/scene.frag`) |
| **codex** | formula atlas, glyphs, title typography | [labs/codex/REPORT.md](labs/codex/REPORT.md) · 8192² atlas, 409-formula index, 8 hero equations, approved 4K title assets | the formula atlas (R+G) and the final gold endcard + prologue |
| **membrane** | formula membrane geometry / tear / lighting R&D; **glyph storm** | [labs/membrane/REPORT.md](labs/membrane/REPORT.md) · [labs/membrane/spectacle/](labs/membrane/spectacle/) · [contact sheet](labs/membrane/spectacle/out/contact_sheet.png) | R&D findings informed page/vortex; **2,540-sprite world-space glyph storm** (PEEL / INFALL / HALO / SPARK / RIM) with atlas lookup, shadow/title guards and motion smear — integrated into `src/particles.js`, `src/shaders/glyphstorm.*`, `src/main.js` |
| **art** | art direction, storyboard, camera, title treatment; **Round-3 review** | [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) · 31/31 camera checks · storyboard/camera/title diagrams · reviews in session | final 15 s camera path + timeline, title layout spec, whiteout/splice timings, hero blueprint; v2 spectacle verdict, reticle/wash/title-zone notes, black-hole rework verdict and last-equation legibility gate |
| **sound** | original 15 s procedural score; **v3 Spectacle score** | [labs/sound/report.md](labs/sound/report.md) · [labs/sound/spectacle/](labs/sound/spectacle/) · cue sheet · loudness analysis | v1 score + **v3 Spectacle Edition score** (jet ignition, heavier impact, brighter title bloom, longer tail) — the score muxed into the final master |
| **pipeline** | headless 4K capture, frame sink, encoder benchmark | [labs/pipeline/](labs/pipeline/) · 4K x264/VMAF benchmark · capture/verify/resume | final 450-frame capture, H.264 master + 1080p review, ffprobe QA, reports |
| **critic** | independent final QA & cinematic review | [labs/review/REVIEW.md](labs/review/REVIEW.md) · round-2/3 evidence · corner/luma measurements | Round-1: PASS WITH NOTES → Round-2 **PASS**. Round-3: direction **PASS** (BH presence, spectacle, splice, title/equation) and caught a **sample-count blocker**: the new glyph pass left wrong GL state for samples k≥1, making 8-sample capture 2–4× dark. Fixed in `src/main.js`; post-fix 8-sample 4K audit + final verdict in REVIEW.md/QA.md. |

### Reference re-imagination

Reference: 525×805 portrait, mean luminance 0.069, median 0.023, p90 0.205, 76 % of pixels below 0.05, 7.9 % above 0.25; BH at left-centre; an equation sheet sweeping in from upper right and bending down to the disk; sparse stars. Our 16:9 translation keeps the same tonality and idea at the hero beat, but **v3 deliberately pushes in** for black-hole presence: 4K hero luminance mean ≈0.074–0.081 (frame timeline; still ≈0.081), ≈59–61 % below 0.05, ≈1.3–1.4 % above 0.6; shadow at (0.325 W, 0.492 H), **39.0 %H**; page boundary rising from the shadow to the right; top-left sky with stars and indigo dust. Then the film breaks the static reference into an accelerating descent, collapse, flash, and an oblique black-sun afterimage.

---

## Source map

```
singularity/
  README.md  BRIEF.md  package.json
  src/
    index.html        interactive preview shell (canvas #film = 3840×2160)
    main.js           WebGL2 runtime: textures, FBOs, 8× accumulation, bloom/streak/composite, FILM API, UI
    camera.js         locked camera path + timeline (copied from labs/art/camera-path.js)
    timeline.js       beats → tear, vortex, exposure, title/fade + spectacle(t), spectacleAt(t)
    particles.js      deterministic 2,540-sprite glyph storm generator (5 cohorts, 64-byte stride)
    shaders/
      fullscreen.vert  scene.frag  glyphstorm.vert  glyphstorm.frag
      bloom_down.frag  streak.frag  composite.frag
  assets/
    atlas/            formula_atlas_rg8.png (8192²), formula_atlas_combined.png, metadata, index, glyphs, fonts, codex title layers
    title/            endcard.png, endcard_glow.png, prologue.png, prologue_glow.png,
                      last_equation_arc.png, last_equation_arc_glow.png (+ alternate lockup plates)
  audio/              soundtrack_spectacle.wav, soundtrack_spectacle_320.m4a,
                      soundtrack_master.wav (v1), soundtrack_preview_320.m4a, stems/, README.md
  tools/              capture.mjs, preview.mjs, serve.mjs, generate-atlas.mjs, combine_atlas.py,
                      prep_titles.py, make_titles.py, make_audio.py, make_audio_spectacle.py,
                      make_arc.py, audio_dsp.py, atlas-sources.mjs, qa_master.py
  out/                THE_LAST_EQUATION_4K_master.mp4, …_1080p.mp4, poster.jpg, stills/,
                      capture-report.json, qa-report.json, archive_v1/
  docs/               ART_DIRECTION.md, PHYSICS.md, QA.md, SPECTACLE_EDITION.md,
                      contact_sheet.jpg, poster.jpg, stills/, reference.jpg, diagrams
  labs/               lensing/ codex/ membrane/ art/ sound/ pipeline/ review/
                      (+ lensing/spectacle, membrane/spectacle, sound/spectacle, review/r3test)
```

Runtime entry points: `src/index.html` → `src/main.js` → `src/shaders/*`. Capture API: `await window.FILM.ready; FILM.renderAt(t)`; `FILM` exposes `duration=15`, `fps=30`, `frames=450`, `width=3840`, `height=2160`. `renderAt` draws into the canvas' default framebuffer synchronously (no rAF/timers) for readPixels capture.

---

## Build environment & performance

- GPU: NVIDIA GeForce RTX 5070 Ti Laptop (12 GB), Chrome/Edge ANGLE D3D11, WebGL2 + `EXT_color_buffer_float`, 16384 max texture.
- Final Spectacle Edition 4K master (8 samples/frame, jets + glyph storm + new post, smooth-edge fix): **312 s end-to-end (5 m 12 s)**; 450 frames captured in **294.75 s at 1.527 fps** (readPixels avg 517 ms, client roundtrip 24.8 ms, sink 61.3 ms; x264 slow CRF 14 runs inline); 1080p review transcode 6.97 s. The glyph/arc/jets add roughly +80 s vs v1’s 237 s. Full breakdown: [docs/QA.md](docs/QA.md).
- Memory: 8192² RGBA8 atlas + mip chain (~340 MB), 6 bloom levels, 2 streak buffers, accumulation buffer, title plates (2 extra 4K arc plates) — comfortably within 12 GB. 4K dry-run toggles: opening 2.75 fps; whole film 1.53 fps.
- No network at runtime; all assets local. The only runtime external requirement is a WebGL2 browser; preview server is ours.

---

## Honest limits

- **Schwarzschild, not Kerr.** No spin or frame dragging; the disk's hot side is from Doppler beaming and gravitational redshift, not a Kerr metric.
- **Disk = art-directed turbulence.** Sheared fBm + ridged fields + advected hotspots, not GRMHD; no radiative transfer solver, polarization, or spectral line physics. The "blackbody" colour is a tuned heat ramp.
- **Photon ring** mixes higher-order lensed disk images with a razor analytic accent centred on `b_c` (σ 0.023); the finite-camera critical-curve correction is omitted. Cold rim, secondary ring, lensed-star arcs, short spikes and shock rings are screen-space lens/light accents.
- **Codex** is a single-sided heightfield in front of a generated 2D atlas, sampled along geodesics; it is not a literal 3D physical surface with thickness, self-shadowing or depth-of-field. Some edges are composited by transmittance and a deliberate foreground-haze removal rule.
- **Jets, prominence loops, flares and the event shock shell** are empirical volumetric emission fields, not GRMHD. The glyph storm and last-equation arc are world-space point sprites / a curved overlay from the atlas, not physical objects. The afterimage camera deviates from the art path and the hero FOV is pushed in for scale.
- **No true DOF**; cinematically softened via bloom, halation, grain and foreground embers. No TAA history across frames (8 samples are accumulated per frame, so there is no ghosting).
- **Score** is a procedural synthesis (numpy), not a recorded orchestra; it is original and deterministic.
- The reference image is user-supplied; it is not used as a frame or texture in the film. All rendered imagery is generated by the code and assets described here.

---

## Credits & licenses

- **Project, concept, code, direction, integration, final look:** lead + the six specialist agents above. All runtime shaders, JS, Python synthesis and tooling in this repository are original work created for this brief.
- **Fonts:** Cinzel, Cinzel Decorative, Cormorant Garamond, Italiana — SIL Open Font License 1.1; local copies + license texts under `assets/atlas/fonts/`.
- **MathJax 3.2.2** (`tex-svg-full`) — Apache License 2.0; vendored offline under `labs/codex/vendor/` and used only at atlas build time.
- **Tools:** Edge/Playwright for headless capture, ffmpeg/libx264 for encoding. No Three.js, Babylon, Unity, Blender, After Effects, or any 3D engine / stock imagery / stock audio was used.
- **Reference image:** supplied by the user; kept at `docs/reference.jpg` for comparison only.
- Soundtrack, formula atlas, title plates, all frames: generated for this project; no third-party media.

*“Every law is a promise to the dark.”*
