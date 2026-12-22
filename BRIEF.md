# THE LAST EQUATION — Production Brief

> *Where every law falls silent.*

A 15.0-second, 3840×2160 (UHD), 30 fps, single-film cosmic spectacle. A supermassive black hole devours a monumental golden membrane inscribed with the laws of mathematics and physics. Inspired by the supplied portrait reference: molten orange-black hole + a vast curved sheet of dense gilded equations + sparse deep-space stars.

**Hard constraints**
- Raw, hand-written native graphics code only (WebGL2 + GLSL ES 3.00). **No Three.js, no Babylon, no game engine, no shader graph, no off-the-shelf 3D renderer.**
- MathJax / fonts are allowed **offline only as texture-asset tooling**; all runtime rendering is our own shaders + JS.
- Everything must be reproducible from source in this folder. No downloaded stock imagery or stock footage in the final frames. Procedural soundtrack authored in code.
- 4K master: 3840×2160, 30 fps, exactly 450 frames / 15.000 s, H.264 yuv420p, BT.709, AAC 48 kHz stereo, fast-start MP4.
- Deliver source, generated assets, render scripts, QA docs, contact sheet, poster, and the final MP4.

## Visual thesis

**“Gargantua’s violence × a gilded manuscript from the edge of the universe.”**

A colossal, living codex of equations hangs in the dark like a sail of gold-leaf vellum. It bends under a Schwarzschild black hole’s gravity, its ink catching the fire of a turbulent accretion disk. The disk is a molten, filamentary ring with a searing photon ring and strong relativistic beaming (cool blue-white approaching limb, deep molten ember receding limb). As the camera descends, the codex folds, tears into streams of glyphs, spirals around the shadow, and is swallowed. The final image is a black sun crowned by a thin ring of fire, with the last equation orbiting it, then a restrained title.

**Palette**: velvety near-black (#020305–#05080d), deep indigo/teal haze, molten amber (#ff8a2a), hot gold (#ffc66b), white-hot highlight (#fff3d6), cold cyan-blue rim (#8fd4ff / #3f8db8), antique gold ink. No neon purple, no rainbow. High dynamic range, deep blacks that still carry detail, generous halation.

**Texture language**: scientific engraving / old mathematical treatise; serif math typesetting, tight and dense; occasional larger *hero* equations; ink slightly molten at edges; fine drifting embers and glyph dust; subtle film grain. Not a UI, not a dashboard, not a grid of glowing cyan rectangles.

**Camera language**: slow, heavy, inevitable. Large-format anamorphic feel (≈45–55° vertical FOV), deliberate composition, lens breathing, subtle barrel/chromatic edge falloff, anamorphic bloom streak, halation, vignette, film grain. No whip-pans, no fast cutting. One accelerating plunge with a breath before the final image.

## Reference vs. 16:9 adaptation

Reference (525×805, portrait): black hole at left-centre; massive sheet of equations fills right two-thirds, bending down and around into the hole; sparse starfield on the left; orange rim, cool edge highlights, very deep blacks.

For 16:9 we preserve that exact *idea* and hero beat: black hole left of centre, a towering equation membrane sweeping from upper right down/around toward the disk and shadow. The extra width gives room for the starfield and a second golden arc behind the hole. Must feel like a frame from a $200M film, not a screensaver.

## Working narrative / timeline (to be refined by Art Direction)

| Time | Beat | Camera / VFX |
|---|---|---|
| 0.0–2.3 | **INK** — darkness, first gold glyphs ignite; the codex breathes | Extreme close glide over the equation sheet, shallow glints, embers; slow pull-back begins; no title or tiny restrained prologue |
| 2.3–5.4 | **REVEAL** — reference hero: black sun + blazing disk + towering codex | Pull back to wide hero; BH left, codex right; slow push/orbit; cold rim light sweep; stars resolve |
| 5.4–8.4 | **DESCENT** — approach the fire | Low orbit toward disk plane; disk filaments streak; sheet starts to bend and stream; Doppler hotspot; glyphs peel off |
| 8.4–11.6 | **COLLAPSE** — laws are pulled into the vortex | Accelerating inward orbit; sheet wraps around shadow and shreds into spiraling ribbons/glyphs; photon ring flares; lensing peels the starfield; camera tremor builds |
| 11.6–13.1 | **EVENT** — the last light | Peak closeness / flash / dilation; streams cross the horizon; near-whiteout, chromatic bloom, then a breath of silence |
| 13.1–15.0 | **SILENCE / TITLE** — the black sun remains | Wide god's-eye: black disk, thin gold photon ring, ghost orbit of equations; title "THE LAST EQUATION" + tagline; embers fade to true black by 15.0 |

Music cue sheet: sub-bass drone + bowed metallic texture from 0; heartbeat pulse enters ~2.3; low brass/synth swell through reveal; rhythmic pulse + riser 5.4→11.6; biggest impact ~11.6–12.0; sudden drop/sub tail; title bloom ~13.3; clean tail to 15.0. Sound is procedural, original, mixed for headphones and cinematic speakers.

## Technical skeleton (lead-owned, integration contract)

- World: units `rs = 1`, BH at origin, accretion disk in `y = 0` plane, `+Y` up. Camera uses a right-handed basis; `az = 0` puts camera on `+Z`.
- Geodesics: Schwarzschild null orbits in pseudo-Cartesian form `a = -1.5 * h² * x / r⁵` (rs = 1), `h = |x × v|`; photon sphere 1.5, shadow critical impact parameter `b_c = 3√3/2 ≈ 2.598`. Adaptive stepping + plane/sheet crossing detection. See `labs/lensing`.
- Formula codex: world heightfield / curved sheet `z = H(x,y,t)` (and/or spiral variant), sampled from generated gilded formula atlas (RG8, 8192²), anisotropic filtering, flow along rows, tearing/streams near the horizon.
- Accretion disk: Keplerian shear, turbulent filaments, thin emissive core + volumetric corona, relativistic Doppler beaming + gravitational redshift, multiple lensed images + photon ring. Blackbody/art-directed HDR palette.
- Starfield: procedural, lensed, sparse crisp stars + faint indigo Milky-Way/dust band. No stock sky.
- Post: HDR scene → multi-scale bloom + horizontal anamorphic streak + halation → chromatic aberration, subtle lens distortion, vignette, ACES/filmic tone map, color grade, animated grain, title composite. Grain/dither before 8-bit output.
- Offline harness: headless Edge (ANGLE D3D11 on RTX 5070 Ti works) + local HTTP frame sink + ffmpeg rawvideo pipeline. 4K benchmark before committing to sample counts.

## Directory ownership (avoid collisions)

```
singularity/
  BRIEF.md, README.md, package.json            lead
  src/                                          lead only (final runtime)
  assets/                                       lead after integration; labs own their subfolders
  tools/                                        lead; pipeline owns tools/capture.mjs; codex owns atlas tools; sound owns audio tools
  audio/                                        sound
  docs/                                         art owns ART_DIRECTION.md; lead owns final docs; labs own their own preview images
  labs/lensing/                                 lensing agent
  labs/codex/                                   codex agent
  labs/membrane/                                membrane agent
  labs/art/                                     art agent
  labs/pipeline/                                pipeline agent
  labs/post/                                    post agent (wave 2)
  out/                                          lead only until final export
```

**Rules**
- Work only inside your owned directories. Never edit another agent's or the lead's `src/` files.
- Preview at ≤1280×720 (or 960×540) for iteration. Only pipeline may run a heavy 4K benchmark. Keep headless Edge runs short; release GPU processes.
- Deliver runnable code + 2–5 preview stills in your `labs/<name>/out/` and a short report with exact paths, parameters, and findings.
- Use raw WebGL2; copy ideas/code only from our own files. No Three.js imports. No stock assets. Fonts must be OFL/Google Fonts or system fonts; MathJax is MIT/Apache.
- Reference image: `docs/reference.jpg` (user-supplied, 525×805). Do not include the reference itself as a rendered layer in the film.
- GPU smoke test: Edge path `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`, args `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --disable-gpu-sandbox`; `playwright-core` is in the workspace `node_modules` (`D:/Users/王/Documents/deepseek-harness/default-workspace/node_modules`). Headless WebGL2 works with RTX 5070 Ti.
- Node 24 at `node`; Python with numpy/Pillow is `C:/Users/王/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe` (system `python` has no numpy/Pillow). ffmpeg/ffprobe on PATH. 160 GB free disk.

## Acceptance bar

1. At 4K, hero frames read instantly as a cinematic reimagining of the reference, with **dense legible gold equations**, **a physically-believable lensed disk and shadow**, **deep 3D parallax**, **starfield and dust**, **no flat billboard/cardboard look**, **no cheap neon/overlay look**.
2. Motion is intentional across all 15 s: convincing camera path, evolving codex flow, living plasma, evolving light, structured build → climax → hush. No dead frames, no static hold longer than ~0.7 s.
3. Finish: clean HDR bloom, anamorphic streak, fine grain, filmic grade, readable end title, no banding, no edge artifacts or distracting noise/flicker, no clipping mush.
4. Audio: original 15.0 s score, stereo 48 kHz, cinematic build and impact, clean loopless ending, no clipping; muxed with AAC ≥ 256 kbps.
5. Master is exactly 3840×2160, 30 fps, 450 frames, 15.0 s, H.264 High@L5.1, yuv420p, BT.709, faststart, plus a backup master if useful (e.g. HEVC) and a 1080p review copy.
6. README explains concept, physics, pipeline, agent R&D, how to reproduce, controls, performance, honest approximations.
