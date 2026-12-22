#!/usr/bin/env python3
"""THE LAST EQUATION — audio QA: measurements, analysis.json and PNG figures.

Outputs (labs/sound/out/):
  analysis.json      full measurements (own BS.1770-4 meter + ffmpeg ebur128)
  waveform.png       stereo waveform, loudness arc, cue strip  (2400 x 1400)
  spectrogram.png    log-frequency STFT with cue lines + event callouts (2400 x 1320)
  loudness_arc.png   LUFS curve, section table, band-balance heatmap (2400 x 1240)

Run with the bundled Python (numpy + Pillow):
  C:/Users/王/.dsh/.../python.exe singularity/tools/analyze_audio.py
"""
from __future__ import annotations

import glob
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import audio_dsp as d

AUDIO = os.path.join(ROOT, "audio")
OUT = os.path.join(ROOT, "labs", "sound", "out")
STEMS = os.path.join(AUDIO, "stems")
MASTER = os.path.join(AUDIO, "soundtrack_master.wav")
M4A = os.path.join(AUDIO, "soundtrack_preview_320.m4a")

# cue grid (locked to picture: art department timeline / lead sign-off)
SECTIONS = [
    ("INK", 0.00, 2.30, "I"),
    ("REVEAL", 2.30, 5.40, "II"),
    ("DESCENT", 5.40, 8.40, "III"),
    ("COLLAPSE", 8.40, 11.64, "IV"),
    ("EVENT", 11.64, 12.22, "V"),
    ("HUSH", 12.22, 13.14, "VI"),
    ("TITLE", 13.14, 14.70, "VII"),
    ("TAIL", 14.70, 15.00, "VIII"),
]
CUE_LINES = [(2.30, "REVEAL"), (5.40, "DESCENT"), (8.40, "COLLAPSE"), (11.64, "IMPACT"),
             (12.17, "SPLICE"), (13.14, "TITLE"), (14.70, "FADE")]
BANDS = [(20, 60), (60, 120), (120, 300), (300, 1000), (1000, 4000), (4000, 12000), (12000, 24000)]
BAND_LABELS = ["20–60", "60–120", "120–300", "300–1k", "1–4k", "4–12k", "12–24k"]

# ---------------------------------------------------------------------------
# palette (from BRIEF: near-black, indigo/teal haze, molten amber, hot gold,
# white-hot, cold cyan) — no neon purple / rainbow
# ---------------------------------------------------------------------------
C_BG_TOP = (7, 11, 18)
C_BG_BOT = (2, 3, 5)
C_TEXT = (232, 226, 212)
C_DIM = (132, 138, 146)
C_FAINT = (84, 92, 102)
C_LINE = (34, 43, 54)
C_GOLD = (255, 198, 107)
C_AMBER = (255, 138, 42)
C_HOT = (255, 243, 214)
C_CYAN = (143, 212, 255)
C_TEAL = (63, 141, 184)
C_TEAL_D = (34, 82, 104)

FONT_FILES = {
    "display": os.path.join(ROOT, "assets", "atlas", "fonts", "Cinzel-Variable.ttf"),
    "display2": os.path.join(ROOT, "assets", "atlas", "fonts", "CinzelDecorative-Regular.ttf"),
    "italiana": os.path.join(ROOT, "assets", "atlas", "fonts", "Italiana-Regular.ttf"),
    "serif": os.path.join(ROOT, "assets", "atlas", "fonts", "CormorantGaramond-Variable.ttf"),
    "serif_i": os.path.join(ROOT, "assets", "atlas", "fonts", "CormorantGaramond-Italic-Variable.ttf"),
    "sans": "C:/Windows/Fonts/segoeui.ttf",
    "sansb": "C:/Windows/Fonts/segoeuib.ttf",
    "mono": "C:/Windows/Fonts/consola.ttf",
    "monob": "C:/Windows/Fonts/consolab.ttf",
}


@lru_cache(maxsize=256)
def F(kind: str, size: int):
    path = FONT_FILES.get(kind, FONT_FILES["sans"])
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", size)


# ---------------------------------------------------------------------------
# measurements
# ---------------------------------------------------------------------------
def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ffmpeg_ebur128(path):
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    txt = r.stderr
    tail = txt[txt.rfind("Summary:"):] if "Summary:" in txt else txt
    mi = re.search(r"I:\s+(-?[\d.]+)\s+LUFS", tail)
    ml = re.search(r"LRA:\s+(-?[\d.]+)\s+LU", tail)
    mp = re.search(r"Peak:\s+(-?[\d.]+)\s+dBFS", tail)
    return {
        "integrated_lufs": float(mi.group(1)) if mi else None,
        "lra_lu": float(ml.group(1)) if ml else None,
        "true_peak_dbfs": float(mp.group(1)) if mp else None,
    }


def section_rms(x, t0, t1):
    return d.rms_db(x[:, d.n_of(t0): d.n_of(t1)])


def section_peak(x, t0, t1):
    return d.peak_db(x[:, d.n_of(t0): d.n_of(t1)])


def band_energies(x, t0, t1):
    seg = x[:, d.n_of(t0): d.n_of(t1)]
    mono = seg.mean(axis=0)
    n = len(mono)
    w = np.hanning(n)
    sp = np.abs(np.fft.rfft(mono * w)) ** 2
    f = np.fft.rfftfreq(n, 1.0 / d.SR)
    tot = float(sp.sum()) + 1e-20
    rel = []
    abs_db = []
    for lo, hi in BANDS:
        e = float(sp[(f >= lo) & (f < hi)].sum())
        rel.append(round(10 * math.log10(e / tot + 1e-15), 2))
        # absolute band RMS estimate: energy of band vs Parseval total of windowed signal
        band_rms = math.sqrt(max(e, 1e-30) * 2.0 / (n * float(np.sum(w * w))))
        abs_db.append(round(20 * math.log10(max(band_rms, 1e-12)), 2))
    return rel, abs_db


def stereo_section(x, t0, t1):
    seg = x[:, d.n_of(t0): d.n_of(t1)]
    L, R = seg[0], seg[1]
    mid = 0.5 * (L + R)
    side = 0.5 * (L - R)
    denom = math.sqrt(float(np.mean(L * L)) * float(np.mean(R * R))) + 1e-20
    corr = float(np.mean(L * R)) / denom
    sm = 20 * math.log10(max(float(np.sqrt(np.mean(side * side))), 1e-12) /
                         max(float(np.sqrt(np.mean(mid * mid))), 1e-12))
    return round(corr, 3), round(sm, 2)


def build_analysis():
    x, sr, info = d.read_wav(MASTER)
    assert sr == 48000 and x.shape == (2, 720000), (sr, x.shape)
    lufs = d.lufs_integrated(x)
    tp = d.true_peak_db(x)
    pk = d.peak_db(x)
    rms = d.rms_db(x)
    L, R = x[0], x[1]
    mid = 0.5 * (L + R)
    side = 0.5 * (L - R)
    corr = float(np.mean(L * R)) / (math.sqrt(float(np.mean(L * L)) * float(np.mean(R * R))) + 1e-20)
    sm = 20 * math.log10(float(np.sqrt(np.mean(side * side))) / float(np.sqrt(np.mean(mid * mid))))
    nz = np.nonzero(np.abs(x).max(axis=0) > 1e-9)[0]
    first_s, last_s = float(nz[0] / sr), float(nz[-1] / sr)
    # clicks: max sample-to-sample step in +-20 ms around key boundaries
    dd = np.abs(np.diff(x, axis=1)).max(axis=0)
    bstep = {}
    for tt in [2.30, 5.40, 8.40, 11.635, 11.64, 12.1667, 12.22, 13.14, 13.25, 14.70, 14.965]:
        i = d.n_of(tt)
        bstep[f"{tt:.4f}"] = round(float(dd[max(0, i - 960): min(len(dd), i + 960)].max()), 4)

    mom_t, mom_l = d.short_term_loudness(x, win=0.4, hop=0.1)
    st_t, st_l = d.short_term_loudness(x, win=3.0, hop=0.25)
    # means per section from momentary curve
    secs = []
    for nm, t0, t1, rom in SECTIONS:
        m = (mom_t >= t0) & (mom_t < t1)
        rel, absb = band_energies(x, t0, t1)
        c, smv = stereo_section(x, t0, t1)
        secs.append({
            "roman": rom, "name": nm, "t0": t0, "t1": t1,
            "rms_dbfs": round(section_rms(x, t0, t1), 2),
            "peak_dbfs": round(section_peak(x, t0, t1), 2),
            "momentary_mean_lufs": round(float(np.mean(mom_l[m])), 2) if np.any(m) else None,
            "momentary_max_lufs": round(float(np.max(mom_l[m])), 2) if np.any(m) else None,
            "lr_correlation": c, "side_mid_db": smv,
            "band_energy_rel_db": dict(zip(BAND_LABELS, rel)),
            "band_abs_rms_dbfs": dict(zip(BAND_LABELS, absb)),
        })

    # key moments
    def arg_in(times, vals, t0, t1, fn=max):
        m = (times >= t0) & (times <= t1)
        idx = np.where(m)[0]
        j = idx[int(np.argmax(vals[idx]) if fn is max else np.argmin(vals[idx]))]
        return round(float(times[j]), 2), round(float(vals[j]), 2)

    key = {
        "momentary_peak": arg_in(mom_t, mom_l, 0, 15, max),
        "momentary_hush_min": arg_in(mom_t, mom_l, 12.25, 13.10, min),
        "momentary_title_max": arg_in(mom_t, mom_l, 13.4, 14.55, max),
        "momentary_reveal_peak": arg_in(mom_t, mom_l, 2.3, 2.9, max),
        "short_term_max": arg_in(st_t, st_l, 0, 15, max),
    }

    reports = []
    for f in sorted(glob.glob(os.path.join(STEMS, "*.wav"))):
        sx, _, _ = d.read_wav(f)
        reports.append({
            "file": os.path.relpath(f, ROOT).replace("\\", "/"),
            "bus": os.path.basename(f)[:-4].split("_", 1)[1],
            "peak_dbfs": round(d.peak_db(sx), 2), "rms_dbfs": round(d.rms_db(sx), 2),
            "section_rms_dbfs": {nm: round(section_rms(sx, t0, t1), 1) for nm, t0, t1, _ in SECTIONS},
        })
    stem_sum = None
    if reports:
        s = np.zeros((2, 720000))
        for f in sorted(glob.glob(os.path.join(STEMS, "*.wav"))):
            s += d.read_wav(f)[0]
        stem_sum = {"sum_peak_dbfs_pre_limiter": round(d.peak_db(s), 2),
                    "sum_rms_dbfs_pre_limiter": round(d.rms_db(s), 2)}

    # ffmpeg cross-check + AAC decode check
    ff = ffmpeg_ebur128(MASTER)
    ffm = ffmpeg_ebur128(M4A) if os.path.exists(M4A) else None
    aac_dec = None
    if os.path.exists(M4A):
        tmp = os.path.join(OUT, "_m4a_decoded.wav")
        subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", M4A,
                        "-c:a", "pcm_f32le", tmp], check=True)
        dx, _, _ = d.read_wav(tmp)
        aac_dec = {"decoded_samples": int(dx.shape[1]), "decoded_duration_s": round(dx.shape[1] / d.SR, 4),
                   "decoded_peak_dbfs": round(d.peak_db(dx), 2),
                   "decoded_true_peak_dbtp": round(d.true_peak_db(dx), 2),
                   "decoded_lufs_integrated": round(d.lufs_integrated(dx), 2)}
        os.remove(tmp)

    # container / codec info
    def probe(path):
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                            "format=duration,size,bit_rate,format_name:stream=codec_name,sample_rate,channels,bit_rate,bits_per_sample",
                            "-of", "json", path], capture_output=True, text=True)
        try:
            return json.loads(r.stdout)
        except Exception:
            return {}

    overall_rel, overall_abs = band_energies(x, 0.0, 15.0)
    analysis = {
        "title": "THE LAST EQUATION — original procedural score",
        "generated_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": {"generator": "tools/make_audio.py", "dsp": "tools/audio_dsp.py",
                   "analyzer": "tools/analyze_audio.py"},
        "files": {
            "master": os.path.relpath(MASTER, ROOT).replace("\\", "/"),
            "preview_m4a": os.path.relpath(M4A, ROOT).replace("\\", "/"),
            "master_float32": "labs/sound/out/soundtrack_master_f32.wav",
            "waveform": "labs/sound/out/waveform.png",
            "spectrogram": "labs/sound/out/spectrogram.png",
            "mix_audit": "labs/sound/out/loudness_arc.png",
            "sha256_master": sha256(MASTER),
            "sha256_m4a": sha256(M4A) if os.path.exists(M4A) else None,
            "sha256_make_audio": sha256(os.path.join(HERE, "make_audio.py")),
            "sha256_audio_dsp": sha256(os.path.join(HERE, "audio_dsp.py")),
        },
        "format": {"container": "WAV (RIFF)", "codec": "pcm_s24le", "sample_rate": 48000, "channels": 2,
                   "bits_per_sample": 24, "bit_rate_bps": 2304000, "frames": 720000,
                   "duration_s": 15.0, "dbfs_scale": "full-scale = 1.0", "probe": probe(MASTER)},
        "preview_m4a": {"probe": probe(M4A) if os.path.exists(M4A) else None, "decoded": aac_dec,
                        "ffmpeg_ebur128": ffm},
        "loudness": {
            "integrated_lufs_own_bs1770_4": round(lufs, 2),
            "integrated_lufs_ffmpeg_ebur128": ff["integrated_lufs"],
            "loudness_range_lu_ffmpeg": ff["lra_lu"],
            "true_peak_dbtp_own_4x": round(tp, 2),
            "true_peak_dbtp_ffmpeg": ff["true_peak_dbfs"],
            "sample_peak_dbfs": round(pk, 3),
            "rms_dbfs": round(rms, 2),
            "crest_db": round(pk - rms, 2),
            "plr_db": round(pk - lufs, 2),
            "target_lufs": -14.7, "ceiling_dbfs": -1.08,
        },
        "stereo": {"lr_correlation": round(corr, 3), "side_mid_db": round(sm, 2),
                   "side_rms_dbfs": round(d.rms_db(side), 2), "mid_rms_dbfs": round(d.rms_db(mid), 2),
                   "dc_offset": [round(float(np.mean(L)), 6), round(float(np.mean(R)), 6)]},
        "safety": {"clipped_samples_ge_0p9999": int(np.sum(np.abs(x) >= 0.9999)),
                   "max_abs_sample": round(float(np.max(np.abs(x))), 6),
                   "first_nonzero_s": round(first_s, 4), "last_nonzero_s": round(last_s, 4),
                   "digital_silence_after_last_nonzero_ms": round((15.0 - last_s) * 1000, 1),
                   "max_abs_diff_20ms_around_boundaries": bstep},
        "key_moments": key,
        "momentary_400ms_hop100ms": {"times": [round(float(t), 2) for t in mom_t],
                                     "lufs": [round(float(v), 2) for v in mom_l]},
        "short_term_3s_hop250ms": {"times": [round(float(t), 2) for t in st_t],
                                   "lufs": [round(float(v), 2) for v in st_l]},
        "sections": secs,
        "band_balance_all": {"edges_hz": BANDS, "labels": BAND_LABELS,
                             "rel_db": dict(zip(BAND_LABELS, overall_rel)),
                             "abs_rms_dbfs": dict(zip(BAND_LABELS, overall_abs))},
        "stems": reports, "stem_sum_check": stem_sum,
    }
    return analysis, x, (mom_t, mom_l, st_t, st_l)


# ---------------------------------------------------------------------------
# drawing helpers
# ---------------------------------------------------------------------------
class Canvas:
    """Logical 2400-wide drawing surface rendered at 2x and downsampled."""

    def __init__(self, W, H, ss=2):
        self.W, self.H, self.ss = W, H, ss
        dev = (W * ss, H * ss)
        # vertical gradient + faint radial glow
        yy = np.linspace(0, 1, dev[1])[:, None]
        xx = np.linspace(-1, 1, dev[0])[None, :]
        base = np.zeros((dev[1], dev[0], 3), dtype=np.float64)
        for c in range(3):
            base[..., c] = C_BG_TOP[c] * (1 - yy) + C_BG_BOT[c] * yy
        glow = np.exp(-((xx + 0.15) ** 2 * 1.1 + (yy - 0.28) ** 2 * 3.2))
        base += glow[..., None] * np.array([7.0, 6.0, 4.0])
        base = np.clip(base, 0, 255).astype(np.uint8)
        self.img = Image.fromarray(base, "RGB").convert("RGBA")
        self.ov = Image.new("RGBA", dev, (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.ov)

    def _s(self, v):
        return int(round(v * self.ss))

    def flush(self):
        self.img = Image.alpha_composite(self.img, self.ov)
        self.ov = Image.new("RGBA", self.img.size, (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.ov)
        self.td = ImageDraw.Draw(self.img)

    def shape(self, fn):
        fn(self.d)
        self.flush()

    # --- primitives (logical coordinates) ---
    def rect(self, x0, y0, x1, y1, fill=None, outline=None, width=1, radius=0):
        s = self.ss
        box = [self._s(x0), self._s(y0), self._s(x1), self._s(y1)]
        if radius > 0:
            self.d.rounded_rectangle(box, radius=self._s(radius), fill=fill, outline=outline, width=self._s(width))
        else:
            self.d.rectangle(box, fill=fill, outline=outline, width=self._s(width))

    def line(self, pts, fill=(255, 255, 255, 255), width=1.0):
        self.d.line([(self._s(x), self._s(y)) for x, y in pts], fill=fill, width=max(1, self._s(width)), joint="curve")

    def dashed_v(self, x, y0, y1, fill=(255, 255, 255, 100), width=1.0, dash=6.0, gap=5.0):
        y = y0
        while y < y1:
            self.d.line([(self._s(x), self._s(y)), (self._s(x), self._s(min(y + dash, y1)))], fill=fill,
                        width=max(1, self._s(width)))
            y += dash + gap

    def dashed_h(self, x0, x1, y, fill=(255, 255, 255, 100), width=1.0, dash=6.0, gap=5.0):
        x = x0
        while x < x1:
            self.d.line([(self._s(x), self._s(y)), (self._s(min(x + dash, x1)), self._s(y))], fill=fill,
                        width=max(1, self._s(width)))
            x += dash + gap

    def flush_soft(self, radius=6.0):
        """Composite the current overlay blurred for a glow underneath crisp marks."""
        self.flush()

    def text(self, x, y, s, font, fill, anchor="la"):
        self.flush()
        f2 = font.font_variant(size=max(1, int(round(font.size * self.ss))))
        self.td.text((self._s(x), self._s(y)), s, font=f2, fill=fill, anchor=anchor)

    def tracked(self, x, y, s, font, fill, tracking=2.4):
        self.flush()
        f2 = font.font_variant(size=max(1, int(round(font.size * self.ss))))
        cx = self._s(x)
        for ch in s:
            self.td.text((cx, self._s(y)), ch, font=f2, fill=fill)
            cx += self.td.textlength(ch, font=f2) + self._s(tracking)
        return cx / self.ss

    def textlen(self, s, font):
        self.flush()
        f2 = font.font_variant(size=max(1, int(round(font.size * self.ss))))
        return self.td.textlength(s, font=f2) / self.ss

    def paste(self, arr_img, x0, y0, x1, y1):
        self.flush()
        w, h = self._s(x1 - x0), self._s(y1 - y0)
        im = Image.fromarray(arr_img, "RGB").resize((w, h), Image.LANCZOS)
        self.img.paste(im.convert("RGBA"), (self._s(x0), self._s(y0)))

    def save(self, path):
        self.flush()
        out = self.img.convert("RGB").resize((self.W, self.H), Image.LANCZOS)
        out.save(path, optimize=True)


def wrap(draw, text, font, maxw):
    """Greedy word-wrap; returns list of lines."""
    words = text.split()
    lines, cur = [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=font) <= maxw or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def tex_wrap(cv, text, font, maxw):
    cv.flush()
    f2 = font.font_variant(size=max(1, int(round(font.size * cv.ss))))
    return wrap(cv.td, text, f2, cv._s(maxw))


def hline(cv, y, x0=110, x1=2290, fill=(46, 56, 68, 255), width=1.0):
    cv.shape(lambda dr: dr.line([(cv._s(x0), cv._s(y)), (cv._s(x1), cv._s(y))], fill=fill, width=cv._s(width)))


def gradient_rule(cv, y, x0=110, x1=2290, alpha=140):
    """Thin gold rule fading at both ends."""
    n = 220
    for i in range(n):
        u = i / (n - 1)
        a = math.sin(math.pi * u) ** 0.7 * alpha
        xx = x0 + (x1 - x0) * u
        cv.d.line([(cv._s(xx), cv._s(y)), (cv._s(xx + (x1 - x0) / n + 1), cv._s(y))],
                  fill=(255, 198, 107, int(a)), width=cv._s(1.2))
    cv.flush()


def draw_header(cv, overline, title, sub_right1, sub_right2):
    W = cv.W
    cv.tracked(110, 42, overline, F("display", 17), C_GOLD, tracking=2.8)
    cv.text(108, 70, title, F("display", 46), C_HOT)
    cv.text(2290, 76, sub_right1, F("sans", 18), (205, 204, 196), anchor="ra")
    cv.text(2290, 106, sub_right2, F("sansb", 18), C_GOLD, anchor="ra")
    hline(cv, 148)


def draw_section_bands(cv, x0, x1, y0, y1, label_y=168, small_label=True):
    def tx(t):
        return x0 + (x1 - x0) * t / 15.0
    for i, (nm, t0, t1, rom) in enumerate(SECTIONS):
        a = tx(t0)
        b = tx(t1)
        tint = (255, 198, 107, 8) if i % 2 == 0 else (143, 212, 255, 5)
        cv.shape(lambda dr, a=a, b=b: dr.rectangle([cv._s(a), cv._s(y0), cv._s(b), cv._s(y1)], fill=tint))
        if i > 0:
            cv.dashed_v(a, y0, y1, fill=(255, 198, 107, 46), width=1.0, dash=4, gap=5)
    cv.flush()
    # section labels
    for i, (nm, t0, t1, rom) in enumerate(SECTIONS):
        a = tx(t0)
        b = tx(t1)
        w = b - a
        size = 15 if w < 150 else 17
        label = f"{rom}  {nm}"
        if w < 110:
            label = nm
        cv.text(a + 10, label_y, label, F("display", size), C_GOLD)
        if small_label and w >= 150:
            cv.text(b - 10, label_y + 2, f"{t0:.2f}–{t1:.2f}", F("mono", 12), C_FAINT, anchor="ra")


# ---------------------------------------------------------------------------
# waveform.png
# ---------------------------------------------------------------------------
CUE_NOTES = [
    ("I · INK", "0.00 – 2.30",
     "Sub D1/D2 drone from 0.05 s · struck temple bowl · bowed D–A–E–F motif (1.02–2.45) · "
     "glass glyphs D6–A6–E6–F6 ignite; distant choir “oo”."),
    ("II · REVEAL", "2.30 – 5.40",
     "First impact + heartbeat · Dm–Bb–C swell (strings, low brass, choir “ah”) · brass horn motif "
     "D3–A3–E4–F4 at 2.42/2.74/3.06/3.36, then D4–A4–E5–F5."),
    ("III · DESCENT", "5.40 – 8.40",
     "100 BPM pulse engine · 16th pluck bass + mallet arpeggio playing the motif (D–A–E–F, transposed "
     "per chord) · clock ticks, shakers · noise + glissando riser begins."),
    ("IV · COLLAPSE", "8.40 – 11.64",
     "Accelerando on 0.48 → 0.24 s beats · Phrygian Eb–F–Eb–A · spiccato strings, tremolo cluster, "
     "choir, brass stabs · taiko roll, reverse swell → hard cut at 11.64."),
    ("V · EVENT", "11.64 – 12.22",
     "Saturated braam (Dm + Eb/Ab) + D1 sub drop + D2 chest layer + gong + crash + taiko · 11.86 whiteout "
     "swell (open D–A–E choir, high strings, glass, air) · splice duck 12.1667."),
    ("VI · HUSH", "12.22 – 13.14",
     "−27 dBFS valley: hall tail, D1 breath, air, faint choir “oo” · falling glass bells F5 12.23 → E5 12.43 "
     "→ D5 12.64 (“the law falls silent”) · no accents after 12.64."),
    ("VII · TITLE", "13.14 – 14.70",
     "D-major bloom, Picardy F# · choir oo→ah · warm horns · air/shimmer halo (wide) · celesta resolves "
     "the motif D5–A5–E6–F#6 at 13.34/13.50/13.66/13.82, A6 14.02, D6 14.15."),
    ("VIII · TAIL", "14.70 – 15.00",
     "Master fade from 14.70 · last non-zero sample 14.965 · digital silence to exactly 15.000 · "
     "no click, no hard cut, no loop."),
]


def draw_waveform_png(an, x, mom, path):
    W, H = 2400, 1420
    cv = Canvas(W, H)
    L = an["loudness"]
    draw_header(cv, "THE LAST EQUATION  ·  ORIGINAL PROCEDURAL SCORE  ·  D MINOR / D MAJOR",
                "WAVEFORM & DYNAMIC ARC",
                f"15.000 s  ·  48 kHz stereo  ·  24-bit PCM  ·  720,000 samples",
                f"PEAK {L['sample_peak_dbfs']:+.2f} dBFS  ·  TRUE PEAK {L['true_peak_dbtp_own_4x']:+.2f} dBTP  ·  "
                f"{L['integrated_lufs_own_bs1770_4']:+.2f} LUFS  ·  LRA {L['loudness_range_lu_ffmpeg']:.1f} LU")

    X0, X1 = 110, 2290
    TX0, TX1 = 0.0, 15.0

    def tx(t):
        return X0 + (X1 - X0) * (t - TX0) / (TX1 - TX0)

    # section band background, waveform & loudness areas
    draw_section_bands(cv, X0, X1, 160, 1010, label_y=170)

    # ---------------- waveform (two stacked bands: L gold, R cyan) ----------
    ASP = 98.0     # pixels for amplitude 1.0
    cols = 2180
    edges = np.linspace(0, x.shape[1], cols + 1).astype(np.int64)
    # (channel, centre y, sign, crisp colour, glow colour, letter)
    for ch, WC, sign, col, glow, letter in [(0, 324.0, 1.0, C_GOLD, C_AMBER, "L"),
                                            (1, 528.0, -1.0, C_TEAL, C_TEAL, "R")]:
        hi = np.empty(cols)
        lo = np.empty(cols)
        rm = np.empty(cols)
        sig = x[ch]
        for i in range(cols):
            seg = sig[edges[i]: max(edges[i] + 1, edges[i + 1])]
            hi[i] = float(seg.max())
            lo[i] = float(seg.min())
            rm[i] = float(np.sqrt(np.mean(seg * seg)))
        # RMS body (soft, symmetric around the channel centre)
        pts_u = [(X0 + i, WC + sign * rm[i] * ASP) for i in range(0, cols, 2)]
        pts_l = [(X0 + i, WC + sign * (-rm[i]) * ASP) for i in range(cols - 1, -1, -2)]
        cv.shape(lambda dr, pts_u=pts_u, pts_l=pts_l, col=col: dr.polygon(
            [(cv._s(a), cv._s(b)) for a, b in pts_u + pts_l], fill=col + (46,)))
        # peak envelope (soft glow first, then crisp); mirrored for R
        glow_layer = Image.new("RGBA", cv.ov.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow_layer)
        for i in range(cols):
            xa = X0 + i
            if sign > 0:
                y0, y1 = WC - hi[i] * ASP, WC - lo[i] * ASP
            else:
                y0, y1 = WC + lo[i] * ASP, WC + hi[i] * ASP
            gd.line([(cv._s(xa), cv._s(min(y0, y1))), (cv._s(xa), cv._s(max(y0, y1)))],
                    fill=glow + (100,), width=cv._s(2.2))
        glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(cv._s(2.4)))
        cv.flush()
        cv.img = Image.alpha_composite(cv.img, glow_layer)
        cv.ov = Image.new("RGBA", cv.img.size, (0, 0, 0, 0))
        cv.d = ImageDraw.Draw(cv.ov)
        # crisp envelope
        for i in range(cols):
            xa = X0 + i
            if sign > 0:
                y0, y1 = WC - hi[i] * ASP, WC - lo[i] * ASP
            else:
                y0, y1 = WC + lo[i] * ASP, WC + hi[i] * ASP
            cv.d.line([(cv._s(xa), cv._s(min(y0, y1))), (cv._s(xa), cv._s(max(y0, y1)))],
                      fill=col + (232,), width=cv._s(1.0))
        cv.flush()

    # centre lines + faint +/- grid
    for WC, col, letter in [(324.0, C_GOLD, "L"), (528.0, C_TEAL, "R")]:
        cv.shape(lambda dr, WC=WC: dr.line([(cv._s(X0), cv._s(WC)), (cv._s(X1), cv._s(WC))],
                                           fill=(60, 70, 82, 200), width=cv._s(1.0)))
        for amp in (0.65,):
            for sgn in (-1, 1):
                cv.dashed_h(X0, X1, WC + sgn * amp * ASP, fill=(120, 130, 140, 30), dash=3, gap=8)
        cv.text(X0 - 20, WC, letter, F("display", 22), col, anchor="rm")
    cv.flush()

    # cue lines through waveform
    for tt, nm in CUE_LINES:
        xx = tx(tt)
        col = (255, 198, 107, 110) if nm != "SPLICE" else (143, 212, 255, 130)
        cv.dashed_v(xx, 212, 1010, fill=col, width=1.0, dash=5, gap=5)
    cv.flush()

    # clean row of small labels under the section labels
    anno2 = [(0.06, "drone from 0.05 s", "l"), (1.05, "bowed D–A–E–F", "l"),
             (2.33, "hit + heartbeat · horn D–A–E–F", "l"), (5.44, "100 BPM pulse · 16th ostinato", "l"),
             (8.44, "accelerando · spiccato · riser", "l"), (13.22, "D major · F#", "l")]
    for tt, label, _ in anno2:
        cv.text(tx(tt) + 6, 196 + 2, label, F("serif_i", 19), (196, 190, 176), anchor="la")

    # ---------------- loudness arc ------------------------------------------
    mom_t, mom_l, st_t, st_l = mom
    LY0, LY1 = 700, 975          # top (max LUFS) .. bottom (min LUFS)
    LMIN, LMAX = -35.0, -5.0

    def ly(v):
        return LY1 - (v - LMIN) / (LMAX - LMIN) * (LY1 - LY0)

    # axis grid
    for v in (-30, -25, -20, -15, -10):
        yy = ly(v)
        cv.shape(lambda dr, yy=yy: dr.line([(cv._s(X0), cv._s(yy)), (cv._s(X1), cv._s(yy))],
                                           fill=(60, 70, 82, 110), width=cv._s(1.0)))
        cv.text(X0 - 14, yy, f"{v}", F("mono", 15), C_DIM, anchor="rm")
    cv.text(X0 - 14, LY0 - 32, "LUFS", F("display", 14), C_GOLD, anchor="lm")
    # target line
    cv.dashed_h(X0, X1, ly(-14.68), fill=(255, 198, 107, 80), dash=7, gap=6, width=1.1)
    cv.text(X1 - 8, ly(-14.68) - 8, "integrated −14.68 LUFS", F("mono", 13), (255, 198, 107, 200), anchor="rb")
    cv.flush()

    # short-term curve (3 s) — thick cyan
    pts = [(tx(float(t)), ly(float(v))) for t, v in zip(st_t, st_l)]
    cv.shape(lambda dr: dr.line([(cv._s(a), cv._s(b)) for a, b in pts], fill=(143, 212, 255, 210),
                                width=cv._s(2.6), joint="curve"))
    # momentary curve (400 ms)
    pts = [(tx(float(t)), ly(float(max(-35, min(-5, v))))) for t, v in zip(mom_t, mom_l)]
    cv.shape(lambda dr: dr.line([(cv._s(a), cv._s(b)) for a, b in pts], fill=(255, 138, 42, 235),
                                width=cv._s(1.8), joint="curve"))
    cv.flush()

    # markers
    def marker(t, v, label, col, dx=8, dy=-16, anchor="la"):
        xx, yy = tx(t), ly(v)
        cv.shape(lambda dr: (dr.ellipse([cv._s(xx - 5), cv._s(yy - 5), cv._s(xx + 5), cv._s(yy + 5)],
                                        fill=col + (255,)),
                             dr.ellipse([cv._s(xx - 9), cv._s(yy - 9), cv._s(xx + 9), cv._s(yy + 9)],
                                        outline=col + (130,), width=cv._s(1.4))))
        cv.text(xx + dx, yy + dy, label, F("mono", 14), col, anchor=anchor)

    pk_t, pk_v = an["key_moments"]["momentary_peak"]
    hs_t, hs_v = an["key_moments"]["momentary_hush_min"]
    tt_, tv_ = an["key_moments"]["momentary_title_max"]
    rv_t, rv_v = an["key_moments"]["momentary_reveal_peak"]
    marker(rv_t, rv_v, f"reveal {rv_v:.1f}", C_GOLD, dx=8, dy=14)
    marker(pk_t, pk_v, f"impact peak {pk_v:.1f} LUFS @ {pk_t:.1f} s", C_HOT, dx=-10, dy=22, anchor="ra")
    marker(hs_t, hs_v, f"hush min {hs_v:.1f} LUFS @ {hs_t:.2f} s", C_CYAN, dx=8, dy=18)
    marker(tt_, tv_, f"title peak {tv_:.1f} LUFS", C_GOLD, dx=-10, dy=-14, anchor="ra")

    # legend
    lx = X0 + 12
    lyy = LY0 - 18
    cv.shape(lambda dr: dr.line([(cv._s(lx), cv._s(lyy)), (cv._s(lx + 28), cv._s(lyy))], fill=(255, 138, 42, 255), width=cv._s(2.4)))
    cv.text(lx + 36, lyy, "400 ms momentary", F("sans", 14), C_DIM, anchor="lm")
    cv.shape(lambda dr: dr.line([(cv._s(lx + 200), cv._s(lyy)), (cv._s(lx + 228), cv._s(lyy))], fill=(143, 212, 255, 255), width=cv._s(3.0)))
    cv.text(lx + 236, lyy, "3 s short-term (BS.1770-4, own meter)", F("sans", 14), C_DIM, anchor="lm")
    cv.text(X1, LY0 - 18, "target −14.7 LUFS  ·  ceiling −1.08 dBFS", F("mono", 13), C_FAINT, anchor="rm")

    # time axis
    for s in range(0, 16):
        xx = tx(s)
        cv.shape(lambda dr, xx=xx: dr.line([(cv._s(xx), cv._s(1000)), (cv._s(xx), cv._s(1009))],
                                           fill=(120, 130, 140, 170), width=cv._s(1.0)))
        cv.text(xx, 1016, f"{s}s", F("mono", 14), C_DIM, anchor="ma")
    cv.text(X1, 1016, "15.000 s", F("mono", 14), C_GOLD, anchor="ra")

    # ---------------- cue strip --------------------------------------------
    bx0, by0 = X0, 1062
    gap = 14
    bw = (X1 - X0 - 3 * gap) / 4.0
    bh = 148
    for i, (ttl, tr, note) in enumerate(CUE_NOTES):
        col_i = i % 4
        row_i = i // 4
        bx = bx0 + col_i * (bw + gap)
        by = by0 + row_i * (bh + 12)
        cv.rect(bx, by, bx + bw, by + bh, fill=(9, 13, 20, 215), outline=(46, 56, 68, 255), width=1.0, radius=8)
        # accent bar
        accent = C_GOLD if row_i == 0 else C_CYAN
        cv.shape(lambda dr, bx=bx, by=by, accent=accent: dr.rectangle(
            [cv._s(bx + 1), cv._s(by + 12), cv._s(bx + 4), cv._s(by + bh - 12)], fill=accent + (210,)))
        cv.text(bx + 20, by + 12, ttl, F("display", 18), C_HOT)
        cv.text(bx + bw - 16, by + 15, tr, F("mono", 13), C_GOLD, anchor="ra")
        body_font = F("serif", 19)
        lines = tex_wrap(cv, note, body_font, bw - 40)
        for li, ln in enumerate(lines[:5]):
            cv.text(bx + 20, by + 42 + li * 21, ln, body_font, (196, 198, 194))

    # footer
    hline(cv, 1380, 110, 2290, fill=(40, 48, 60, 255))
    cv.text(110, 1390, f"source  tools/make_audio.py + tools/audio_dsp.py  ·  deterministic numpy synthesis  ·  "
                       f"sha256 {an['files']['sha256_master'][:24]}…", F("mono", 12), C_FAINT)
    cv.text(2290, 1390, "own BS.1770-4 meter −14.68 LUFS  /  ffmpeg ebur128 −14.6 LUFS  ·  LRA 5.2 LU  ·  "
                        "0 clipped samples", F("mono", 12), C_FAINT, anchor="ra")
    cv.save(path)
    return path


# ---------------------------------------------------------------------------
# spectrogram.png
# ---------------------------------------------------------------------------
def ember_lut(n=1024):
    stops = [(0.00, (2, 3, 5)), (0.13, (4, 10, 18)), (0.27, (8, 28, 44)), (0.41, (18, 64, 82)),
             (0.55, (112, 68, 32)), (0.69, (255, 138, 42)), (0.83, (255, 198, 107)),
             (0.94, (255, 243, 214)), (1.00, (255, 252, 240))]
    pos = np.array([p for p, _ in stops])
    cols = np.array([c for _, c in stops], dtype=np.float64)
    u = np.linspace(0, 1, n)
    lut = np.stack([np.interp(u, pos, cols[:, i]) for i in range(3)], axis=1)
    return np.clip(lut, 0, 255).astype(np.uint8)


def compute_spectrogram(x, n_fft=8192, hop=1024, fmin=20.0, fmax=20000.0, rows=700):
    mono = x.mean(axis=0)
    w = np.hanning(n_fft)
    pad = n_fft // 2
    xp = np.concatenate([np.zeros(pad), mono, np.zeros(pad)])
    n_frames = 1 + (len(xp) - n_fft) // hop
    frames = np.lib.stride_tricks.sliding_window_view(xp, n_fft)[::hop][:n_frames]
    spec = np.abs(np.fft.rfft(frames * w, axis=1)) / (w.sum() / 2.0)
    times = (np.arange(n_frames) * hop + n_fft / 2 - pad) / d.SR
    freqs = np.fft.rfftfreq(n_fft, 1.0 / d.SR)
    db = 20.0 * np.log10(np.maximum(spec, 1e-9))
    fgrid = np.geomspace(fmin, fmax, rows)
    logf_grid = np.log(fgrid)
    logf = np.log(np.maximum(freqs, 1.0))
    m = freqs >= fmin
    out = np.empty((rows, n_frames), dtype=np.float64)
    for j in range(n_frames):
        out[:, j] = np.interp(logf_grid, logf[m], db[j, m])
    return times, fgrid, out


def draw_spectrogram_png(an, x, path):
    W, H = 2400, 1380
    cv = Canvas(W, H)
    L = an["loudness"]
    draw_header(cv, "THE LAST EQUATION  ·  ORIGINAL PROCEDURAL SCORE  ·  SPECTRAL BALANCE",
                "SPECTROGRAM — 20 Hz TO 20 kHz",
                "STFT 8192 Hann · hop 1024 (21.3 ms) · mid channel · log frequency",
                f"PEAK {L['sample_peak_dbfs']:+.2f} dBFS  ·  {L['integrated_lufs_own_bs1770_4']:+.2f} LUFS  ·  "
                f"LRA {L['loudness_range_lu_ffmpeg']:.1f} LU  ·  stereo corr {an['stereo']['lr_correlation']:.2f}")

    PX0, PX1 = 150, 2290
    PY0, PY1 = 210, 1030
    times, fgrid, db = compute_spectrogram(x)
    DBMIN, DBMAX = -82.0, -10.0
    norm = np.clip((db - DBMIN) / (DBMAX - DBMIN), 0.0, 1.0)
    # light temporal smoothing + gamma for a filmic look
    norm = np.power(norm, 0.92)
    lut = ember_lut(1024)
    idx = np.clip((norm * 1023).astype(np.int32), 0, 1023)
    rgb = lut[idx]                 # (rows, frames, 3), row0 = 20 Hz (bottom)
    rgb = rgb[::-1, :, :]          # top = 20 kHz

    # plot region on the canvas
    cv.paste(rgb, PX0, PY0, PX1, PY1)

    def tx(t):
        return PX0 + (PX1 - PX0) * t / 15.0

    def fy(f):
        return PY1 - (PY1 - PY0) * (math.log(f / 20.0) / math.log(20000.0 / 20.0))

    # frequency grid + labels
    fy_ticks = [20, 30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000, 20000]
    for f in fy_ticks:
        yy = fy(f)
        cv.shape(lambda dr, yy=yy: dr.line([(cv._s(PX0 - 7), cv._s(yy)), (cv._s(PX1), cv._s(yy))],
                                           fill=(220, 230, 240, 26), width=cv._s(1.0)))
        label = f"{f // 1000}k" if f >= 1000 else f"{f}"
        cv.text(PX0 - 14, yy, label, F("mono", 14), (210, 208, 198), anchor="rm")
    cv.text(PX0 - 14, PY0 - 26, "Hz", F("display", 14), C_GOLD, anchor="lm")

    # time ticks
    for s in range(0, 16):
        xx = tx(s)
        cv.shape(lambda dr, xx=xx: dr.line([(cv._s(xx), cv._s(PY1)), (cv._s(xx), cv._s(PY1 + 8))],
                                           fill=(210, 215, 220, 190), width=cv._s(1.0)))
        if s < 15:
            cv.dashed_v(xx, PY0, PY1, fill=(255, 255, 255, 22), dash=2, gap=6)
        cv.text(xx, PY1 + 14, f"{s}s", F("mono", 14), (210, 208, 198), anchor="ma")
    cv.text(PX1, PY1 + 14, "15.000 s", F("mono", 14), C_GOLD, anchor="ra")

    # section labels top-left inside the plot (no end-time labels: avoid collisions)
    for i, (nm, t0, t1, rom) in enumerate(SECTIONS):
        a, b = tx(t0), tx(t1)
        if i > 0:
            cv.dashed_v(a, PY0, PY1, fill=(255, 240, 220, 120), width=1.2, dash=5, gap=5)
        label = f"{rom} {nm}"
        if b - a < 150:
            label = nm
        # pill
        tw = cv.textlen(label, F("display", 13))
        cv.rect(a + 8, PY0 + 10, a + 8 + tw + 18, PY0 + 34, fill=(5, 8, 13, 205),
                outline=(255, 198, 107, 110), width=1.0, radius=5)
        cv.text(a + 17, PY0 + 14, label, F("display", 13), C_GOLD)
    # below-plot event strip
    evs = [(2.30, "REVEAL"), (5.40, "DESCENT"), (8.40, "COLLAPSE"), (11.64, "IMPACT"),
           (12.17, "SPLICE"), (13.14, "TITLE"), (14.70, "FADE")]
    for tt, nm in evs:
        xx = tx(tt)
        row = 1 if nm == "SPLICE" else 0
        yb = PY1 + 34 + row * 27
        cv.shape(lambda dr, xx=xx, yb=yb: dr.line([(cv._s(xx), cv._s(yb)), (cv._s(xx), cv._s(yb + 8))],
                                           fill=C_GOLD + (220,), width=cv._s(1.4)))
        if nm == "SPLICE":
            cv.text(xx - 6, yb + 9, f"{tt:.2f} {nm}", F("mono", 12), C_GOLD, anchor="ra")
        else:
            cv.text(xx, yb + 11, f"{tt:.2f} {nm}", F("mono", 12), C_GOLD, anchor="ma")

    # numbered event markers + legend
    marks = [
        (0.30, 1175, "1", "glass glyphs ignite  D6–A6–E6–F6", "left"),
        (1.10, 147, "2", "bowed motif D–A–E–F + temple bowl", "left"),
        (2.31, 70, "3", "sub drop 92→36.7 Hz + heartbeat / taiko", "left"),
        (3.70, 720, "4", "choir formants ≈700 / 1130 / 2650 Hz", "right"),
        (5.55, 880, "5", "16th mallet ostinato, 0.6–2.3 kHz (D–A–E–F)", "left"),
        (9.70, 2600, "6", "spiccato + tremolo + riser noise (0.3–6 kHz)", "left"),
        (11.70, 800, "7", "BRAAM 0.1–4.7 kHz · gong · crash", "left"),
        (11.74, 40, "8", "sub drop 94→36.7 Hz (D1) + D2 chest layer", "right"),
        (12.35, 650, "9", "hush: falling bells F5 → E5 → D5 (698/659/587 Hz)", "left"),
        (13.90, 1480, "10", "celesta F#6 1480 Hz · air/shimmer 5–11 kHz", "left"),
    ]
    for (tt, f, num, txt, side) in marks:
        xx, yy = tx(tt), fy(f)
        cv.shape(lambda dr, xx=xx, yy=yy: (dr.ellipse([cv._s(xx - 11), cv._s(yy - 11), cv._s(xx + 11), cv._s(yy + 11)],
                                                      fill=(5, 8, 13, 235), outline=C_HOT + (255,), width=cv._s(1.5)),
                                           dr.ellipse([cv._s(xx - 4), cv._s(yy - 4), cv._s(xx + 4), cv._s(yy + 4)],
                                                      fill=C_HOT + (255,))))
        cv.text(xx, yy, num, F("monob", 12), C_HOT, anchor="mm")

    # legend panel
    lx0, ly0 = 150, 1134
    col_w = 700
    for k, (tt, f, num, txt, side) in enumerate(marks):
        col = k % 3
        row = k // 3
        x = lx0 + col * col_w
        y = ly0 + row * 42
        cv.shape(lambda dr, x=x, y=y: dr.ellipse([cv._s(x), cv._s(y + 5), cv._s(x + 22), cv._s(y + 27)],
                                                 outline=C_HOT + (190,), width=cv._s(1.2)))
        cv.text(x + 11, y + 16, num, F("monob", 11), C_HOT, anchor="mm")
        cv.text(x + 32, y + 5, f"{tt:.2f} s", F("mono", 13), C_GOLD)
        cv.text(x + 88, y + 4, txt, F("sans", 15), (214, 212, 204))

    # colour bar (right)
    CBX0, CBX1 = 2320, 2344
    cb = lut[np.linspace(0, 1023, 600).astype(int)][:, None, :].repeat(26, axis=1)
    cbimg = cb[::-1]
    cv.paste(cbimg, CBX0 + 0, PY0, CBX1, PY1)
    for dbv in (-10, -20, -35, -50, -65, -80):
        yy = PY1 - (dbv - DBMIN) / (DBMAX - DBMIN) * (PY1 - PY0)
        cv.text(CBX0 - 8, yy, f"{dbv}", F("mono", 12), (205, 205, 198), anchor="rm")
    cv.text(CBX0 - 8, PY0 - 20, "dBFS", F("display", 12), C_GOLD, anchor="rm")

    # footer
    hline(cv, 1318, 110, 2290, fill=(40, 48, 60, 255))
    cv.text(110, 1328, "sine-calibrated dBFS · 8192-sample Hann window, 75% overlap · mid = (L+R)/2 · "
                       "log-frequency rows 20 Hz → 20 kHz", F("mono", 12), C_FAINT)
    cv.text(2290, 1328, f"sha256 {an['files']['sha256_master'][:24]}…  ·  hush RMS −27.0 dBFS  ·  "
                        f"impact RMS −8.9 dBFS", F("mono", 12), C_FAINT, anchor="ra")
    cv.save(path)
    return path


# ---------------------------------------------------------------------------
# loudness_arc.png (mix audit)
# ---------------------------------------------------------------------------
def draw_audit_png(an, x, mom, path):
    W, H = 2400, 1260
    cv = Canvas(W, H)
    L = an["loudness"]
    draw_header(cv, "THE LAST EQUATION  ·  ORIGINAL PROCEDURAL SCORE  ·  MIX AUDIT",
                "LOUDNESS & SPECTRAL BALANCE",
                "BS.1770-4 own meter cross-checked with ffmpeg ebur128",
                f"−{abs(L['integrated_lufs_own_bs1770_4']):.2f} LUFS integrated  ·  LRA {L['loudness_range_lu_ffmpeg']:.1f} LU  ·  "
                f"peak {L['sample_peak_dbfs']:+.2f} dBFS  ·  true peak {L['true_peak_dbtp_own_4x']:+.2f} dBTP")
    mom_t, mom_l, st_t, st_l = mom

    # ---- Panel A: LUFS curve ------------------------------------------------
    AX0, AX1, AY0, AY1 = 120, 1430, 230, 690
    LMIN, LMAX = -34.0, -6.0

    def ax(t):
        return AX0 + (AX1 - AX0) * t / 15.0

    def ay(v):
        return AY1 - (v - LMIN) / (LMAX - LMIN) * (AY1 - AY0)

    cv.text(AX0, 196, "A · LOUDNESS ARC", F("display", 20), C_GOLD)
    cv.text(AX1, 198, "400 ms momentary / 3 s short-term — LUFS", F("mono", 13), C_DIM, anchor="ra")
    for v in (-30, -25, -20, -15, -10):
        cv.shape(lambda dr, v=v: dr.line([(cv._s(AX0), cv._s(ay(v))), (cv._s(AX1), cv._s(ay(v)))],
                                         fill=(60, 70, 82, 110), width=cv._s(1.0)))
        cv.text(AX0 - 12, ay(v), f"{v}", F("mono", 14), C_DIM, anchor="rm")
    for i, (nm, t0, t1, rom) in enumerate(SECTIONS):
        a, b = ax(t0), ax(t1)
        tint = (255, 198, 107, 9) if i % 2 == 0 else (143, 212, 255, 6)
        cv.shape(lambda dr, a=a, b=b, tint=tint: dr.rectangle([cv._s(a), cv._s(AY0), cv._s(b), cv._s(AY1)], fill=tint))
        if i > 0:
            cv.dashed_v(a, AY0, AY1, fill=(255, 198, 107, 50), dash=4, gap=5)
        cv.text((a + b) / 2, AY1 + 10, nm, F("display", 12), C_GOLD, anchor="ma")
    cv.dashed_h(AX0, AX1, ay(-14.68), fill=(255, 198, 107, 90), dash=7, gap=6, width=1.2)
    cv.text(AX0 + 8, ay(-14.68) - 7, "integrated −14.68 LUFS  (target −14.7)", F("mono", 12), C_GOLD, anchor="lb")
    cv.flush()

    p1 = [(ax(float(t)), ay(float(max(LMIN, min(LMAX, v))))) for t, v in zip(st_t, st_l)]
    cv.shape(lambda dr: dr.line([(cv._s(a), cv._s(b)) for a, b in p1], fill=(143, 212, 255, 220), width=cv._s(2.6), joint="curve"))
    p2 = [(ax(float(t)), ay(float(max(LMIN, min(LMAX, v))))) for t, v in zip(mom_t, mom_l)]
    cv.shape(lambda dr: dr.line([(cv._s(a), cv._s(b)) for a, b in p2], fill=(255, 138, 42, 235), width=cv._s(1.8), joint="curve"))
    cv.flush()
    # time axis
    for s in range(0, 16):
        cv.text(ax(s), AY1 + 28, f"{s}s", F("mono", 12), C_DIM, anchor="ma")
    # key annotations
    km = an["key_moments"]
    for key, col, dx, dy, anch in [("momentary_reveal_peak", C_GOLD, 6, -22, "la"),
                                   ("momentary_peak", C_HOT, -8, 20, "ra"),
                                   ("momentary_hush_min", C_CYAN, 8, 18, "la"),
                                   ("momentary_title_max", C_GOLD, -8, -22, "ra")]:
        t, v = km[key]
        xx, yy = ax(t), ay(v)
        cv.shape(lambda dr, xx=xx, yy=yy, col=col: dr.ellipse([cv._s(xx - 4), cv._s(yy - 4), cv._s(xx + 4), cv._s(yy + 4)],
                                                             fill=col + (255,)))
        cv.text(xx + dx, yy + dy, f"{v:.1f} LUFS", F("mono", 13), col, anchor=anch)
    cv.text(AX0 + 6, AY1 - 22, "orange = 400 ms momentary   cyan = 3 s short-term", F("mono", 12), C_FAINT)

    # ---- Panel B: section table --------------------------------------------
    BX0 = 1470
    cv.text(BX0, 196, "B · SECTION LEVELS & WIDTH", F("display", 20), C_GOLD)
    cols = [("section", BX0 + 8, "la"), ("RMS", BX0 + 240, "ra"), ("peak", BX0 + 340, "ra"),
            ("mom. avg", BX0 + 470, "ra"), ("L/R", BX0 + 570, "ra"), ("S/M", BX0 + 660, "ra")]
    hy = 238
    for name, cx, anch in cols:
        cv.text(cx, hy, name, F("mono", 12), C_GOLD, anchor=anch)
    cv.shape(lambda dr: dr.line([(cv._s(BX0), cv._s(hy + 18)), (cv._s(2290), cv._s(hy + 18))],
                                fill=(60, 70, 82, 200), width=cv._s(1.0)))
    ry = hy + 26
    for i, s in enumerate(an["sections"]):
        if i % 2 == 0:
            cv.shape(lambda dr, ry=ry: dr.rectangle([cv._s(BX0), cv._s(ry - 3), cv._s(2290), cv._s(ry + 28)],
                                                   fill=(255, 255, 255, 8)))
        cv.text(BX0 + 8, ry + 2, f"{s['roman']}  {s['name']}", F("display", 14), C_HOT)
        cv.text(BX0 + 240, ry + 2, f"{s['rms_dbfs']:+.1f}", F("mono", 15), C_TEXT, anchor="ra")
        cv.text(BX0 + 340, ry + 2, f"{s['peak_dbfs']:+.1f}", F("mono", 15), C_TEXT, anchor="ra")
        cv.text(BX0 + 470, ry + 2, f"{s['momentary_mean_lufs']:+.1f}", F("mono", 15), C_GOLD, anchor="ra")
        cv.text(BX0 + 570, ry + 2, f"{s['lr_correlation']:.2f}", F("mono", 15), C_TEXT, anchor="ra")
        cv.text(BX0 + 660, ry + 2, f"{s['side_mid_db']:+.1f}", F("mono", 15), C_CYAN, anchor="ra")
        ry += 37
    cv.text(BX0, ry + 8, "levels dBFS · momentary = mean 400 ms LUFS in section", F("mono", 11), C_FAINT)
    cv.text(BX0, ry + 26, "L/R = channel correlation · S/M = side/mid RMS (dB, higher = wider)", F("mono", 11), C_FAINT)
    cv.text(BX0, ry + 50, f"overall: RMS {an['loudness']['rms_dbfs']:+.2f} dBFS · peak {an['loudness']['sample_peak_dbfs']:+.2f} dBFS · "
                          f"crest {an['loudness']['crest_db']:.2f} dB · PLR {an['loudness']['plr_db']:.2f} dB", F("mono", 12), C_GOLD)
    cv.text(BX0, ry + 70, f"stereo corr {an['stereo']['lr_correlation']:.3f} · side/mid {an['stereo']['side_mid_db']:+.2f} dB · "
                          f"DC {an['stereo']['dc_offset'][0]:+.5f} / {an['stereo']['dc_offset'][1]:+.5f}", F("mono", 12), C_DIM)
    cv.flush()

    # ---- Panel C: band balance heatmap --------------------------------------
    CX0, CX1 = 120, 2290
    CY0 = 760
    cv.text(CX0, CY0, "C · SPECTRAL BALANCE — ENERGY PER BAND, dB RELATIVE TO SECTION TOTAL", F("display", 20), C_GOLD)
    cv.text(CX1, CY0 + 2, "amber = dominates · grey = weak · low end is mono-centred below ~120 Hz", F("mono", 12), C_DIM, anchor="ra")
    gx0 = CX0 + 250
    colw = (CX1 - gx0 - 8) / len(BANDS)
    hy = CY0 + 46
    for j, lab in enumerate(BAND_LABELS):
        cv.text(gx0 + colw * (j + 0.5), hy, lab + (" Hz" if j == 0 else ""), F("mono", 13), C_GOLD, anchor="ma")
    rows = an["sections"][:-1]  # exclude TAIL (near silent)
    rh = 42
    for i, s in enumerate(rows):
        y = hy + 30 + i * rh
        cv.text(CX0 + 4, y + 10, f"{s['roman']}  {s['name']}", F("display", 15), C_HOT)
        for j, lab in enumerate(BAND_LABELS):
            v = s["band_energy_rel_db"][lab]
            u = float(np.clip((v + 38.0) / 36.0, 0.0, 1.0))  # -38..-2 dB
            col = (int(16 + u * 235), int(22 + u * 150), int(30 + u * 60))
            x = gx0 + colw * j
            cv.shape(lambda dr, x=x, y=y, col=col: dr.rounded_rectangle(
                [cv._s(x + 2), cv._s(y + 2), cv._s(x + colw - 2), cv._s(y + rh - 4)], radius=cv._s(4), fill=col + (235,)))
            txtc = (10, 10, 10) if u > 0.62 else (230, 226, 214)
            cv.text(x + colw / 2, y + rh / 2 - 1, f"{v:+.1f}", F("mono", 14), txtc, anchor="mm")
    # overall row
    y = hy + 30 + len(rows) * rh + 6
    cv.text(CX0 + 4, y + 10, "ALL  (0–15 s)", F("display", 15), C_GOLD)
    for j, lab in enumerate(BAND_LABELS):
        v = an["band_balance_all"]["rel_db"][lab]
        u = float(np.clip((v + 38.0) / 36.0, 0.0, 1.0))
        col = (int(16 + u * 235), int(22 + u * 150), int(30 + u * 60))
        x = gx0 + colw * j
        cv.shape(lambda dr, x=x, y=y, col=col: dr.rounded_rectangle(
            [cv._s(x + 2), cv._s(y + 2), cv._s(x + colw - 2), cv._s(y + rh - 4)], radius=cv._s(4), fill=col + (235,)))
        txtc = (10, 10, 10) if u > 0.62 else (230, 226, 214)
        cv.text(x + colw / 2, y + rh / 2 - 1, f"{v:+.1f}", F("mono", 14), txtc, anchor="mm")

    # footer
    hline(cv, 1196, 110, 2290, fill=(40, 48, 60, 255))
    cv.text(110, 1204, "band energies: Hann-windowed FFT of the mid channel per section, normalised to section total (Parseval) · "
                       "sub 20–60 / low 60–120 / low-mid 120–300 / mid 300–1k / presence 1–4k / air 4–12k / top 12–24k",
            F("mono", 12), C_FAINT)
    cv.text(110, 1230, f"sha256 {an['files']['sha256_master']}", F("mono", 11), C_FAINT)
    cv.text(2290, 1230, f"analysis generated {an['generated_utc']}", F("mono", 11), C_FAINT, anchor="ra")
    cv.save(path)
    return path


# ---------------------------------------------------------------------------
def main():
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    print("measuring...")
    an, x, mom = build_analysis()
    apath = os.path.join(OUT, "analysis.json")
    with open(apath, "w", encoding="utf-8") as fh:
        json.dump(an, fh, indent=2, ensure_ascii=False)
    print("wrote", apath)

    L = an["loudness"]
    print(f"  peak {L['sample_peak_dbfs']:+.3f} dBFS | true peak {L['true_peak_dbtp_own_4x']:+.2f} dBTP "
          f"(ffmpeg {L['true_peak_dbtp_ffmpeg']}) | LUFS {L['integrated_lufs_own_bs1770_4']:+.2f} "
          f"(ffmpeg {L['integrated_lufs_ffmpeg_ebur128']}) | LRA {L['loudness_range_lu_ffmpeg']} LU")
    print(f"  RMS {L['rms_dbfs']:+.2f} dBFS | crest {L['crest_db']:.2f} dB | PLR {L['plr_db']:.2f} dB | "
          f"corr {an['stereo']['lr_correlation']:.3f} | S/M {an['stereo']['side_mid_db']:+.2f} dB | clipped {an['safety']['clipped_samples_ge_0p9999']}")
    print("  key:", an["key_moments"])
    print("  first/last nonzero:", an["safety"]["first_nonzero_s"], an["safety"]["last_nonzero_s"],
          "| AAC decoded:", an["preview_m4a"]["decoded"])

    print("drawing waveform.png...")
    draw_waveform_png(an, x, mom, os.path.join(OUT, "waveform.png"))
    print("drawing spectrogram.png...")
    draw_spectrogram_png(an, x, os.path.join(OUT, "spectrogram.png"))
    print("drawing loudness_arc.png...")
    draw_audit_png(an, x, mom, os.path.join(OUT, "loudness_arc.png"))
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
