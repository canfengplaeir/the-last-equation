# audio/ — THE LAST EQUATION original score

**Status: FINAL** (v8, 2026-12-15) · original procedural score composed & synthesised in code · no samples / loops / stock audio.

> **SPECTACLE EDITION (v3) — current master score.** The primary mux source is now
> **`soundtrack_spectacle.wav`** (15.000 s · 48 kHz stereo · 24-bit PCM · 4,320,044 B;
> peak −1.20 dBFS, true peak −1.19 dBTP, −13.99 LUFS, LRA 6.6 LU; SHA-256
> `8023a520aa8432d657eda86fbb404cb153c1ba07ba8b842ee651b925f01201d9`), with audition copy
> `soundtrack_spectacle_320.m4a`. It keeps the v1 cue grid and adds jet ignition/roar
> (9.18–10.2 s), a heavier impact/shock rumble, brighter title bloom and a longer tail.
> Docs/figures: [`../labs/sound/spectacle/`](../labs/sound/spectacle/) (CUE_SHEET.md,
> report.md, analysis.json, waveform/spectrogram/loudness_arc). Generator:
> [`../tools/make_audio_spectacle.py`](../tools/make_audio_spectacle.py).
> For the final mux use `audio/soundtrack_spectacle.wav` (the capture command in the
> root README does this). **Everything below documents the v1 score**, retained as the
> archive/alternative and still present in `out/archive_v1/`.

## Files

| file | spec | notes |
|---|---|---|
| `soundtrack_master.wav` | 15.000 s · 48 kHz · stereo · 24-bit PCM (s24le) · 4,320,044 bytes | **use this for the master mux.** −1.08 dBFS sample peak, −1.07 dBTP, −14.68 LUFS, LRA 5.2 LU, 0 clipped samples. First sound 0.054 s, last non-zero sample 14.9649 s, digital silence to 15.000. |
| `soundtrack_preview_320.m4a` | AAC-LC 48 kHz stereo, 320 k target (305.4 kb/s stream) · 15.000 s · 577,203 bytes | audition / review copy. Decoded check: 720,000 samples, peak −1.07 dBFS, −14.69 LUFS. |
| `stems/01_sub.wav` … `stems/09_bloom.wav` | float32 48 kHz stereo, 15.000 s (720,000 frames) | 9 linear bus prints (post-EQ + master gain, pre tanh/limiter). Sum in float; sum peak +1.87 dBFS. See [`../labs/sound/STEMS.md`](../labs/sound/STEMS.md). |

Documentation: [`../labs/sound/CUE_SHEET.md`](../labs/sound/CUE_SHEET.md) (timings, harmony, synthesis), [`../labs/sound/STEMS.md`](../labs/sound/STEMS.md), [`../labs/sound/report.md`](../labs/sound/report.md), figures in [`../labs/sound/out/`](../labs/sound/out/) (`waveform.png`, `spectrogram.png`, `loudness_arc.png`, `analysis.json`).

## Muxing

The master starts at t = 0.000 and is exactly 15.000 s (720,000 samples), so no offset/trim is needed. With the picture exported to `out/final.mp4`:

```powershell
ffmpeg -y -i out/final.mp4 -i audio/soundtrack_master.wav `
  -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 320k -ar 48000 -ac 2 `
  -t 15.0 -movflags +faststart out/final_with_score.mp4
```

- 2.0 stereo, no LFE / no downmix metadata (the 36.7 Hz D1 sub is full-range; on 5.1 systems let the decoder bass-manage).
- Loudness target: **−14.68 LUFS integrated** (own BS.1770-4; ffmpeg ebur128 −14.6 LUFS), true peak −1.07 dBTP → headroom for AAC.
- No audio fade is needed at either end: the file already fades 14.70 → 14.965 and is exact digital zero at both ends.

## Cue points (for editorial sync)

| time | event |
|---|---|
| 0.054 s | first sound (sub + bowl; glass bell 0.30) — no dead air in the first 0.7 s |
| 2.300 s | REVEAL impact + heartbeat; horn “Equation” motif starts 2.42 |
| 5.400 s | DESCENT pulse / 100 BPM ostinato |
| 8.400 s | COLLAPSE accelerando |
| **11.640 s** | **main braam / sub-drop impact** (hard onset) |
| 11.86–12.12 s | whiteout swell (choir, high strings, air, glass) |
| 12.1667 s | picture splice → EVENT return ducks; hush by 12.22 |
| 12.230 / 12.430 / 12.640 s | falling glass bells F5 → E5 → D5 (“the law falls silent”) |
| 13.140 s | title starts fading in → D-major bloom (13.30 strength) |
| **13.820 s** | resolved **F♯6** celesta glint (title fully in 13.68, tagline in 13.82) |
| 14.700 → 14.965 s | master fade → true zero; silence to 15.000 |

## Checksums

- `soundtrack_master.wav` sha256 `9b5124665d8eec9ccf6e024c6d6ab6e4e2a989e773c81daf4864cfa008882b70`
- `soundtrack_preview_320.m4a` sha256 `48f87d88f3162dcb6a9da56d5e6ccdbe446b3e688772ee0b9c110f9781c86b93`

Rebuild: `python tools/make_audio.py` then `python tools/analyze_audio.py` (bundled Python with numpy + Pillow). Deterministic: master and stems reproduce byte-identically.
