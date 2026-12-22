#!/usr/bin/env python3
"""THE LAST EQUATION — original procedural soundtrack (15.000 s, 48 kHz stereo).

Composed and synthesised entirely in code (numpy only): no samples, no loops,
no stock audio.  Deterministic (fixed seeds, fixed sample count).

Music in one paragraph
----------------------
D minor / D Phrygian, 100 BPM on the descent, accelerating to a 300+ BPM
collapse.  A recurring four-note "Equation" motif  D-A-E-F  (two stacked
perfect fifths and a semitone that refuses to close) is stated by low bowed
strings in the dark, answered by horn-like brass at the REVEAL, hammered as a
transposing 16th-note ostinato through DESCENT and COLLAPSE, and finally
resolved into D major  D-A-E-F#  on a glass celesta over a warm, luminous
choir/strings bloom at the title — the Picardy third as the last law, solved.
Under it: a D1/D2 sub drone, deep heartbeat / taiko pulse, accelerating clock
ticks and shear risers, a huge saturated low-brass braam + sub drop + gong at
11.64 s, a genuinely quiet hush with three falling glass bells (F-E-D:
"the law falls silent"), then the D-major bloom and a clean tail to true zero.

Cue grid (locked to picture, art department frame-accurate timeline)
--------------------------------------------------------------------
  0.00  INK       sub + temple bowl + bow + igniting glass glyphs (from 0.05)
  2.30  REVEAL    first impact + heartbeat, Dm / Bb / C swell, brass motif
  5.40  DESCENT   pulse engine (100 BPM), 16th mallet ostinato, ticking
  8.40  COLLAPSE  accelerando, Phrygian Eb / F / A sequence, spiccato, riser
 11.64  EVENT     braam + sub drop + gong + crash + taiko (hard onset)
 11.86  WHITEOUT  open D-A-E choir / high strings / glass / air swell
 12.1667 SPLICE   hard duck of the whole EVENT return (dry + hall + room)
 12.22  HUSH      lonely falling glass bells F5-E5-D5 at 12.23/12.43/12.64;
                  then pure afterglow (no accents) to 13.14
 13.14  TITLE     title starts fading in; D-major bloom (Picardy F#) arrives
 13.30  BLOOM     strings/choir/sub at strength; resolved motif on celesta:
                  D5 13.34, A5 13.50, E6 13.66, F#6 13.82 (tagline fully in),
                  A6 14.02, D6 14.15
 14.70  FADE      master fade; last non-zero sample 14.965; silent to 15.000

Run (bundled Python has numpy):
  C:/Users/王/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe \
      singularity/tools/make_audio.py
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import audio_dsp as d
from audio_dsp import (SR, TWO_PI, add_mono, add_stereo, amp_from_db, db_from_amp,
                       duck_curve, fade_edges, fft_convolve, g_band, g_bump,
                       g_hp, g_lp, g_mul, g_shelf, g_strings_body, g_brass_body,
                       g_choir_formant, lufs_integrated, make_hall_ir, make_room_ir,
                       n_of, norm_peak, pan_gains, peak_db, pingpong, reverb_stereo,
                       rms_db, saw_osc, shaped_noise, short_term_loudness,
                       smooth_env, smoothstep, soft_sat, spectral_shape,
                       true_peak_db, vib_freq, write_wav24, write_wav_f32)

# ----------------------------------------------------------------------------
# global constants
# ----------------------------------------------------------------------------
DUR = 15.0
N = n_of(DUR)
T = np.arange(N, dtype=np.float64) / SR

T_REVEAL = 2.30
T_DESCENT = 5.40
T_COLLAPSE = 8.40
T_IMPACT = 11.64
T_HUSH = 12.05
T_BLOOM = 13.25
T_FADE = 14.70
T_ZERO = 14.97

DESCENT_BEATS = [5.40, 6.00, 6.60, 7.20, 7.80, 8.40]
COLLAPSE_BEATS = [8.40, 8.88, 9.36, 9.80, 10.20, 10.56, 10.88, 11.16, 11.40]
DESCENT_CHORDS = ["Dm", "Dm", "Bb", "Bb", "C"]          # 5 beats 5.4 .. 8.4
COLLAPSE_CHORDS = ["Dm", "Dm", "Eb", "Eb", "F", "F", "Eb", "A", "A"]
HEARTBEATS = [2.56, 3.62, 4.68]
KICK_TIMES = DESCENT_BEATS[:-1] + COLLAPSE_BEATS        # 5.4 .. 11.4

# pitches used as sub / heartbeat notes for the chord map
CHORDS = {
    "Dm": dict(sub=("D1", "D2"), bass=("D2", "A2"),
               arp=("D4", "A4", "E5", "F5"),
               strings=("D2", "A2", "D3", "F3", "A3", "D4"),
               choir=("D4", "F4", "A4", "D5"),
               spicc=("D3", "A3", "D4", "F4")),
    "Bb": dict(sub=("Bb1", "Bb2"), bass=("Bb2", "F2"),
               arp=("Bb3", "F4", "C5", "D5"),
               strings=("Bb2", "F3", "Bb3", "D4", "F4", "A4"),
               choir=("Bb3", "F4", "A4", "D5"),
               spicc=("Bb2", "F3", "Bb3", "D4")),
    "C": dict(sub=("C1", "C2"), bass=("C2", "G2"),
              arp=("C4", "G4", "D5", "E5"),
              strings=("C2", "G2", "C3", "E3", "G3", "C4", "E4"),
              choir=("C4", "G4", "C5", "E5"),
              spicc=("C3", "G3", "C4", "E4")),
    "Eb": dict(sub=("Eb1", "Eb2"), bass=("Eb2", "Bb2"),
               arp=("Eb4", "Bb4", "F5", "G5"),
               strings=("Eb2", "Bb2", "Eb3", "G3", "Bb3", "Eb4"),
               choir=("Eb4", "G4", "Bb4", "Eb5"),
               spicc=("Eb3", "Bb3", "Eb4", "G4")),
    "F": dict(sub=("F1", "F2"), bass=("F2", "C3"),
              arp=("F4", "C5", "G5", "A5"),
              strings=("F2", "C3", "F3", "A3", "C4", "F4", "A4"),
              choir=("F4", "A4", "C5", "G5"),
              spicc=("F3", "C4", "F4", "A4")),
    "A": dict(sub=("A1", "A2"), bass=("A2", "E2"),
              arp=("A3", "E4", "B4", "C5"),
              strings=("A2", "E3", "A3", "C4", "E4", "A4"),
              choir=("A3", "C4", "E4", "A4"),
              spicc=("A3", "E4", "A4", "C5")),
}

BUS_NAMES = ["sub", "strings", "brass_choir", "glass", "perc", "ostinato", "riser", "impact", "bloom"]
B = {k: np.zeros((2, N), dtype=np.float64) for k in BUS_NAMES}

_SEMI = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6,
         "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}


def hz(name: str) -> float:
    """Equal-tempered pitch name -> Hz (A4 = 440)."""
    i = 1 if len(name) > 2 and name[1] in "#b" else 1
    if len(name) > 2 and name[1] in "#b":
        pc, octv = name[:2], int(name[2:])
    else:
        pc, octv = name[0], int(name[1:])
    midi = 12 * (octv + 1) + _SEMI[pc]
    return 440.0 * 2.0 ** ((midi - 69) / 12.0)


def env_ar(t0, t1, attack, release, peak=1.0, hold_peak=None):
    """Absolute-time attack/sustain/release keyframes."""
    pts = [(t0, 0.0), (t0 + attack, peak)]
    if hold_peak is not None:
        pts.append((t0 + attack + (t1 - t0 - attack - release) * 0.5, hold_peak))
    pts += [(t1 - release, peak), (t1, 0.0)]
    return pts


# ----------------------------------------------------------------------------
# instrument voices (all return stereo (2,n) normalised to peak 1; or mono)
# ----------------------------------------------------------------------------
def bowed(t0, f0, dur, attack=0.15, release=0.35, bright=0.5, voices=2,
          detune=7.0, vib_cents=7.0, vib_rate=5.0, pan_spread=0.34, seed=0,
          env_pts=None, tremolo=None, bright_pts=None):
    """Bowed low/high string ensemble: detuned polyBLEP saws -> body formants
    -> dark/bright crossfade that opens with the swell -> bow envelope."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    raw = np.zeros((2, n), dtype=np.float64)
    for v in range(voices):
        dv = detune * ((2.0 * v / (voices - 1)) - 1.0) if voices > 1 else 0.0
        dv += rng.uniform(-1.2, 1.2)
        rate = vib_rate * rng.uniform(0.9, 1.12)
        f = vib_freq(n, f0, dv, rate, vib_cents * rng.uniform(0.75, 1.2),
                     rng.uniform(0, TWO_PI), 2.2, rng.uniform(0.12, 0.32), rng.uniform(0, TWO_PI))
        s = saw_osc(f, phase0=rng.random())
        p = pan_spread * ((2.0 * v / (voices - 1)) - 1.0) if voices > 1 else 0.0
        gl, gr = pan_gains(p)
        raw[0] += s * gl * 1.41421356
        raw[1] += s * gr * 1.41421356

    if env_pts is not None:
        env = np.clip(smooth_env(t0 + t, env_pts), 0.0, None)
    else:
        env = smoothstep(np.clip(t / max(attack, 1e-4), 0, 1)) * smoothstep(np.clip((dur - t) / max(release, 1e-4), 0, 1))

    sh_dark = spectral_shape(raw, g_mul(g_strings_body, g_lp(680.0, 2.0)))
    sh_bright = spectral_shape(raw, g_mul(g_strings_body, g_lp(3400.0, 2.0)))
    if bright_pts is not None:
        bm = np.clip(smooth_env(t0 + t, bright_pts), 0.0, 1.0)
    else:
        em = float(np.max(env)) if env.size else 1.0
        bm = bright * (0.30 + 0.70 * (env / max(em, 1e-9)))
    y = sh_dark * (1.0 - bm) + sh_bright * bm

    if tremolo is not None:
        r0, r1, dep = tremolo
        ph = TWO_PI * np.cumsum(np.linspace(r0, r1, n)) / SR
        y *= 1.0 - dep * (0.5 - 0.5 * np.cos(ph))
    y *= env
    return norm_peak(y, 1.0)


def brass(t0, f0, dur, attack=0.06, release=0.22, bright=0.7, voices=2,
          detune=6.0, pan_spread=0.2, seed=0, env_pts=None, growl=0.07,
          growl_rate=27.0, drive=1.6, scoop_cents=24.0, vib_cents=3.0):
    """Low brass / horn: saw stack -> brass formant & brightness -> growl ->
    soft tanh drive.  Used for the REVEAL swell, the horn motif and stabs."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    raw = np.zeros((2, n), dtype=np.float64)
    for v in range(voices):
        dv = detune * ((2.0 * v / (voices - 1)) - 1.0) if voices > 1 else 0.0
        dv += rng.uniform(-1.0, 1.0)
        f = vib_freq(n, f0, dv, 5.2 * rng.uniform(0.9, 1.1), vib_cents, rng.uniform(0, TWO_PI),
                     1.5, rng.uniform(0.18, 0.32), rng.uniform(0, TWO_PI),
                     glide_cents=scoop_cents, glide_tau=0.09 + 0.03 * rng.random())
        s = saw_osc(f, phase0=rng.random())
        p = pan_spread * ((2.0 * v / (voices - 1)) - 1.0) if voices > 1 else 0.0
        gl, gr = pan_gains(p)
        raw[0] += s * gl * 1.41421356
        raw[1] += s * gr * 1.41421356

    if env_pts is not None:
        env = np.clip(smooth_env(t0 + t, env_pts), 0.0, None)
    else:
        env = smoothstep(np.clip(t / max(attack, 1e-4), 0, 1)) * smoothstep(np.clip((dur - t) / max(release, 1e-4), 0, 1))

    sh_dark = spectral_shape(raw, g_mul(g_brass_body, g_lp(620.0, 2.0)))
    sh_full = spectral_shape(raw, g_mul(g_brass_body, g_lp(4600.0, 2.0), g_hp(45.0, 1.5)))
    em = float(np.max(env)) if env.size else 1.0
    bm = bright * (0.28 + 0.72 * np.sqrt(np.clip(env / max(em, 1e-9), 0.0, 1.0)))
    y = sh_dark * (1.0 - bm) + sh_full * bm
    if growl:
        y *= 1.0 + growl * np.sin(TWO_PI * growl_rate * t + 0.7) * (0.6 + 0.4 * np.sin(TWO_PI * 1.6 * t + 0.2))
    y = norm_peak(y, 1.0)
    if drive:
        y = np.tanh(drive * y) / drive
    y *= env
    return norm_peak(y, 1.0)


def choir(t0, f0, dur, attack=0.4, release=0.6, voices=3, vowel_from="oo", vowel_to="ah",
          morph_pts=None, env_pts=None, pan_spread=0.62, detune=9.0, vib_cents=9.0, seed=0):
    """Detuned vibrato saw 'singers' through two vowel formant filters,
    cross-faded by a vowel-morph envelope (oo -> ah)."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    raw = np.zeros((2, n), dtype=np.float64)
    for v in range(voices):
        dv = detune * ((2.0 * v / (voices - 1)) - 1.0) if voices > 1 else 0.0
        dv += rng.uniform(-2.0, 2.0)
        rate = 5.1 * rng.uniform(0.88, 1.12)
        f = vib_freq(n, f0, dv, rate, vib_cents * rng.uniform(0.8, 1.2), rng.uniform(0, TWO_PI),
                     3.5, rng.uniform(0.11, 0.28), rng.uniform(0, TWO_PI))
        s = saw_osc(f, phase0=rng.random())
        p = pan_spread * ((2.0 * v / (voices - 1)) - 1.0) if voices > 1 else 0.0
        gl, gr = pan_gains(p)
        raw[0] += s * gl * 1.41421356
        raw[1] += s * gr * 1.41421356

    fa = spectral_shape(raw, g_mul(g_choir_formant(vowel_from), g_lp(5200.0, 2.0)))
    fb = spectral_shape(raw, g_mul(g_choir_formant(vowel_to), g_lp(5200.0, 2.0)))
    if morph_pts is not None:
        m = np.clip(smooth_env(t0 + t, morph_pts), 0.0, 1.0)
    else:
        m = smoothstep(np.clip(t / max(dur * 0.6, 1e-4), 0, 1))
    y = fa * (1.0 - m) + fb * m

    if env_pts is not None:
        env = np.clip(smooth_env(t0 + t, env_pts), 0.0, None)
    else:
        env = smoothstep(np.clip(t / max(attack, 1e-4), 0, 1)) * smoothstep(np.clip((dur - t) / max(release, 1e-4), 0, 1))
    y *= env
    return norm_peak(y, 1.0)


# ---- glass / bells / mallet -------------------------------------------------
_CELESTA_PARTIALS = [(1.0, 1.00, 1.00), (2.0, 0.28, 0.62), (3.0, 0.15, 0.45),
                     (4.03, 0.075, 0.32), (5.40, 0.035, 0.24)]
_GLASS_PARTIALS = [(1.0, 1.00, 1.00), (2.01, 0.16, 0.70), (2.76, 0.28, 0.55),
                   (4.07, 0.11, 0.40), (5.41, 0.075, 0.30), (8.93, 0.028, 0.18)]


def glass_bell(t0, f0, dur=2.2, decay=0.8, kind="celesta", bright=1.0, seed=0, attack=0.003):
    """Glassy bell / celesta: inharmonic partial pairs with gentle beating,
    slight onset pitch settle, tiny 'tink' transient."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    table = _GLASS_PARTIALS if kind == "glass" else _CELESTA_PARTIALS
    raw = np.zeros((2, n), dtype=np.float64)
    settle = 1.0 + 0.0012 * np.exp(-t / 0.03)
    for (ratio, a, dsc) in table:
        f = f0 * ratio
        if f > 15000.0:
            continue
        amp = a * (bright ** (0.35 + 0.35 * math.log2(max(ratio, 1.0)))) if ratio > 1.0 else a
        tau = decay * dsc
        for sgn in (-1, 1):
            fd = f * (1.0 + 0.00075 * sgn)
            ph = rng.uniform(0, TWO_PI)
            sig = np.sin(TWO_PI * fd * t * settle + ph + 0.35 * sgn) * np.exp(-t / tau) * amp
            gl, gr = pan_gains(0.26 * sgn)
            raw[0] += sig * gl * 1.41421356
            raw[1] += sig * gr * 1.41421356
    raw *= (1.0 - np.exp(-t / max(attack, 1e-4)))[None, :]
    # tiny strike transient
    if bright > 0:
        tk = shaped_noise(n, g_band(2600.0, 8200.0, 2.0), seed + 5) * np.exp(-t / 0.006) * np.minimum(1.0, t / 0.0008)
        raw[0] += tk * 0.018 * bright
        raw[1] -= tk * 0.010 * bright
    fo = min(n_of(0.06), n)
    raw[:, -fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo)))
    return norm_peak(raw, 1.0)


def temple_bowl(t0, f0, dur=5.2, decay=2.1, seed=0):
    """Struck singing-bowl: inharmonic partial pairs, slow beating, long ring."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    table = [(1.0, 1.00, 1.00), (2.70, 0.30, 0.78), (5.16, 0.18, 0.55),
             (8.20, 0.09, 0.40), (11.5, 0.04, 0.27)]
    raw = np.zeros((2, n), dtype=np.float64)
    for (ratio, a, dsc) in table:
        f = f0 * ratio
        if f > 12000:
            continue
        tau = decay * dsc
        for sgn in (-1, 1):
            fd = f * (1.0 + 0.0011 * sgn) + 0.2 * sgn
            ph = rng.uniform(0, TWO_PI)
            sig = np.sin(TWO_PI * fd * t + ph) * np.exp(-t / tau) * a
            gl, gr = pan_gains(0.32 * sgn)
            raw[0] += sig * gl * 1.41421356
            raw[1] += sig * gr * 1.41421356
    raw *= (1.0 - np.exp(-t / 0.035))[None, :]
    fo = min(n_of(0.3), n)
    raw[:, -fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo)))
    return norm_peak(raw, 1.0)


def mallet(f0, decay=0.24, bright=0.8, seed=0):
    """Short soft mallet/celesta pluck for the 'Equation' 16th ostinato."""
    dur = min(2.4, decay * 7.0 + 0.20)
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    table = [(1.0, 1.00, 1.00), (2.0, 0.30 * bright, 0.55), (3.0, 0.13 * bright, 0.38),
             (4.02, 0.06 * bright, 0.26), (5.5, 0.025 * bright, 0.18)]
    raw = np.zeros((2, n), dtype=np.float64)
    for (ratio, a, dsc) in table:
        f = f0 * ratio
        if f > 14000:
            continue
        tau = decay * dsc
        for sgn in (-1, 1):
            fd = f * (1.0 + 0.0005 * sgn)
            ph = rng.uniform(0, TWO_PI)
            sig = np.sin(TWO_PI * fd * t + ph) * np.exp(-t / tau) * a
            gl, gr = pan_gains(0.2 * sgn)
            raw[0] += sig * gl * 1.41421356
            raw[1] += sig * gr * 1.41421356
    raw *= (1.0 - np.exp(-t / 0.0018))[None, :]
    tk = shaped_noise(n, g_band(1800.0, 5000.0, 2.0), seed + 3) * np.exp(-t / 0.004) * np.minimum(1.0, t / 0.0006)
    raw[0] += tk * 0.014
    raw[1] += tk * 0.006
    fo = min(n_of(0.08), n)
    raw[:, -fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo)))
    return norm_peak(raw, 1.0)


# ---- sub / bass / drums -----------------------------------------------------
def sub_note(t0, f0, dur, gain=1.0, attack=0.045, release=0.07, env_pts=None,
             harm=(0.12, 0.035), lfo_rate=0.11, lfo_depth=0.10, lfo_phase=0.0, detune_cents=0.0):
    """Mono sub tone: sine + light 2nd/3rd harmonics + slow breathing LFO."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    f = f0 * 2.0 ** (detune_cents / 1200.0)
    ph = TWO_PI * f * t
    y = np.sin(ph) + harm[0] * np.sin(2 * ph + 0.3) + harm[1] * np.sin(3 * ph + 1.1)
    if lfo_depth:
        y *= 1.0 + lfo_depth * np.sin(TWO_PI * lfo_rate * t + lfo_phase)
    e = smoothstep(np.clip(t / max(attack, 1e-4), 0, 1)) * smoothstep(np.clip((dur - t) / max(release, 1e-4), 0, 1))
    if env_pts is not None:
        e = e * np.clip(smooth_env(t0 + t, env_pts), 0.0, None)
    return norm_peak(y * e, 1.0) * gain


def sub_boom(t0, gain=0.8, f_start=84.0, f_end=36.71, decay=0.55, dur=2.6, drive=1.8):
    """Mono sub 'boom': pitch-dropping sine with saturated body."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    f = f_end + (f_start - f_end) * np.exp(-t / 0.11)
    ph = TWO_PI * np.cumsum(f) / SR
    y = np.sin(ph) + 0.16 * np.sin(2 * ph + 0.4) * np.exp(-t / (decay * 0.6))
    e = (1.0 - np.exp(-t / 0.0055)) * np.exp(-t / decay)
    y = np.tanh(drive * y * e)
    fo = min(n_of(0.3), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0) * gain


def pluck_bass(f0, dur=0.34, drive=1.8, bright=0.5, seed=0):
    """Mono synth-bass pulse for the 16th/8th ostinato: sine + saw, fast decay."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(seed)
    sine = np.sin(TWO_PI * f0 * t)
    saw = saw_osc(f0, n, phase0=rng.random()) + 0.45 * saw_osc(2.0 * f0, n, phase0=rng.random())
    raw = 0.78 * sine + 0.5 * saw
    filt = spectral_shape(raw, g_mul(g_lp(320.0 + 520.0 * bright, 2.0), g_hp(38.0, 1.5)))
    e = (1.0 - np.exp(-t / 0.0035)) * np.exp(-t / 0.085)
    tk = shaped_noise(n, g_band(350.0, 2200.0, 2.0), seed + 9) * np.exp(-t / 0.007) * 0.12
    y = np.tanh(drive * (norm_peak(filt * e + tk * e, 1.0)))
    fo = min(n_of(0.03), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0)


def kick(f_start=96.0, f_end=47.0, decay=0.14, dur=0.72, click=0.22, seed=0):
    """Mono tight cinematic kick / pulse."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    f = f_end + (f_start - f_end) * np.exp(-t / 0.028)
    ph = TWO_PI * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / decay) * (1.0 - np.exp(-t / 0.0022))
    ck = shaped_noise(n, g_band(500.0, 2800.0, 2.0), seed + 1) * np.exp(-t / 0.006) * np.minimum(1.0, t / 0.0008)
    y = np.tanh(1.9 * (body + click * ck))
    fo = min(n_of(0.05), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0)


def taiko(t0, pitch=58.0, decay=0.3, noise=0.35, dur=None, seed=0, drive=1.6):
    """Mono deep taiko / big frame drum with pitch drop, membrane modes, thud."""
    if dur is None:
        dur = min(2.0, decay * 6.0 + 0.35)
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    f = pitch * (1.0 + 0.85 * np.exp(-t / 0.032))
    phase = np.cumsum(f) / SR
    modes = [(1.0, 1.00, 1.00), (1.58, 0.34, 0.62), (2.14, 0.22, 0.45),
             (2.62, 0.13, 0.34), (3.16, 0.07, 0.24)]
    y = np.zeros(n, dtype=np.float64)
    for (m, a, dsc) in modes:
        y += a * np.sin(TWO_PI * phase * m + 0.2 * m) * np.exp(-t / (decay * dsc))
    thud = shaped_noise(n, g_band(45.0, 190.0, 1.8), seed + 2) * np.exp(-t / 0.055) * 0.5
    skin = shaped_noise(n, g_band(180.0, 1900.0, 1.6), seed + 3) * np.exp(-t / 0.016) * noise
    y = (y + thud + skin) * (1.0 - np.exp(-t / 0.0035))
    y = np.tanh(drive * norm_peak(y, 1.0))
    fo = min(n_of(0.09), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0)


def roll_hit(seed=0):
    """Short snare-ish taiko stroke for the accelerating pre-impact roll."""
    return taiko(0.0, pitch=104.0, decay=0.085, noise=0.9, dur=0.5, seed=seed, drive=1.5)


def heartbeat_thump(f_start=82.0, f_end=46.0, decay=0.085, seed=0):
    n = n_of(0.65)
    t = np.arange(n, dtype=np.float64) / SR
    f = f_end + (f_start - f_end) * np.exp(-t / 0.045)
    ph = TWO_PI * np.cumsum(f) / SR
    body = np.sin(ph) + 0.22 * np.sin(2 * ph + 0.3) * np.exp(-t / 0.04)
    thud = shaped_noise(n, g_band(38.0, 170.0, 2.0), seed + 4) * np.exp(-t / 0.035) * 0.28
    e = (1.0 - np.exp(-t / 0.007)) * np.exp(-t / decay)
    y = np.tanh(1.7 * (body + thud) * e)
    fo = min(n_of(0.08), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0)


def tick(pitch=1.0, seed=0):
    """Mono clock tick: tiny band-noisy click + resonant wood/glass ping."""
    n = n_of(0.14)
    t = np.arange(n, dtype=np.float64) / SR
    ck = shaped_noise(n, g_band(1700.0, 5200.0, 2.0), seed + 1) * np.exp(-t / 0.010) * np.minimum(1.0, t / 0.0008)
    ping = np.sin(TWO_PI * 2150.0 * pitch * t + 0.4) * np.exp(-t / 0.017)
    knock = np.sin(TWO_PI * 238.0 * pitch * t) * np.exp(-t / 0.012)
    y = 0.55 * ck + 0.36 * ping + 0.26 * knock
    fo = min(n_of(0.02), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0)


def shaker(seed=0):
    """Mono soft brush/shaker: band-limited noise, fast attack, short decay."""
    n = n_of(0.13)
    t = np.arange(n, dtype=np.float64) / SR
    nz = shaped_noise(n, g_band(3200.0, 7600.0, 2.0), seed + 2)
    e = smoothstep(np.clip(t / 0.010, 0, 1)) * np.exp(-t / 0.028)
    fo = min(n_of(0.02), n)
    e[-fo:] *= np.linspace(1.0, 0.0, fo)
    return norm_peak(nz * e, 1.0)


# ----------------------------------------------------------------------------
# build: SUB
# ----------------------------------------------------------------------------
def build_sub():
    bus = B["sub"]
    # --- intro drone: from 0.05 with a breath, no dead air ------------------
    e_d1 = [(0.05, 0.0), (0.22, 0.42), (0.60, 0.62), (1.10, 0.64), (1.60, 0.66),
            (2.05, 0.70), (2.24, 0.86), (2.36, 0.92), (3.58, 1.0)]
    e_d2 = [(0.05, 0.0), (0.30, 0.20), (0.80, 0.46), (1.40, 0.58), (2.05, 0.68),
            (2.26, 0.80), (2.36, 0.88), (3.58, 0.92)]
    # D1 (36.71) + D2 (73.42) intro: the deep bed under INK and into REVEAL
    add_mono(bus, 0.05, sub_note(0.05, hz("D1"), 3.53, gain=0.46, attack=0.1, release=0.12,
                                 env_pts=e_d1, lfo_rate=0.085, lfo_depth=0.14, lfo_phase=0.3), 1.0, 0.0)
    add_mono(bus, 0.05, sub_note(0.05, hz("D2"), 3.53, gain=0.25, attack=0.1, release=0.12,
                                 env_pts=e_d2, lfo_rate=0.062, lfo_depth=0.12, lfo_phase=1.4,
                                 harm=(0.10, 0.02)), 1.0, 0.0)
    add_mono(bus, 0.55, sub_note(0.55, hz("A1"), 2.95, gain=0.15, attack=0.8, release=0.2,
                                 env_pts=[(0.55, 0.0), (1.4, 0.45), (2.1, 0.68), (2.3, 0.84), (2.36, 0.9), (3.5, 0.95)],
                                 lfo_rate=0.09, lfo_depth=0.12, lfo_phase=2.0, harm=(0.08, 0.02)), 1.0, 0.0)

    # --- chord-root bass events 2.3 -> 11.62 --------------------------------
    # (name, t0, t1, gain, gain2) ; gain = sub fundamental, gain2 = octave above
    roots = [
        ("D1", "D2", 2.30, 3.58, 0.50, 0.34),
        ("Bb1", "Bb2", 3.52, 4.68, 0.52, 0.34),
        ("C2", "C1", 4.64, 5.44, 0.36, 0.38),
        ("D1", "D2", 5.38, 6.62, 0.50, 0.24),
        ("Bb1", "Bb2", 6.58, 7.82, 0.50, 0.24),
        ("C2", "C1", 7.78, 8.42, 0.24, 0.42),
        ("D1", "D2", 8.38, 9.38, 0.52, 0.26),
        ("Eb1", "Eb2", 9.34, 10.22, 0.52, 0.26),
        ("F1", "F2", 10.18, 10.90, 0.55, 0.28),
        ("Eb1", "Eb2", 10.86, 11.18, 0.56, 0.29),
        ("A1", "A2", 11.14, 11.635, 0.58, 0.30),
    ]
    for i, (n1, n2, t0, t1, g1, g2) in enumerate(roots):
        a = 0.05 if i > 0 else 0.08
        r = 0.055 if t1 < 11.6 else 0.012
        add_mono(bus, t0, sub_note(t0, hz(n1), t1 - t0, gain=g1, attack=a, release=r,
                                   lfo_rate=0.13, lfo_depth=0.07, lfo_phase=0.4 * i,
                                   detune_cents=3.0), 1.0, 0.0)
        add_mono(bus, t0, sub_note(t0, hz(n2), t1 - t0, gain=g2, attack=a, release=r,
                                   lfo_rate=0.17, lfo_depth=0.08, lfo_phase=0.7 * i + 1.0,
                                   detune_cents=-2.0, harm=(0.08, 0.02)), 1.0, 0.0)

    # --- reveal boom -------------------------------------------------------
    add_mono(bus, T_REVEAL, sub_boom(T_REVEAL, gain=0.68, f_start=92.0, f_end=hz("D1"), decay=0.46, dur=2.3), 1.0, 0.0)

    # --- hush: barely-there D1 breath under the falling bells (12.2 - 13.2) --
    add_mono(bus, 12.18, sub_note(12.18, hz("D1"), 1.08, gain=0.22, attack=0.35, release=0.35,
                                  env_pts=[(12.18, 0.0), (12.55, 1.0), (12.9, 0.82), (13.12, 0.55), (13.26, 0.0)],
                                  lfo_rate=0.2, lfo_depth=0.08, lfo_phase=0.8), 1.0, 0.0)


# ----------------------------------------------------------------------------
# build: STRINGS
# ----------------------------------------------------------------------------
def build_strings():
    bus = B["strings"]
    # ---------------- INK: slow bowed cluster + hushed Equation motif --------
    add_stereo(bus, 0.10, bowed(0.10, hz("D2"), 2.38, bright=0.30, voices=3, detune=8.0,
                                 vib_cents=6.0, vib_rate=4.8, pan_spread=0.26, seed=101,
                                 env_pts=[(0.10, 0.0), (0.75, 0.30), (1.40, 0.54), (1.95, 0.70),
                                          (2.24, 0.84), (2.34, 0.84), (2.46, 0.0)]), 0.255, 0.0)
    add_stereo(bus, 0.62, bowed(0.62, hz("A2"), 1.86, bright=0.30, voices=3, detune=8.0,
                                 vib_cents=6.5, vib_rate=5.0, pan_spread=0.3, seed=102,
                                 env_pts=[(0.62, 0.0), (1.25, 0.35), (1.80, 0.62), (2.22, 0.82),
                                          (2.34, 0.82), (2.46, 0.0)]), 0.185, 0.0)
    add_stereo(bus, 1.15, bowed(1.15, hz("D3"), 1.33, bright=0.32, voices=2, detune=7.0,
                                 vib_cents=6.0, vib_rate=5.2, pan_spread=0.4, seed=103,
                                 env_pts=[(1.15, 0.0), (1.65, 0.42), (2.10, 0.76), (2.34, 0.76), (2.46, 0.0)]), 0.125, 0.0)
    add_stereo(bus, 1.78, bowed(1.78, hz("F3"), 0.70, bright=0.28, voices=2, detune=7.0,
                                 vib_cents=6.0, vib_rate=5.0, pan_spread=0.42, seed=104,
                                 env_pts=[(1.78, 0.0), (2.05, 0.5), (2.28, 0.82), (2.44, 0.0)]), 0.088, 0.0)
    # motif D-A-E-F, hushed solo bowed cello (centre-left)
    for (tt, nm, du, g) in [(1.02, "D2", 0.42, 0.235), (1.36, "A2", 0.40, 0.22),
                            (1.68, "E3", 0.40, 0.215), (1.98, "F3", 0.50, 0.205)]:
        add_stereo(bus, tt, bowed(tt, hz(nm), du, bright=0.52, voices=1, vib_cents=9.0,
                                  vib_rate=5.4, pan_spread=0.0, seed=110 + int(tt * 10),
                                  env_pts=[(tt, 0.0), (tt + 0.075, 1.0), (tt + du - 0.16, 0.82),
                                           (tt + du - 0.04, 0.45), (tt + du, 0.0)]), g, -0.16)

    # ---------------- REVEAL: Dm -> Bb -> C string bed ----------------------
    rev_chords = [
        ("Dm", 2.28, 3.64, 0.200, 0.13, 0.16, 0.42),
        ("Bb", 3.48, 4.74, 0.195, 0.13, 0.20, 0.48),
        ("C", 4.60, 5.44, 0.175, 0.22, 0.14, 0.56),
    ]
    for ci, (cn, t0, t1, g0, atk, rel, br) in enumerate(rev_chords):
        notes = CHORDS[cn]["strings"]
        for j, nm in enumerate(notes):
            g = g0 * (1.0 - 0.055 * j) * (0.93 if j >= 4 else 1.0)
            pts = env_ar(t0, t1, atk, rel)
            if cn == "C":  # swell into the descent
                pts = [(t0, 0.0), (t0 + atk, 0.66), (t1 - rel - 0.16, 0.86), (t1 - rel, 0.94), (t1, 0.0)]
            add_stereo(bus, t0, bowed(t0, hz(nm), t1 - t0, bright=br, voices=2, detune=7.0,
                                      vib_cents=7.0, vib_rate=4.9 + 0.1 * j, pan_spread=0.48,
                                      seed=200 + 17 * ci + j, env_pts=pts), g,
                       pan=0.16 * (1 if j % 2 else -1) * (0.4 + 0.15 * j))

    # ---------------- DESCENT: per-chord string bed --------------------------
    for i, cn in enumerate(DESCENT_CHORDS):
        t0 = DESCENT_BEATS[i]
        t1 = DESCENT_BEATS[i + 1] + 0.02
        notes = CHORDS[cn]["strings"]
        br = 0.54 + 0.055 * i
        beat_gain = 0.95 + 0.080 * i
        for j, nm in enumerate(notes):
            g = 0.150 * beat_gain * (1.0 - 0.05 * j)
            pts = env_ar(t0 - 0.02, t1, 0.11, 0.20)
            add_stereo(bus, t0 - 0.02, bowed(t0 - 0.02, hz(nm), t1 - (t0 - 0.02), bright=br, voices=2,
                                             detune=7.0, vib_cents=7.0, vib_rate=5.0 + 0.08 * j,
                                             pan_spread=0.5, seed=300 + 11 * i + j, env_pts=pts), g,
                       pan=0.2 * (1 if j % 2 else -1))

    # ---------------- COLLAPSE: per-beat string bed + spiccato + tremolo ----
    for i, cn in enumerate(COLLAPSE_CHORDS):
        ts = COLLAPSE_BEATS[i]
        te = COLLAPSE_BEATS[i + 1] if i + 1 < len(COLLAPSE_BEATS) else 11.63
        dur = min(te - ts, 0.62) + 0.06
        prog = i / (len(COLLAPSE_CHORDS) - 1.0)
        notes = CHORDS[cn]["strings"][:5]
        br = 0.60 + 0.22 * prog
        for j, nm in enumerate(notes):
            g = (0.112 + 0.030 * prog) * (1.0 - 0.05 * j)
            pts = [(ts - 0.02, 0.0), (ts + 0.06, 0.95), (ts + dur - 0.13, 0.85), (ts + dur, 0.0)]
            add_stereo(bus, ts - 0.02, bowed(ts - 0.02, hz(nm), dur + 0.02, bright=br, voices=2,
                                             detune=8.0, vib_cents=8.0, vib_rate=5.2 + 0.1 * j,
                                             pan_spread=0.52, seed=400 + 13 * i + j, env_pts=pts), g,
                       pan=0.22 * (1 if j % 2 else -1))

        # spiccato / short bow-stroke chords on the beat (+ offbeat 8th in last beats)
        sp = CHORDS[cn]["spicc"]
        hits = [(ts, 1.0)]
        if i >= 2:
            hits.append((ts + 0.5 * (te - ts), 0.55 + 0.1 * prog))
        for (ht, hv) in hits:
            for j, nm in enumerate(sp[:4]):
                g = (0.128 + 0.060 * prog) * hv * (0.9 if j == 3 else 1.0)
                add_stereo(bus, ht, bowed(ht, hz(nm), 0.22, attack=0.009, release=0.10, bright=0.80,
                                          voices=2, detune=5.0, vib_cents=2.0, pan_spread=0.38,
                                          seed=450 + 31 * i + j + int(ht * 100),
                                          env_pts=[(ht, 0.0), (ht + 0.012, 1.0), (ht + 0.055, 0.72),
                                                   (ht + 0.13, 0.22), (ht + 0.22, 0.0)]), g,
                           pan=0.28 * (1 if j % 2 else -1))

    # collapse high tremolo strings: chord-root motif cluster, 8.4 -> 11.62
    trem_map = {"Dm": ("D5", "A5", "E6", "F6"), "Eb": ("Eb5", "Bb5", "F6", "G6"),
                "F": ("F5", "C6", "G6", "A6"), "A": ("A4", "E5", "B5", "C6")}
    for i, cn in enumerate(COLLAPSE_CHORDS):
        ts = COLLAPSE_BEATS[i]
        te = COLLAPSE_BEATS[i + 1] if i + 1 < len(COLLAPSE_BEATS) else 11.63
        dur = min(te - ts, 0.55) + 0.05
        prog = i / (len(COLLAPSE_CHORDS) - 1.0)
        for j, nm in enumerate(trem_map[cn]):
            g = (0.045 + 0.042 * prog) * (1.0 - 0.08 * j)
            add_stereo(bus, ts - 0.02, bowed(ts - 0.02, hz(nm), dur + 0.02, bright=0.72, voices=2,
                                             detune=8.0, vib_cents=9.0, vib_rate=5.6, pan_spread=0.55,
                                             seed=480 + 17 * i + j, tremolo=(9.0 + 4.0 * prog, 12.0 + 4.0 * prog, 0.42),
                                             env_pts=[(ts - 0.02, 0.0), (ts + 0.07, 0.9), (ts + dur - 0.12, 0.9), (ts + dur, 0.0)]),
                       g, pan=0.35 * (1 if j % 2 else -1))


# ----------------------------------------------------------------------------
# build: BRASS + CHOIR
# ----------------------------------------------------------------------------
def build_brass_choir():
    bus = B["brass_choir"]
    # ---------------- INK: distant "oo" choir, breathing in ------------------
    for j, (nm, g) in enumerate([("D3", 0.045), ("A3", 0.037), ("D4", 0.031)]):
        t0 = 0.58 + 0.14 * j
        add_stereo(bus, t0, choir(t0, hz(nm), 2.42 - t0, voices=3, vowel_from="oo", vowel_to="oh",
                                  pan_spread=0.65, seed=700 + j,
                                  morph_pts=[(t0, 0.0), (1.5, 0.25), (2.25, 0.8)],
                                  env_pts=[(t0, 0.0), (t0 + 0.8, 0.55), (1.95, 0.72), (2.25, 0.82), (2.42, 0.0)]), g, 0.0)

    # ---------------- REVEAL: low brass swell per chord ----------------------
    rev_brass = [
        ("Dm", 2.25, 3.66, ["D2", "A2", "D3", "F3", "A3"], [0.138, 0.113, 0.138, 0.100, 0.082], 0.56, 0.15, 0.14),
        ("Bb", 3.48, 4.74, ["Bb2", "F3", "Bb3", "D4", "F4"], [0.134, 0.109, 0.121, 0.096, 0.081], 0.58, 0.15, 0.18),
        ("C", 4.62, 5.44, ["C2", "G2", "C3", "E3", "G3", "C4"], [0.108, 0.093, 0.104, 0.084, 0.073, 0.060], 0.62, 0.20, 0.14),
    ]
    for ci, (cn, t0, t1, notes, gains, br, atk, rel) in enumerate(rev_brass):
        for j, (nm, g) in enumerate(zip(notes, gains)):
            pts = env_ar(t0, t1, atk, rel)
            if cn == "C":
                pts = [(t0, 0.0), (t0 + atk, 0.62), (t1 - rel - 0.2, 0.88), (t1 - rel, 1.0), (t1, 0.0)]
            add_stereo(bus, t0, brass(t0, hz(nm), t1 - t0, bright=br, voices=2, detune=6.0,
                                      growl=0.055, growl_rate=25.0, drive=1.45, scoop_cents=18.0,
                                      pan_spread=0.24, seed=720 + 19 * ci + j, env_pts=pts), g,
                       pan=0.18 * (1 if j % 2 else -1))

    # ---------------- REVEAL: the Equation motif (horn-like brass lead) ------
    motif1 = [(2.42, "D3", 0.52, 0.235), (2.74, "A3", 0.52, 0.230),
              (3.06, "E4", 0.58, 0.225), (3.36, "F4", 0.98, 0.240)]
    for k, (tt, nm, du, g) in enumerate(motif1):
        add_stereo(bus, tt, brass(tt, hz(nm), du, attack=0.055, release=0.22, bright=0.74,
                                  voices=2, detune=5.0, growl=0.045, drive=1.5, scoop_cents=22.0,
                                  seed=760 + k, env_pts=[(tt, 0.0), (tt + 0.07, 1.0), (tt + du - 0.23, 0.86),
                                                         (tt + du - 0.05, 0.40), (tt + du, 0.0)]), g, 0.14)
    motif2 = [(4.02, "D4", 0.42, 0.194), (4.34, "A4", 0.44, 0.192),
              (4.66, "E5", 0.42, 0.194), (4.97, "F5", 0.47, 0.201)]
    for k, (tt, nm, du, g) in enumerate(motif2):
        add_stereo(bus, tt, brass(tt, hz(nm), du, attack=0.05, release=0.17, bright=0.78,
                                  voices=2, detune=5.0, growl=0.04, drive=1.5, scoop_cents=20.0,
                                  seed=770 + k, env_pts=[(tt, 0.0), (tt + 0.065, 1.0), (tt + du - 0.17, 0.90),
                                                         (tt + du - 0.04, 0.42), (tt + du, 0.0)]), g, 0.12)

    # ---------------- REVEAL: choir "ah" pads per chord ----------------------
    rev_choir = [
        ("Dm", 2.28, 3.64, ["D3", "A3", "D4", "F4"], [0.080, 0.073, 0.080, 0.073]),
        ("Bb", 3.48, 4.74, ["Bb2", "F3", "D4", "A4"], [0.075, 0.070, 0.075, 0.070]),
        ("C", 4.60, 5.44, ["C3", "G3", "C4", "E4", "G4"], [0.065, 0.063, 0.065, 0.063, 0.056]),
    ]
    for ci, (cn, t0, t1, notes, gains) in enumerate(rev_choir):
        for j, (nm, g) in enumerate(zip(notes, gains)):
            atk = 0.16 if cn in ("Dm", "Bb") else 0.24
            rel = 0.20 if cn == "Dm" else (0.24 if cn == "Bb" else 0.16)
            pts = env_ar(t0, t1, atk, rel)
            add_stereo(bus, t0, choir(t0, hz(nm), t1 - t0, voices=3, vowel_from="oo", vowel_to="ah",
                                      pan_spread=0.68, seed=800 + 13 * ci + j,
                                      morph_pts=[(t0, 0.0), (t0 + 0.5, 0.65), (t1 - 0.1, 1.0)],
                                      env_pts=pts), g, 0.0)

    # ---------------- DESCENT: choir pads -----------------------------------
    for i, cn in enumerate(DESCENT_CHORDS):
        t0 = DESCENT_BEATS[i] - 0.02
        t1 = DESCENT_BEATS[i + 1] + 0.06
        notes = CHORDS[cn]["choir"]
        for j, nm in enumerate(notes):
            add_stereo(bus, t0, choir(t0, hz(nm), t1 - t0, voices=3, vowel_from="oh", vowel_to="ah",
                                      pan_spread=0.68, seed=830 + 11 * i + j,
                                      morph_pts=[(t0, 0.25), (t0 + 0.3, 0.7), (t1, 1.0)],
                                      env_pts=[(t0, 0.0), (t0 + 0.20, 0.9), (t1 - 0.22, 0.85), (t1, 0.0)]),
                       (0.082 + 0.012 * i) * (1.0 - 0.06 * j), 0.0)

    # ---------------- COLLAPSE: choir + brass stabs -------------------------
    for i, cn in enumerate(COLLAPSE_CHORDS):
        ts = COLLAPSE_BEATS[i]
        te = COLLAPSE_BEATS[i + 1] if i + 1 < len(COLLAPSE_BEATS) else 11.63
        dur = min(te - ts, 0.58) + 0.05
        prog = i / (len(COLLAPSE_CHORDS) - 1.0)
        for j, nm in enumerate(CHORDS[cn]["choir"]):
            add_stereo(bus, ts - 0.02, choir(ts - 0.02, hz(nm), dur + 0.02, voices=3,
                                             vowel_from="ah", vowel_to="ah", pan_spread=0.7,
                                             seed=880 + 17 * i + j,
                                             env_pts=[(ts - 0.02, 0.0), (ts + 0.075, 0.95), (ts + dur - 0.11, 0.85), (ts + dur, 0.0)]),
                       (0.080 + 0.036 * prog) * (1.0 - 0.07 * j), 0.0)
        # brass stabs on the beat (root / fifth / octave)
        for j, nm in enumerate(CHORDS[cn]["spicc"][:3]):
            add_stereo(bus, ts, brass(ts, hz(nm), 0.30, attack=0.016, release=0.12, bright=0.86,
                                      voices=2, detune=6.0, growl=0.13, growl_rate=31.0, drive=1.9,
                                      scoop_cents=30.0, seed=900 + 23 * i + j,
                                      env_pts=[(ts, 0.0), (ts + 0.022, 1.0), (ts + 0.09, 0.70),
                                               (ts + 0.22, 0.18), (ts + 0.30, 0.0)]),
                       (0.094 + 0.044 * prog) * (1.0 - 0.14 * j), pan=0.2 * (1 if j % 2 else -1))

    # ---------------- HUSH: barely audible "oo" halo ------------------------
    for j, (nm, g) in enumerate([("A3", 0.016), ("D4", 0.016), ("A4", 0.011)]):
        t0 = 12.16 + 0.05 * j
        add_stereo(bus, t0, choir(t0, hz(nm), 1.05, voices=3, vowel_from="oo", vowel_to="oo",
                                  pan_spread=0.65, seed=950 + j,
                                  env_pts=[(t0, 0.0), (t0 + 0.4, 0.8), (t0 + 0.75, 0.65), (t0 + 1.05, 0.0)]), g, 0.0)

    # ---------------- BLOOM: horn pad under the D-major string swell --------
    bloom_horn_env = [(13.10, 0.0), (13.32, 0.56), (13.55, 0.88), (13.72, 0.97), (13.86, 1.0),
                      (14.12, 0.98), (14.35, 0.90), (14.55, 0.76), (14.70, 0.52), (14.86, 0.20), (14.96, 0.0)]
    for j, (nm, g) in enumerate([("D2", 0.130), ("A2", 0.112), ("D3", 0.122), ("A3", 0.094), ("F#3", 0.070)]):
        add_stereo(bus, 13.10, brass(13.10, hz(nm), 1.86, bright=0.42, voices=2, detune=6.0,
                                     growl=0.025, growl_rate=24.0, drive=1.25, scoop_cents=0.0,
                                     vib_cents=2.0, pan_spread=0.28, seed=980 + j, env_pts=bloom_horn_env), g,
                   pan=0.14 * (1 if j % 2 else -1))


# ----------------------------------------------------------------------------
# build: GLASS (glyph bells, shimmer bed, bowl, hush bells)
# ----------------------------------------------------------------------------
def build_glass():
    bus = B["glass"]
    # singing bowl at the very beginning (sacred D, inharmonic ring)
    add_stereo(bus, 0.06, temple_bowl(0.06, hz("D3"), dur=5.6, decay=2.0, seed=13), 0.120, 0.0)

    # glyphs igniting across INK: D6 A6 E6 F6 A5 D6 E6  (motif notes, glassy)
    glyphs = [(0.30, "D6", 0.140, -0.46, "glass", 0.62), (0.62, "A6", 0.100, 0.42, "glass", 0.55),
              (0.94, "E6", 0.126, -0.20, "celesta", 0.70), (1.26, "F6", 0.120, 0.52, "glass", 0.60),
              (1.58, "A5", 0.140, -0.50, "celesta", 0.85), (1.88, "D6", 0.106, 0.16, "glass", 0.65),
              (2.08, "E6", 0.065, 0.56, "celesta", 0.80)]
    for k, (tt, nm, g, pan, kind, dec) in enumerate(glyphs):
        add_stereo(bus, tt, glass_bell(tt, hz(nm), dur=2.8, decay=dec, kind=kind, bright=0.9,
                                       seed=1000 + k), g, pan)

    # high harmonic shimmer bed A: 0.8 -> 11.63 (minor: D/A/E + F)
    n_a = n_of(10.86)
    ta = np.arange(n_a) / SR
    gt = 0.78 + ta
    env_a = smooth_env(gt, [(0.78, 0.0), (1.6, 0.35), (2.3, 0.55), (4.0, 0.46), (5.4, 0.50),
                            (8.4, 0.68), (10.6, 0.95), (11.5, 1.25), (11.615, 1.10), (11.63, 0.0)])
    sh = np.zeros((2, n_a), dtype=np.float64)
    for k, (nm, g, rate, phs, pan) in enumerate([("D6", 0.55, 0.31, 0.2, -0.55), ("A6", 0.45, 0.43, 1.3, 0.55),
                                                 ("E7", 0.24, 0.57, 2.1, -0.25), ("F6", 0.36, 0.27, 2.8, 0.3),
                                                 ("D7", 0.14, 0.39, 0.8, 0.7)]):
        s = np.sin(TWO_PI * hz(nm) * ta + phs) + 0.5 * np.sin(TWO_PI * hz(nm) * 1.0009 * ta + phs * 1.7)
        am = 0.62 + 0.38 * np.sin(TWO_PI * rate * ta + phs)
        gl, gr = pan_gains(pan)
        sh[0] += s * am * gl * 1.41421356 * g
        sh[1] += s * am * gr * 1.41421356 * g
    sh *= env_a[None, :]
    add_stereo(bus, 0.78, norm_peak(sh, 1.0) * 1.0, 0.042, 0.0)

    # airy "gold dust" bed: very quiet, gently following the arc
    nz = np.stack([shaped_noise(n_a, g_band(3200.0, 7800.0, 2.0), 1200 + c) for c in range(2)])
    env_air = smooth_env(gt, [(0.78, 0.0), (1.6, 0.25), (2.3, 0.35), (5.4, 0.4), (8.4, 0.55),
                              (10.8, 0.9), (11.55, 1.25), (11.62, 1.0), (11.64, 0.0)])
    am = 0.55 + 0.45 * np.sin(TWO_PI * 0.33 * ta + 0.6)
    add_stereo(bus, 0.78, norm_peak(nz * env_air[None, :] * am[None, :], 1.0), 0.012, 0.0)

    # gentle glass glints on chord changes in REVEAL
    for k, (tt, nm, g, pan) in enumerate([(3.58, "F6", 0.045, 0.35), (4.68, "G6", 0.042, -0.4),
                                          (2.46, "A5", 0.048, 0.25)]):
        add_stereo(bus, tt, glass_bell(tt, hz(nm), dur=2.4, decay=0.7, kind="glass", bright=0.8, seed=1050 + k), g, pan)

    # ---------------- HUSH: falling "law falls silent" bells F5 -> E5 -> D5 --
    # (12.23 / 12.43 / 12.63: whiteout-decay + afterglow; soft 22 ms attacks so
    #  they read as shimmer, never as transient accents during the pure hush)
    hush_bells = [(12.23, "F5", 0.086, -0.24, 1.15), (12.43, "E5", 0.083, 0.20, 1.10), (12.64, "D5", 0.088, 0.0, 1.25)]
    for k, (tt, nm, g, pan, dec) in enumerate(hush_bells):
        add_stereo(bus, tt, glass_bell(tt, hz(nm), dur=2.6, decay=dec, kind="celesta", bright=0.95,
                                       seed=1100 + k, attack=0.022), g, pan)
        # faint octave halo
        add_stereo(bus, tt + 0.012, glass_bell(tt + 0.012, hz(nm) * 2.0, dur=2.2, decay=dec * 0.65,
                                               kind="glass", bright=0.6, seed=1110 + k, attack=0.03), g * 0.24, -pan)
    # tiny high halo in the hush
    n_h = n_of(1.2)
    th = np.arange(n_h) / SR
    gh = 12.12 + th
    env_h = smooth_env(gh, [(12.12, 0.0), (12.42, 0.7), (12.75, 0.55), (13.05, 0.30), (13.28, 0.0)])
    hh = np.zeros((2, n_h))
    for k, (nm, g, rate, ph, pan) in enumerate([("D6", 0.6, 0.4, 0.2, -0.5), ("A6", 0.5, 0.28, 1.4, 0.5), ("D7", 0.2, 0.5, 2.2, 0.1)]):
        s = np.sin(TWO_PI * hz(nm) * th + ph) * (0.6 + 0.4 * np.sin(TWO_PI * rate * th + ph))
        gl, gr = pan_gains(pan)
        hh[0] += s * g * gl * 1.41421356
        hh[1] += s * g * gr * 1.41421356
    add_stereo(bus, 12.12, norm_peak(hh * env_h[None, :], 1.0), 0.008, 0.0)

    # hush air ("the breath of space")
    n_ha = n_of(1.25)
    tha = np.arange(n_ha) / SR
    gha = 12.06 + tha
    env_ha = smooth_env(gha, [(12.08, 0.0), (12.36, 0.7), (12.72, 0.60), (13.02, 0.36), (13.24, 0.0)])
    hz_air = np.stack([shaped_noise(n_ha, g_band(350.0, 2300.0, 1.6), 1300 + c) for c in range(2)])
    add_stereo(bus, 12.08, norm_peak(hz_air * env_ha[None, :], 1.0), 0.018, 0.0)


# ----------------------------------------------------------------------------
# build: PERCUSSION (heartbeat, taiko, kick, roll)
# ----------------------------------------------------------------------------
def build_perc():
    bus = B["perc"]
    # reveal taiko pair
    add_mono(bus, T_REVEAL, taiko(T_REVEAL, pitch=52.0, decay=0.42, noise=0.5, seed=21), 0.85, 0.0)
    add_mono(bus, T_REVEAL + 0.014, taiko(T_REVEAL + 0.014, pitch=58.0, decay=0.30, noise=0.45, seed=22), 0.40, 0.36)

    # heartbeats in REVEAL (lub-dub)
    for k, (tt, g) in enumerate(zip(HEARTBEATS, [0.50, 0.54, 0.58])):
        add_mono(bus, tt, heartbeat_thump(82.0, 46.0, 0.085, seed=30 + 2 * k), g, 0.0)
        add_mono(bus, tt + 0.268, heartbeat_thump(76.0, 44.0, 0.068, seed=31 + 2 * k), g * 0.64, 0.0)

    # ---- DESCENT beats: kick + taiko, gently growing ------------------------
    desc_g = [0.66, 0.70, 0.76, 0.84, 0.94]
    pans = [0.0, -0.18, 0.14, -0.12, 0.18]
    for i, tt in enumerate(DESCENT_BEATS[:-1]):
        add_mono(bus, tt, kick(98.0, 48.0, 0.15, seed=40 + i), desc_g[i] * 0.98, 0.0)
        add_mono(bus, tt, taiko(tt, pitch=57.0 - 0.8 * i, decay=0.24, noise=0.35, seed=50 + i), desc_g[i] * 0.92, pans[i])
        add_mono(bus, tt + 0.01, taiko(tt + 0.01, pitch=63.0, decay=0.18, noise=0.3, seed=60 + i), desc_g[i] * 0.34, -pans[i])

    # ---- COLLAPSE: bigger beats, double-time offbeat toms --------------------
    collapse_g = [0.82, 0.85, 0.88, 0.90, 0.90, 0.90, 0.90, 0.93, 0.99]
    for i, tt in enumerate(COLLAPSE_BEATS):
        prog = i / (len(COLLAPSE_BEATS) - 1.0)
        ts = COLLAPSE_BEATS[i + 1] if i + 1 < len(COLLAPSE_BEATS) else 11.64
        g = collapse_g[i]
        add_mono(bus, tt, kick(108.0, 44.0, 0.17 + 0.03 * prog, seed=70 + i), g, 0.0)
        add_mono(bus, tt, taiko(tt, pitch=55.0 - 6.0 * prog, decay=0.25, noise=0.42, seed=80 + i), g * 0.90, 0.2 * (1 if i % 2 else -1))
        add_mono(bus, tt + 0.012, taiko(tt + 0.012, pitch=62.0 - 4.0 * prog, decay=0.19, noise=0.35, seed=90 + i), g * 0.36, -0.3 * (1 if i % 2 else -1))
        # offbeat tom from the second collapse beat
        if i >= 1:
            ot = tt + 0.5 * (ts - tt)
            add_mono(bus, ot, taiko(ot, pitch=72.0, decay=0.14, noise=0.5, seed=95 + i), 0.20 + 0.10 * prog, 0.3 * (-1 if i % 2 else 1))

    # ---- accelerating roll 10.60 -> 11.62 (16th -> 32nd feel) --------------
    roll_times = [10.88, 10.97, 11.05, 11.12, 11.18, 11.24, 11.29, 11.34, 11.38,
                  11.42, 11.46, 11.49, 11.52, 11.55, 11.575, 11.60, 11.625]
    for k, tt in enumerate(roll_times):
        prog = k / (len(roll_times) - 1.0)
        g = 0.17 + 0.31 * (prog ** 1.4)
        add_mono(bus, tt, roll_hit(seed=120 + k), g, 0.28 * (1 if k % 2 else -1))

    # ---- BLOOM: two soft heartbeats under the title (life remains) ---------
    for k, (tt, g) in enumerate([(13.31, 0.36), (13.64, 0.26)]):
        add_mono(bus, tt, heartbeat_thump(80.0, 46.0, 0.09, seed=140 + 2 * k), g, 0.0)
        add_mono(bus, tt + 0.285, heartbeat_thump(74.0, 44.0, 0.07, seed=141 + 2 * k), g * 0.6, 0.0)


# ----------------------------------------------------------------------------
# build: OSTINATO + TICKS + EQUATION MALLET ARP
# ----------------------------------------------------------------------------
def build_ostinato():
    bus = B["ostinato"]
    # ---- DESCENT: 16th bass ostinato (root, root, fifth, root) + mallet arp -
    bass_vel = [1.0, 0.46, 0.78, 0.50]
    arp_vel = [1.0, 0.66, 0.82, 0.72]
    arp_pan = [-0.32, 0.30, -0.12, 0.42]
    for b in range(5):
        cn = DESCENT_CHORDS[b]
        bs = DESCENT_BEATS[b]
        prog = b / 4.0
        for m in range(4):
            tt = bs + 0.15 * m
            root, fifth = CHORDS[cn]["bass"]
            bn = root if m != 2 else fifth
            add_mono(bus, tt, pluck_bass(hz(bn), 0.33, drive=1.7 + 0.3 * prog, bright=0.42 + 0.2 * prog,
                                         seed=1500 + 10 * b + m), (0.54 + 0.12 * prog) * bass_vel[m], 0.0)
            an = CHORDS[cn]["arp"][m]
            add_stereo(bus, tt, mallet(hz(an), decay=0.23, bright=0.80, seed=1600 + 10 * b + m),
                       (0.180 + 0.050 * prog) * arp_vel[m], arp_pan[m])
        # 8th-note ticks on the offbeat + soft 16th shaker from beat 3
        for m in (2,):
            add_mono(bus, bs + 0.15 * m, tick(pitch=1.0, seed=1700 + b * 4 + m), 0.105 + 0.035 * prog, 0.45 if b % 2 else -0.45)
        if b >= 2:
            for m in range(4):
                if m == 2:
                    continue
                add_mono(bus, bs + 0.15 * m, tick(pitch=1.14, seed=1710 + b * 4 + m), 0.058 + 0.02 * prog, -0.35 if m % 2 else 0.35)
        if b >= 2:
            for m in range(4):
                add_mono(bus, bs + 0.15 * m, shaker(seed=1720 + b * 4 + m), 0.042 + 0.015 * prog, 0.5 if m % 2 else -0.5)

    # ---- COLLAPSE: 8th bass, 16th mallet arp, 16th ticks + shakers ----------
    for i, cn in enumerate(COLLAPSE_CHORDS):
        bs = COLLAPSE_BEATS[i]
        be = COLLAPSE_BEATS[i + 1] if i + 1 < len(COLLAPSE_BEATS) else 11.64
        prog = i / (len(COLLAPSE_CHORDS) - 1.0)
        step8 = (be - bs) / 2.0
        step16 = (be - bs) / 4.0
        root, fifth = CHORDS[cn]["bass"]
        # 8th bass: root, fifth
        for m in range(2):
            tt = bs + m * step8
            add_mono(bus, tt, pluck_bass(hz(root if m == 0 else fifth), 0.32,
                                         drive=1.9 + 0.5 * prog, bright=0.58 + 0.25 * prog,
                                         seed=1800 + 10 * i + m), 0.52 + 0.07 * prog, 0.0)
        # 16th mallet arp (transposed Equation motif)
        for m in range(4):
            tt = bs + m * step16
            if tt > 11.585:
                break
            an = CHORDS[cn]["arp"][m]
            add_stereo(bus, tt, mallet(hz(an), decay=0.19, bright=0.86 + 0.12 * prog, seed=1900 + 10 * i + m),
                       (0.170 + 0.035 * prog) * arp_vel[m], arp_pan[m] * (0.8 + 0.3 * prog))
            # octave sparkle from the F section onward
            if i >= 3:
                add_stereo(bus, tt, mallet(hz(an) * 2.0, decay=0.13, bright=0.7, seed=1910 + 10 * i + m),
                           (0.030 + 0.035 * prog) * arp_vel[m], -arp_pan[m])
        # 16th ticks, accelerating, growing
        for m in range(4):
            tt = bs + m * step16
            if tt > 11.60:
                break
            add_mono(bus, tt, tick(pitch=1.0 + 0.10 * prog, seed=1950 + 10 * i + m),
                     0.070 + 0.060 * prog, 0.5 if (i + m) % 2 else -0.5)
            add_mono(bus, tt, shaker(seed=1960 + 10 * i + m), 0.034 + 0.026 * prog, -0.45 if (i + m) % 2 else 0.45)
    # a final tick/shimmer rush on the roll (10.6 -> 11.62)
    k = 0
    tt = 10.62
    while tt < 11.60:
        u = (tt - 10.62) / (11.60 - 10.62)
        add_mono(bus, tt, tick(pitch=1.18, seed=1990 + k), 0.050 + 0.050 * u, 0.55 if k % 2 else -0.55)
        add_mono(bus, tt, shaker(seed=2000 + k), 0.026 + 0.022 * u, -0.45 if k % 2 else 0.45)
        tt += 0.075 - 0.028 * u
        k += 1


# ----------------------------------------------------------------------------
# build: RISER / SWELLS
# ----------------------------------------------------------------------------
def noise_sweep(t0, t1, f_start, f_end, env_pts, gain=0.3, seed=0, tremolo=None, curve=1.5):
    """Stereo band-swept noise riser (band bank crossfaded by log-frequency)."""
    n = n_of(t1 - t0)
    t = np.arange(n, dtype=np.float64) / SR
    gt = t0 + t
    u = np.clip(t / max(t1 - t0, 1e-6), 0.0, 1.0)
    fc = f_start * (f_end / f_start) ** (u ** curve)
    centers = [140.0, 300.0, 640.0, 1350.0, 2800.0, 5200.0]
    raw = np.zeros((2, n), dtype=np.float64)
    wsum = np.zeros(n, dtype=np.float64)
    lf = np.log2(np.maximum(fc, 20.0))
    for bi, c in enumerate(centers):
        w = np.exp(-0.5 * ((lf - math.log2(c)) / 0.72) ** 2)
        wsum += w
        for ch in (0, 1):
            bz = shaped_noise(n, g_band(c * 0.55, c * 1.85, 2.0), seed + 101 * bi + 7 * ch)
            raw[ch] += bz * w
    raw /= np.maximum(wsum, 1e-9)[None, :]
    env = smooth_env(gt, env_pts)
    if tremolo is not None:
        r0, r1, dep = tremolo
        ph = TWO_PI * np.cumsum(np.linspace(r0, r1, n)) / SR
        env = env * (1.0 - dep * (0.5 - 0.5 * np.cos(ph)))
    raw *= env[None, :]
    return norm_peak(raw, 1.0) * gain


def gliss_riser(t0, t1, start_notes, semitones, env_pts, gain=0.2, seed=0, tremolo=(4.0, 14.0, 0.35)):
    """Tonal riser: detuned saw cluster gliding upward with accelerating
    tremolo and opening brightness; cut at the impact."""
    n = n_of(t1 - t0)
    t = np.arange(n, dtype=np.float64) / SR
    gt = t0 + t
    u = np.clip(t / max(t1 - t0, 1e-6), 0.0, 1.0)
    rng = np.random.default_rng(seed)
    raw = np.zeros((2, n), dtype=np.float64)
    for ni, nm in enumerate(start_notes):
        f0 = hz(nm)
        for v in range(2):
            det = (v - 0.5) * 7.0 + rng.uniform(-1.5, 1.5)
            cents = det + semitones * 100.0 * (u ** 1.75) + 6.0 * np.sin(TWO_PI * 5.3 * t + rng.uniform(0, TWO_PI))
            f = f0 * np.power(2.0, cents / 1200.0)
            s = saw_osc(f, phase0=rng.random())
            gl, gr = pan_gains((0.3 if ni % 2 else -0.3) + 0.15 * (v - 0.5))
            raw[0] += s * gl * 1.41421356
            raw[1] += s * gr * 1.41421356
    sh_d = spectral_shape(raw, g_mul(g_strings_body, g_lp(900.0, 2.0)))
    sh_b = spectral_shape(raw, g_mul(g_strings_body, g_lp(4200.0, 2.0)))
    bm = 0.25 + 0.75 * (u ** 1.5)
    y = sh_d * (1.0 - bm) + sh_b * bm
    ph = TWO_PI * np.cumsum(np.linspace(tremolo[0], tremolo[1], n)) / SR
    y *= 1.0 - tremolo[2] * (0.5 - 0.5 * np.cos(ph))
    env = smooth_env(gt, env_pts)
    y *= env[None, :]
    return norm_peak(y, 1.0) * gain


def build_riser():
    bus = B["riser"]
    # pre-reveal inhale 1.55 -> 2.30
    add_stereo(bus, 1.52, noise_sweep(1.52, 2.30, 170.0, 2100.0,
                                      [(1.52, 0.0), (1.86, 0.22), (2.12, 0.42), (2.265, 0.80), (2.30, 0.0)],
                                      gain=0.10, seed=3001, curve=1.6), 1.0, 0.0)

    # main sweep 5.4 -> 11.63 (air getting pulled toward the horizon)
    add_stereo(bus, 5.38, noise_sweep(5.38, 11.635, 120.0, 4300.0,
                                      [(5.38, 0.0), (6.2, 0.20), (7.2, 0.38), (8.4, 0.54), (9.6, 0.62),
                                       (10.6, 0.70), (11.2, 0.76), (11.52, 0.82), (11.615, 0.86), (11.635, 0.0)],
                                      gain=0.33, seed=3002, curve=1.35,
                                      tremolo=(1.5, 10.5, 0.30)), 1.0, 0.0)

    # tonal riser cluster: D3 A3 E4 F4 gliding up a fifth, 6.9 -> 11.63
    add_stereo(bus, 6.85, gliss_riser(6.85, 11.635, ["D3", "A3", "E4", "F4"], 7.0,
                                      [(6.85, 0.0), (8.0, 0.46), (9.0, 0.70), (10.0, 0.80), (10.8, 0.84),
                                       (11.35, 0.88), (11.61, 0.92), (11.635, 0.0)],
                                      gain=0.23, seed=3010, tremolo=(4.0, 14.5, 0.36)), 1.0, 0.0)

    # reverse-cymbal style noise swell into the hit (10.0 -> 11.63)
    add_stereo(bus, 9.95, noise_sweep(9.95, 11.635, 750.0, 6200.0,
                                      [(9.95, 0.0), (10.6, 0.16), (11.1, 0.40), (11.45, 0.64),
                                       (11.60, 0.78), (11.635, 0.0)],
                                      gain=0.16, seed=3003, curve=2.2), 1.0, 0.0)

    # inhale before the title bloom (12.98 -> 13.28), very soft; the picture's
    # afterglow stays unaccented until the title starts fading in at 13.14
    add_stereo(bus, 12.98, noise_sweep(12.98, 13.28, 360.0, 2700.0,
                                       [(12.98, 0.0), (13.10, 0.28), (13.20, 0.72), (13.27, 1.0), (13.31, 0.0)],
                                       gain=0.090, seed=3004, curve=1.8), 1.0, 0.0)


# ----------------------------------------------------------------------------
# build: IMPACT (11.64) and BLOOM (13.25) — the two poles of the film
# ----------------------------------------------------------------------------
def braam_hit(t0=11.64, dur=1.16):
    """Massive saturated low-brass braam: Dm + Phrygian Eb/Ab colour, growl,
    detuned saw stack, scoop, brightness bloom, hard hush release."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    gt = t0 + t
    rng = np.random.default_rng(4242)
    voices = [("D2", 1.00, 0.00), ("A2", 0.72, 0.10), ("D3", 0.88, -0.12),
              ("F3", 0.62, 0.22), ("A3", 0.56, -0.26), ("Eb4", 0.36, 0.32),
              ("Ab3", 0.26, -0.36), ("D4", 0.34, 0.15), ("D1", 0.50, 0.0)]
    raw = np.zeros((2, n), dtype=np.float64)
    for (nm, w, pan) in voices:
        f0 = hz(nm)
        for v in range(3):
            det = (v - 1) * 8.0 + rng.uniform(-2.0, 2.0)
            f = vib_freq(n, f0, det, 5.05, 4.0, rng.uniform(0, TWO_PI), 1.5, 0.25,
                         rng.uniform(0, TWO_PI), glide_cents=26.0, glide_tau=0.13)
            s = saw_osc(f, phase0=rng.random())
            p = pan + 0.17 * (v - 1)
            gl, gr = pan_gains(p)
            raw[0] += s * gl * 1.41421356 * w
            raw[1] += s * gr * 1.41421356 * w
    sh_b = spectral_shape(raw, g_mul(g_brass_body, g_lp(4700.0, 2.0), g_hp(42.0, 1.5)))
    sh_d = spectral_shape(raw, g_mul(g_brass_body, g_lp(680.0, 2.0)))
    bm = smooth_env(gt, [(11.636, 0.45), (11.70, 0.95), (11.86, 1.0), (11.97, 0.95), (12.05, 0.82),
                         (12.11, 0.62), (12.16, 0.38), (12.22, 0.2)])
    y = sh_d * (1.0 - bm) + sh_b * bm
    growl = 1.0 + 0.18 * np.sin(TWO_PI * 27.0 * t + 0.7) * (0.65 + 0.35 * np.sin(TWO_PI * 1.55 * t + 0.2))
    y *= growl
    y = norm_peak(y, 1.0)
    y = np.tanh(2.7 * y)
    # 11.64 hit -> sustains through the 11.86 whiteout onset -> blooms 12.0-12.12
    # -> ducks hard with the picture splice at 12.1667 -> gone by 12.8
    env = smooth_env(gt, [(11.636, 0.0), (11.647, 0.80), (11.668, 1.0), (11.82, 0.97),
                          (11.95, 0.97), (12.04, 0.95), (12.09, 0.82), (12.13, 0.48),
                          (12.17, 0.18), (12.21, 0.055), (12.35, 0.02), (12.55, 0.006), (12.80, 0.0)])
    y *= env
    return norm_peak(y, 1.0)


def sub_drop(t0=11.64, dur=3.0):
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    gt = t0 + t
    f = hz("D1") + (94.0 - hz("D1")) * np.exp(-t / 0.105) + 8.0 * np.exp(-t / 0.5) * 0.0
    ph = TWO_PI * np.cumsum(f) / SR
    y = np.sin(ph) + 0.17 * np.sin(2 * ph + 0.4) * np.exp(-t / 0.30)
    env = smooth_env(gt, [(11.637, 0.0), (11.648, 1.0), (11.75, 1.0), (11.95, 0.95),
                          (12.05, 0.92), (12.11, 0.84), (12.15, 0.58), (12.19, 0.22),
                          (12.24, 0.10), (12.45, 0.07), (12.75, 0.045), (13.05, 0.018), (13.32, 0.0)])
    y = np.tanh(1.75 * y * env)
    fo = min(n_of(0.2), n)
    y[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
    return norm_peak(y, 1.0)


def gong_hit(t0=11.64, dur=2.6, decay=0.78, base=hz("D2")):
    """Tam-tam / temple gong: low inharmonic cloud that rings through the hush."""
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    rng = np.random.default_rng(707)
    table = [(1.00, 1.00, 1.00), (1.47, 0.60, 0.88), (2.09, 0.46, 0.74), (2.56, 0.38, 0.62),
             (3.15, 0.30, 0.52), (3.92, 0.22, 0.42), (4.61, 0.17, 0.35), (5.50, 0.12, 0.28),
             (6.80, 0.08, 0.22), (8.40, 0.05, 0.18)]
    raw = np.zeros((2, n), dtype=np.float64)
    for (r, a, dsc) in table:
        f = base * r
        for sgn in (-1, 1):
            fd = f * (1.0 + 0.0022 * sgn) + 0.15 * sgn
            ph = rng.uniform(0, TWO_PI)
            sig = np.sin(TWO_PI * fd * t + ph) * np.exp(-t / (decay * dsc)) * a
            gl, gr = pan_gains(0.4 * sgn)
            raw[0] += sig * gl * 1.41421356
            raw[1] += sig * gr * 1.41421356
    raw *= (1.0 - np.exp(-t / 0.008))[None, :]
    env = smooth_env(t0 + t, [(11.638, 0.0), (11.652, 1.0), (11.9, 0.95), (12.06, 0.86),
                              (12.13, 0.60), (12.18, 0.26), (12.25, 0.12), (12.45, 0.08),
                              (12.7, 0.05), (13.1, 0.018), (13.55, 0.0)])
    raw *= env[None, :]
    fo = min(n_of(0.3), n)
    raw[:, -fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo)))
    return norm_peak(raw, 1.0)


def crash_hit(t0=11.64, dur=1.9):
    n = n_of(dur)
    t = np.arange(n, dtype=np.float64) / SR
    raw = np.zeros((2, n), dtype=np.float64)
    for ch in (0, 1):
        body = shaped_noise(n, g_mul(g_band(260.0, 6200.0, 1.4, tilt=-0.35), g_lp(7000.0, 2.0)), 3100 + ch)
        body *= (0.72 * np.exp(-t / 0.115) + 0.28 * np.exp(-t / 0.46))
        splash = shaped_noise(n, g_band(2400.0, 7800.0, 2.0), 3120 + ch) * np.exp(-t / 0.10) * 0.30
        raw[ch] = (body + splash) * (1.0 - np.exp(-t / 0.0032))
    env = smooth_env(t0 + t, [(11.638, 0.0), (11.648, 1.0), (11.88, 0.80), (12.04, 0.62),
                              (12.11, 0.42), (12.17, 0.20), (12.24, 0.05), (12.45, 0.015), (12.9, 0.0)])
    raw *= env[None, :]
    fo = min(n_of(0.2), n)
    raw[:, -fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo)))
    return norm_peak(raw, 1.0)


def build_impact():
    bus = B["impact"]
    t0 = T_IMPACT
    # 1) saturated braam
    add_stereo(bus, t0, braam_hit(t0), 0.62, 0.0)
    # 2) sub drop boom (mono, D1)
    add_mono(bus, t0, sub_drop(t0), 0.88, 0.0)
    # extra D1 weight under the 11.64-11.95 hit (lead polish note) + light 2nd harmonic
    add_mono(bus, t0 + 0.002, sub_note(t0 + 0.002, hz("D1"), 1.05, gain=0.30, attack=0.012, release=0.10,
                                        env_pts=[(11.64, 0.0), (11.668, 1.0), (11.86, 0.96), (11.96, 0.86),
                                                 (12.06, 0.62), (12.14, 0.30), (12.20, 0.08), (12.25, 0.05), (12.34, 0.0)],
                                        lfo_rate=0.5, lfo_depth=0.04, harm=(0.14, 0.04)), 1.0, 0.0)
    # and a D2 octave layer so the hit also has chest punch (60-120 Hz), not only sub
    add_mono(bus, t0 + 0.002, sub_note(t0 + 0.002, hz("D2"), 1.05, gain=0.24, attack=0.010, release=0.10,
                                        env_pts=[(11.64, 0.0), (11.668, 1.0), (11.86, 0.94), (11.96, 0.82),
                                                 (12.06, 0.58), (12.14, 0.28), (12.20, 0.08), (12.25, 0.05), (12.34, 0.0)],
                                        lfo_rate=0.5, lfo_depth=0.04, harm=(0.10, 0.03)), 1.0, 0.0)
    # 3) low gong that rings into the hush
    add_stereo(bus, t0, gong_hit(t0), 0.21, 0.0)
    # 4) dark crash / air blast
    add_stereo(bus, t0, crash_hit(t0), 0.20, 0.0)
    # 5) orchestral tutti stab (strings) + short choir "ah"
    ens_pts = [(t0 + 0.004, 0.0), (t0 + 0.018, 1.0), (t0 + 0.15, 0.90), (t0 + 0.30, 0.78),
               (t0 + 0.44, 0.70), (t0 + 0.52, 0.48), (t0 + 0.56, 0.22), (t0 + 0.60, 0.06),
               (t0 + 0.66, 0.0)]
    ens = np.zeros((2, n_of(0.66)), dtype=np.float64)
    for j, nm in enumerate(["D3", "A3", "D4", "F4", "A4", "D5"]):
        a = bowed(t0 + 0.004, hz(nm), 0.66, bright=0.86, voices=2, detune=7.0, vib_cents=6.0,
                  pan_spread=0.5, seed=3200 + j, env_pts=ens_pts)
        ens += a * (0.9 - 0.09 * j)
    add_stereo(bus, t0 + 0.004, norm_peak(ens, 1.0), 0.31, 0.0)
    cho_pts = [(t0 + 0.006, 0.0), (t0 + 0.03, 1.0), (t0 + 0.20, 0.86), (t0 + 0.36, 0.74),
               (t0 + 0.46, 0.62), (t0 + 0.52, 0.40), (t0 + 0.56, 0.16), (t0 + 0.61, 0.03),
               (t0 + 0.68, 0.0)]
    for j, nm in enumerate(["D4", "A4", "D5", "F5"]):
        add_stereo(bus, t0 + 0.006, choir(t0 + 0.006, hz(nm), 0.68, voices=3, vowel_from="ah", vowel_to="ah",
                                          pan_spread=0.7, seed=3250 + j, env_pts=cho_pts), 0.105, 0.0)
    # 6) huge taiko + kick + wide second taiko
    add_mono(bus, t0, taiko(t0, pitch=45.0, decay=0.60, noise=0.55, dur=2.4, seed=3301, drive=1.8), 0.70, 0.0)
    add_mono(bus, t0 + 0.012, taiko(t0 + 0.012, pitch=53.0, decay=0.36, noise=0.5, seed=3302, drive=1.7), 0.34, 0.34)
    add_mono(bus, t0, kick(124.0, 42.0, 0.22, dur=0.9, click=0.35, seed=3303), 0.50, 0.0)
    # 7) bright after-light shimmer stab (glass bells + air noise)
    for j, (nm, g, pan) in enumerate([("A5", 0.050, -0.35), ("D6", 0.055, 0.3), ("F6", 0.040, -0.15),
                                      ("A6", 0.042, 0.45), ("D7", 0.026, -0.4)]):
        add_stereo(bus, t0 + 0.002 + 0.004 * j, glass_bell(t0, hz(nm), dur=1.8, decay=0.55, kind="glass",
                                                          bright=1.0, seed=3350 + j), g, pan)
    nn = n_of(1.4)
    tn = np.arange(nn) / SR
    shim = np.stack([shaped_noise(nn, g_band(2600.0, 7800.0, 2.0), 3360 + c) for c in range(2)])
    shim *= ((1.0 - np.exp(-tn / 0.004)) * np.exp(-tn / 0.24))[None, :]
    add_stereo(bus, t0, norm_peak(shim, 1.0), 0.085, 0.0)

    # 8) WHITEOUT SWELL (11.84 -> 12.30): "the last light".  Open D-A-E choir,
    #    high trembling strings, glass glints and white air that swell into the
    #    12.0-12.2 whiteout peak and are ducked hard with the splice at 12.1667.
    wo_env = [(11.84, 0.0), (11.97, 0.50), (12.06, 0.92), (12.105, 1.0), (12.135, 0.96),
              (12.17, 0.78), (12.20, 0.38), (12.23, 0.07), (12.30, 0.0)]
    wo_choir_env = [(11.84, 0.0), (11.97, 0.46), (12.06, 0.90), (12.105, 1.0), (12.135, 0.94),
                    (12.17, 0.72), (12.20, 0.32), (12.23, 0.05), (12.28, 0.0)]
    for j, nm in enumerate(["D4", "A4", "D5", "E5", "A5", "D6"]):
        add_stereo(bus, 11.84, choir(11.84, hz(nm), 0.46, voices=3, vowel_from="oh", vowel_to="ah",
                                     pan_spread=0.72, seed=3400 + j,
                                     morph_pts=[(11.86, 0.2), (12.02, 0.8), (12.12, 1.0)],
                                     env_pts=wo_choir_env), 0.160 * (1.0 - 0.09 * j),
                   0.26 * (1 if j % 2 else -1))
    for j, nm in enumerate(["D4", "A4", "E5", "A5", "D6", "E6"]):
        add_stereo(bus, 11.84, bowed(11.84, hz(nm), 0.46, bright=0.92, voices=2, detune=8.0,
                                     vib_cents=7.0, pan_spread=0.55, seed=3420 + j, env_pts=wo_env),
                   0.220 * (1.0 - 0.10 * j), 0.3 * (1 if j % 2 else -1))
    nw = n_of(0.46)
    tw = np.arange(nw) / SR
    gw = 11.84 + tw
    env_w = smooth_env(gw, wo_env)
    sh_w = np.stack([shaped_noise(nw, g_band(2500.0, 8000.0, 2.0, tilt=-0.25), 3440 + c) for c in range(2)])
    sh_w *= env_w[None, :] * (0.65 + 0.35 * np.sin(TWO_PI * 21.0 * tw + 0.4))[None, :]
    add_stereo(bus, 11.84, norm_peak(sh_w, 1.0), 0.270, 0.0)
    for j, (tt, nm, g, pan) in enumerate([(12.00, "D6", 0.108, -0.3), (12.05, "A6", 0.112, 0.3),
                                          (12.10, "E7", 0.086, -0.1), (12.14, "A6", 0.066, 0.4)]):
        add_stereo(bus, tt, glass_bell(tt, hz(nm), dur=1.8, decay=0.62, kind="glass",
                                       bright=0.9, seed=3460 + j), g, pan)
    # tail gate after the picture splice (12.1667): cut the whiteout tail hard so
    # the 12.22-13.14 hush is genuinely quiet (the hall + bells carry it).
    tail_gate = smooth_env(T, [(11.60, 1.0), (12.09, 1.0), (12.13, 0.82), (12.17, 0.42),
                               (12.21, 0.14), (12.60, 0.13), (13.12, 0.13), (13.20, 0.13)])
    bus *= tail_gate[None, :]


def build_bloom():
    """Luminous D-major (Picardy third) title bloom: sub, warm strings, choir,
    horns, high shimmer, soft landing and the resolved Equation motif D-A-E-F#."""
    bus = B["bloom"]
    t0 = T_BLOOM

    # --- soft landing: gentle low bloom, not a hit -------------------------
    # Picture: title starts fading in 13.14, bloom peak 13.30, fully in 13.68.
    add_mono(bus, 13.22, sub_boom(13.22, gain=0.27, f_start=68.0, f_end=hz("D1"), decay=0.70, dur=2.0, drive=1.25), 1.0, 0.0)
    add_mono(bus, 13.22, taiko(13.22, pitch=52.0, decay=0.42, noise=0.28, dur=1.5, seed=3501, drive=1.15), 0.14, 0.0)

    # --- sub: D1 + D2 + A1 --------------------------------------------------
    e_sub = [(13.12, 0.0), (13.30, 0.54), (13.50, 0.90), (13.70, 0.97), (13.86, 1.0), (14.12, 0.98),
             (14.35, 0.90), (14.55, 0.76), (14.70, 0.52), (14.86, 0.20), (14.96, 0.0)]
    add_mono(bus, 13.12, sub_note(13.12, hz("D1"), 1.84, gain=0.48, attack=0.25, release=0.08, env_pts=e_sub,
                                  lfo_rate=0.17, lfo_depth=0.06, lfo_phase=0.2), 1.0, 0.0)
    add_mono(bus, 13.12, sub_note(13.12, hz("D2"), 1.84, gain=0.34, attack=0.25, release=0.08, env_pts=e_sub,
                                  lfo_rate=0.14, lfo_depth=0.06, lfo_phase=1.2, harm=(0.10, 0.02)), 1.0, 0.0)
    add_mono(bus, 13.12, sub_note(13.12, hz("A1"), 1.84, gain=0.14, attack=0.35, release=0.08, env_pts=e_sub,
                                  lfo_rate=0.19, lfo_depth=0.06, lfo_phase=2.2, harm=(0.08, 0.02)), 1.0, 0.0)

    # --- warm D-major strings (D2 A2 D3 A3 D4 F#4 A4 D5 F#5 A5) -------------
    bloom_env = [(13.12, 0.0), (13.30, 0.54), (13.50, 0.92), (13.68, 1.0), (13.84, 1.0), (14.12, 0.98),
                 (14.35, 0.90), (14.55, 0.76), (14.70, 0.52), (14.86, 0.20), (14.96, 0.0)]
    strings = [("D2", 0.170), ("A2", 0.140), ("D3", 0.150), ("A3", 0.120), ("D4", 0.112),
               ("F#4", 0.125), ("A4", 0.100), ("D5", 0.085), ("F#5", 0.068), ("A5", 0.048)]
    for j, (nm, g) in enumerate(strings):
        add_stereo(bus, 13.12, bowed(13.12, hz(nm), 1.84, bright=0.52, voices=3 if j < 5 else 2,
                                     detune=7.0, vib_cents=6.5, vib_rate=4.9 + 0.07 * j,
                                     pan_spread=0.64, seed=3600 + j, env_pts=bloom_env), g,
                   pan=0.2 * (1 if j % 2 else -1))

    # --- choir "aah": D3 A3 D4 F#4 A4 D5 F#5 --------------------------------
    choir_env = [(13.12, 0.0), (13.30, 0.50), (13.52, 0.92), (13.70, 1.0), (13.84, 1.0), (14.12, 0.98),
                 (14.35, 0.90), (14.55, 0.76), (14.70, 0.52), (14.86, 0.20), (14.96, 0.0)]
    for j, (nm, g) in enumerate([("D3", 0.052), ("A3", 0.048), ("D4", 0.056), ("F#4", 0.056),
                                 ("A4", 0.052), ("D5", 0.046), ("F#5", 0.038)]):
        add_stereo(bus, 13.12, choir(13.12, hz(nm), 1.84, voices=3 if j < 5 else 2, vowel_from="oo", vowel_to="ah",
                                     pan_spread=0.84, seed=3650 + j,
                                     morph_pts=[(13.12, 0.05), (13.56, 0.55), (13.86, 0.95), (14.25, 1.0), (14.7, 0.82)],
                                     env_pts=choir_env), g, pan=0.16 * (1 if j % 2 else -1))

    # --- high shimmer ("the gold light returns") ----------------------------
    n_sh = n_of(1.86)
    tsh = np.arange(n_sh) / SR
    gsh = 13.10 + tsh
    env_sh = smooth_env(gsh, [(13.10, 0.0), (13.30, 0.35), (13.60, 0.70), (13.84, 0.95), (14.10, 1.0),
                              (14.35, 0.90), (14.55, 0.74), (14.70, 0.50), (14.87, 0.18), (14.97, 0.0)])
    sh = np.zeros((2, n_sh), dtype=np.float64)
    for k, (nm, g, rate, ph, pan) in enumerate([("D6", 0.55, 0.29, 0.2, -0.85), ("F#6", 0.48, 0.37, 1.1, 0.85),
                                                ("A6", 0.42, 0.23, 2.0, -0.40), ("D7", 0.20, 0.41, 0.7, 0.55),
                                                ("E7", 0.10, 0.31, 1.8, -0.65), ("A5", 0.28, 0.33, 2.4, 0.60)]):
        s = np.sin(TWO_PI * hz(nm) * tsh + ph) + 0.5 * np.sin(TWO_PI * hz(nm) * 1.0008 * tsh + ph * 1.6)
        am = 0.62 + 0.38 * np.sin(TWO_PI * rate * tsh + ph)
        gl, gr = pan_gains(pan)
        sh[0] += s * am * gl * 1.41421356 * g
        sh[1] += s * am * gr * 1.41421356 * g
    add_stereo(bus, 13.10, norm_peak(sh * env_sh[None, :], 1.0), 0.046, 0.0)

    # warm air halo
    nz = np.stack([shaped_noise(n_sh, g_band(2800.0, 9500.0, 2.0, tilt=-0.2), 3700 + c) for c in range(2)])
    air_env = smooth_env(gsh, [(13.10, 0.0), (13.4, 0.4), (13.7, 0.8), (13.93, 1.0), (14.2, 0.9),
                               (14.5, 0.55), (14.75, 0.2), (14.95, 0.0)])
    add_stereo(bus, 13.10, norm_peak(nz * air_env[None, :], 1.0), 0.018, 0.0)
    # top "halo" air (5.2-11 kHz, wide, slow), extra shimmer in the 13.3-14.1 bloom
    hz_hi = np.stack([shaped_noise(n_sh, g_band(5200.0, 11000.0, 2.0, tilt=-0.15), 3720 + c) for c in range(2)])
    hi_env = smooth_env(gsh, [(13.30, 0.0), (13.62, 0.55), (13.90, 1.0), (14.15, 0.92), (14.45, 0.55),
                              (14.78, 0.12), (14.95, 0.0)])
    add_stereo(bus, 13.30, norm_peak(hz_hi * hi_env[None, :], 1.0), 0.020, 0.0)

    # --- the resolved Equation motif: D5 - A5 - E6 - F#6 on glass celesta ---
    # F#6 lands at 13.82 = the exact moment the tagline is fully in / title settles
    res_notes = [(13.34, "D5", 0.225, -0.24), (13.50, "A5", 0.220, 0.26),
                 (13.66, "E6", 0.212, -0.14), (13.82, "F#6", 0.255, 0.28),
                 (14.02, "A6", 0.105, 0.36), (14.15, "D6", 0.125, -0.20)]
    for k, (tt, nm, g, pan) in enumerate(res_notes):
        add_stereo(bus, tt, glass_bell(tt, hz(nm), dur=2.3, decay=0.78 if k < 4 else 0.55,
                                       kind="celesta", bright=0.95, seed=3800 + k), g, pan)
        # soft lower-octave celesta body for warmth on the four motif notes
        if k < 4:
            add_stereo(bus, tt + 0.004, mallet(hz(nm) * 0.5, decay=0.30, bright=0.55, seed=3820 + k), g * 0.22, -pan * 0.6)
            add_stereo(bus, tt + 0.006, glass_bell(tt, hz(nm) * 2.0, dur=1.8, decay=0.55, kind="glass",
                                                   bright=0.55, seed=3840 + k), g * 0.18, -pan)
    # announcement dyad right at the bloom downbeat
    for k, (nm, g, pan) in enumerate([("A5", 0.060, 0.2), ("D6", 0.066, -0.2)]):
        add_stereo(bus, 13.26, glass_bell(13.26, hz(nm), dur=2.6, decay=0.9, kind="glass", bright=0.8, seed=3860 + k), g, pan)


# ----------------------------------------------------------------------------
# SPECTACLE EDITION ADD-ONS
# ----------------------------------------------------------------------------
def build_spectacle():
    """Spectacle Edition add-ons on top of the v1 score (same cue grid, same 9 buses).

    A. INK: more magical air/sparkle — twinkles, a rising D6-A6-E7-F7 run into
       the reveal, a wide high-sine shimmer wash and airy magic dust.
    B. DESCENT: deeper pulse — offbeat war-drum toms + soft kick 16ths, D1/D2
       throb on the beat, octave mallet sparkle, tremolo high strings, brass
       power pulses.
    C. 9.18-11.64: JET IGNITION — inhale (9.18-9.56), white-hot ignition blast
       at 9.58, turbulent jet-roar bed with thruster flutter, turbine whine
       gliding up, jet sub thrust; second-stage noise sweep + octave gliss
       (10.18->11.635); bigger collapse: extra high choir/strings/brass,
       war-drum 16th fills, low-tom pickups and an air-scream riser.
    D. 11.64: heavier shockwave — shock rumble (D1 throb, 3.2/7.4 Hz AM)
       through the whiteout, downward-swept shock-ring noise blast, metallic
       high ring/glints, extra low taiko + kick, Dm+Eb brass power chord;
       lusher whiteout (F#5/A5/D6/F#6/A6 choir + strings + glints + white air).
    E. TITLE: more radiant D-major bloom — extra high choir/strings/horns,
       celestial D-F#-A glint cascade 13.70-14.56, wider/brighter shimmer,
       tail lift 14.45-14.90 for a longer luminous tail (fade stays 14.70->14.965).
    """
    T_ = T

    # ======================= A. INK — magical air & sparkle =================
    glass = B["glass"]
    twinkle = [
        (0.40, "A6", 0.040, -0.72, "glass", 0.55), (0.52, "D7", 0.030, 0.62, "celesta", 0.45),
        (0.70, "E7", 0.030, 0.30, "glass", 0.50), (0.86, "F7", 0.022, -0.55, "glass", 0.42),
        (1.06, "D7", 0.034, 0.70, "celesta", 0.50), (1.18, "A6", 0.032, -0.35, "glass", 0.55),
        (1.44, "E7", 0.030, 0.52, "glass", 0.50), (1.56, "F7", 0.024, -0.68, "celesta", 0.42),
        (1.76, "A6", 0.034, 0.20, "glass", 0.58), (1.90, "D7", 0.032, -0.50, "celesta", 0.50),
        (2.06, "E7", 0.034, 0.58, "glass", 0.48), (2.16, "A6", 0.030, -0.30, "celesta", 0.50),
        (2.21, "D7", 0.032, 0.12, "glass", 0.45),
    ]
    for k, (tt, nm, g, pan, kind, dec) in enumerate(twinkle):
        add_stereo(glass, tt, glass_bell(tt, hz(nm), dur=2.0, decay=dec, kind=kind, bright=0.9, seed=5000 + k), g, pan)
    # rising magical run into the reveal (D6 A6 E7 F7 D7), accelerating 1.94 -> 2.24
    for k, (tt, nm, g, pan) in enumerate([(1.94, "D6", 0.060, -0.40), (2.03, "A6", 0.060, 0.35), (2.11, "E7", 0.055, -0.20),
                                          (2.18, "F7", 0.050, 0.45), (2.24, "D7", 0.055, 0.00)]):
        add_stereo(glass, tt, glass_bell(tt, hz(nm), dur=2.2, decay=0.60, kind="celesta", bright=1.0, seed=5030 + k), g, pan)
    # wide high-sine shimmer wash for INK (0.33 -> 2.36)
    n_in = n_of(2.05)
    ti = np.arange(n_in) / SR
    gi = 0.33 + ti
    env_in = smooth_env(gi, [(0.33, 0.0), (0.8, 0.35), (1.5, 0.70), (2.0, 0.95), (2.27, 1.0), (2.36, 0.0)])
    shi = np.zeros((2, n_in))
    for k, (nm, g, rate, ph, pan) in enumerate([("D6", 0.50, 0.31, 0.2, -0.80), ("A6", 0.46, 0.47, 1.3, 0.80),
                                                ("E7", 0.28, 0.61, 2.4, -0.30), ("F7", 0.20, 0.37, 0.7, 0.55),
                                                ("A7", 0.12, 0.53, 1.9, -0.60)]):
        s = np.sin(TWO_PI * hz(nm) * ti + ph) + 0.5 * np.sin(TWO_PI * hz(nm) * 1.0011 * ti + ph * 1.9)
        am = 0.6 + 0.4 * np.sin(TWO_PI * rate * ti + ph)
        gl, gr = pan_gains(pan)
        shi[0] += s * am * gl * 1.41421356 * g
        shi[1] += s * am * gr * 1.41421356 * g
    add_stereo(glass, 0.33, norm_peak(shi * env_in[None, :], 1.0), 0.040, 0.0)
    # airy magic dust 3.2-9 kHz wisp with slow AM
    nz_in = np.stack([shaped_noise(n_in, g_band(3200.0, 9000.0, 2.0, tilt=-0.2), 5100 + c) for c in range(2)])
    am_in = 0.55 + 0.45 * np.sin(TWO_PI * 0.27 * ti + 0.5)
    add_stereo(glass, 0.33, norm_peak(nz_in * env_in[None, :] * am_in[None, :], 1.0), 0.022, 0.0)

    # ======================= B. DESCENT — deeper pulse ======================
    perc = B["perc"]
    ost = B["ostinato"]
    for i, tt in enumerate(DESCENT_BEATS[:-1]):
        prog = i / 4.0
        g = 0.30 + 0.14 * prog
        add_mono(perc, tt + 0.30, taiko(tt + 0.30, pitch=68.0 - 2.0 * prog, decay=0.16, noise=0.45, seed=5200 + i),
                 g, 0.32 if i % 2 else -0.32)
        add_mono(perc, tt + 0.15, kick(86.0, 46.0, 0.10, dur=0.55, click=0.18, seed=5220 + i), 0.26 + 0.10 * prog, 0.0)
    for k, (tt, pit, g) in enumerate([(8.10, 74.0, 0.26), (8.22, 80.0, 0.32), (8.32, 88.0, 0.38)]):
        add_mono(perc, tt, taiko(tt, pitch=pit, decay=0.13, noise=0.55, seed=5240 + k), g, -0.3 + 0.3 * k)
    # low D throb on each descent beat (sub bus, sidechained)
    for i, tt in enumerate(DESCENT_BEATS[:-1]):
        rootn = CHORDS[DESCENT_CHORDS[i]]["sub"][0]
        add_mono(B["sub"], tt, sub_note(tt, hz(rootn), 0.42, gain=0.42 + 0.05 * i, attack=0.012, release=0.12,
                                        lfo_rate=0.3, lfo_depth=0.05, harm=(0.16, 0.05)), 1.0, 0.0)
    # octave mallet sparkle from 6.6 + extra wide tremolo high strings + brass power pulses
    for b in range(5):
        if b < 2:
            continue
        bs = DESCENT_BEATS[b]
        cn = DESCENT_CHORDS[b]
        prog = b / 4.0
        for m in range(4):
            tt = bs + 0.15 * m
            an = CHORDS[cn]["arp"][m]
            add_stereo(ost, tt, mallet(hz(an) * 2.0, decay=0.14, bright=0.72, seed=5300 + 10 * b + m),
                       0.050 + 0.018 * prog, -([-0.32, 0.30, -0.12, 0.42][m]))
    dstr = {"Dm": ("D4", "A4", "D5"), "Bb": ("D4", "F4", "Bb4"), "C": ("E4", "G4", "C5")}
    for i, cn in enumerate(DESCENT_CHORDS):
        ts = DESCENT_BEATS[i] - 0.02
        te = DESCENT_BEATS[i + 1] + 0.04
        prog = i / 4.0
        for j, nm in enumerate(dstr[cn]):
            add_stereo(B["strings"], ts, bowed(ts, hz(nm), te - ts, bright=0.66 + 0.10 * prog, voices=2, detune=8.0,
                                               vib_cents=8.0, vib_rate=5.4, pan_spread=0.60, seed=5400 + 11 * i + j,
                                               tremolo=(7.0 + 2.0 * prog, 8.0 + 2.0 * prog, 0.26),
                                               env_pts=[(ts, 0.0), (ts + 0.10, 0.92), (te - 0.16, 0.90), (te, 0.0)]),
                       (0.048 + 0.020 * prog) * (1.0 - 0.1 * j), pan=0.3 * (1 if j % 2 else -1))
        for j, nm in enumerate(CHORDS[cn]["spicc"][:2]):
            add_stereo(B["brass_choir"], ts, brass(ts, hz(nm), 0.34, attack=0.02, release=0.13, bright=0.82,
                                                   voices=2, detune=6.0, growl=0.12, growl_rate=30.0, drive=1.8,
                                                   scoop_cents=28.0, seed=5450 + 13 * i + j,
                                                   env_pts=[(ts, 0.0), (ts + 0.024, 1.0), (ts + 0.10, 0.66),
                                                            (ts + 0.24, 0.16), (ts + 0.34, 0.0)]),
                       (0.055 + 0.055 * prog) * (1.0 - 0.15 * j), pan=0.22 * (1 if j % 2 else -1))

    # =================== C. JET IGNITION / WHOOSH 9.18 -> 11.64 =============
    riser = B["riser"]
    # C1: inhale 9.18 -> 9.56
    add_stereo(riser, 9.18, noise_sweep(9.18, 9.64, 320.0, 5200.0,
                                        [(9.18, 0.0), (9.38, 0.30), (9.52, 0.74), (9.60, 1.0), (9.66, 0.55), (9.80, 0.0)],
                                        gain=0.20, seed=5501, curve=1.9), 1.0, 0.0)
    # ignition blast at 9.58: white-hot downward-swept noise burst
    add_stereo(riser, 9.58, noise_sweep(9.58, 10.9, 5200.0, 260.0,
                                        [(9.58, 0.0), (9.60, 1.0), (9.66, 0.90), (9.82, 0.55), (10.15, 0.28),
                                         (10.6, 0.10), (10.9, 0.0)],
                                        gain=0.36, seed=5502, curve=0.8, tremolo=(22.0, 9.0, 0.25)), 1.0, 0.0)
    # jet roar bed: turbulent 95-2600 Hz noise, thruster flutter 27/30.5 Hz, slow swell 9.58 -> 11.63
    n_j = n_of(11.64 - 9.56)
    tj = np.arange(n_j) / SR
    gj = 9.56 + tj
    env_j = smooth_env(gj, [(9.56, 0.0), (9.59, 0.40), (9.64, 0.85), (9.9, 0.72), (10.4, 0.62),
                            (10.9, 0.78), (11.3, 0.90), (11.55, 1.0), (11.615, 1.0), (11.635, 0.0)])
    roar = np.zeros((2, n_j))
    for ch in (0, 1):
        for bi, (lo, hi, w) in enumerate([(95.0, 360.0, 0.55), (340.0, 1100.0, 0.42), (1000.0, 2600.0, 0.22)]):
            roar[ch] += w * shaped_noise(n_j, g_band(lo, hi, 1.5), 5520 + 11 * bi + 3 * ch)
    fl_l = 1.0 + 0.20 * np.sin(TWO_PI * 27.0 * tj + 0.5) * (0.65 + 0.35 * np.sin(TWO_PI * 1.3 * tj + 0.2))
    fl_r = 1.0 + 0.16 * np.sin(TWO_PI * 30.5 * tj + 1.3)
    roar[0] *= fl_l * (0.85 + 0.15 * np.sin(TWO_PI * 0.55 * tj + 0.4))
    roar[1] *= fl_r * (0.85 + 0.15 * np.sin(TWO_PI * 0.55 * tj + 2.4))
    roar *= env_j[None, :]
    add_stereo(riser, 9.56, norm_peak(roar, 1.0), 0.250, 0.0)
    # jet turbine whine: detuned saws gliding up a fourth, 12->20 Hz tremolo, 9.56 -> 11.635
    n_w = n_of(11.635 - 9.56)
    tw = np.arange(n_w) / SR
    u = np.clip(tw / (11.635 - 9.56), 0.0, 1.0)
    raw_w = np.zeros((2, n_w))
    for k, (nm, w) in enumerate([("A3", 0.9), ("E4", 0.65), ("A4", 0.5)]):
        f0 = hz(nm)
        for v in range(2):
            cents = (v - 0.5) * 8.0 + 500.0 * (u ** 1.6) + 9.0 * np.sin(TWO_PI * 6.0 * tw + k + v)
            f = f0 * np.power(2.0, cents / 1200.0)
            s = saw_osc(f, phase0=0.2 + 0.3 * v + 0.1 * k)
            gl, gr = pan_gains(0.35 * (1 if k % 2 else -1) + 0.12 * (v - 0.5))
            raw_w[0] += s * gl * 1.41421356 * w
            raw_w[1] += s * gr * 1.41421356 * w
    wh = spectral_shape(raw_w, g_mul(g_strings_body, g_lp(2400.0, 2.0), g_hp(180.0, 1.5)))
    wh *= 1.0 - 0.42 * (0.5 - 0.5 * np.cos(TWO_PI * np.cumsum(np.linspace(12.0, 20.0, n_w)) / SR))
    wh *= smooth_env(9.56 + tw, [(9.56, 0.0), (9.64, 0.30), (9.9, 0.55), (10.6, 0.72), (11.3, 0.90), (11.615, 1.0), (11.635, 0.0)])[None, :]
    add_stereo(riser, 9.56, norm_peak(wh, 1.0), 0.110, 0.0)
    # jet sub thrust at ignition (mono, riser bus)
    add_mono(riser, 9.58, sub_boom(9.58, gain=0.75, f_start=72.0, f_end=hz("D1"), decay=0.62, dur=2.0, drive=1.6), 1.0, 0.0)
    # C2: second stage 10.18 -> 11.635: big noise sweep + octave gliss cluster up an octave
    add_stereo(riser, 10.18, noise_sweep(10.18, 11.635, 160.0, 6200.0,
                                         [(10.18, 0.0), (10.6, 0.24), (11.0, 0.52), (11.35, 0.80), (11.55, 1.0),
                                          (11.615, 1.05), (11.635, 0.0)],
                                         gain=0.29, seed=5540, curve=1.6, tremolo=(5.0, 15.0, 0.25)), 1.0, 0.0)
    add_stereo(riser, 9.0, gliss_riser(9.0, 11.635, ["D3", "A3", "E4", "F4"], 12.0,
                                       [(9.0, 0.0), (9.8, 0.28), (10.4, 0.46), (11.0, 0.68), (11.4, 0.88),
                                        (11.61, 0.98), (11.635, 0.0)],
                                       gain=0.19, seed=5550, tremolo=(5.0, 16.0, 0.38)), 1.0, 0.0)
    add_stereo(riser, 10.9, noise_sweep(10.9, 11.635, 1800.0, 8500.0,
                                        [(10.9, 0.0), (11.25, 0.25), (11.5, 0.65), (11.61, 0.92), (11.635, 0.0)],
                                        gain=0.18, seed=5580, curve=1.8, tremolo=(8.0, 18.0, 0.22)), 1.0, 0.0)

    # C3: bigger COLLAPSE ensemble 9.0 -> 11.635: high choir, power brass, war-drum fills, pickups
    for i, cn in enumerate(COLLAPSE_CHORDS):
        ts = COLLAPSE_BEATS[i]
        te = COLLAPSE_BEATS[i + 1] if i + 1 < len(COLLAPSE_BEATS) else 11.635
        dur = min(te - ts, 0.60) + 0.06
        prog = i / (len(COLLAPSE_CHORDS) - 1.0)
        if i >= 1:
            for j, nm in enumerate(CHORDS[cn]["choir"][1:]):
                hf = hz(nm) * (2.0 if (j == 2 and hz(nm) < 520.0) else 1.0)
                add_stereo(B["brass_choir"], ts - 0.02, choir(ts - 0.02, hf, dur + 0.02, voices=3, vowel_from="ah", vowel_to="ah",
                                                             pan_spread=0.75, seed=5600 + 17 * i + j,
                                                             env_pts=[(ts - 0.02, 0.0), (ts + 0.07, 0.95),
                                                                      (ts + dur - 0.11, 0.86), (ts + dur, 0.0)]),
                           (0.062 + 0.050 * prog) * (1.0 - 0.1 * j), pan=0.25 * (1 if j % 2 else -1))
            for j, nm in enumerate([CHORDS[cn]["spicc"][0], CHORDS[cn]["spicc"][1]]):
                bf = hz(nm) / 2.0 if j == 0 else hz(nm)
                add_stereo(B["brass_choir"], ts, brass(ts, bf, dur, attack=0.04, release=0.14,
                                                       bright=0.76 + 0.08 * prog, voices=2, detune=7.0, growl=0.10,
                                                       growl_rate=29.0, drive=1.9, scoop_cents=24.0, seed=5650 + 19 * i + j,
                                                       env_pts=[(ts, 0.0), (ts + 0.07, 0.96), (ts + dur - 0.14, 0.88), (ts + dur, 0.0)]),
                           (0.100 + 0.070 * prog) * (1.0 - 0.2 * j), pan=0.18 * (1 if j % 2 else -1))
        if i >= 2:
            step = (te - ts) / 4.0
            for m in (1, 2, 3):
                tt = ts + m * step
                if tt > 11.59:
                    break
                gg = (0.22 + 0.25 * prog) * (1.0 if m == 2 else 0.72)
                add_mono(B["perc"], tt, taiko(tt, pitch=76.0 - 8.0 * prog, decay=0.11, noise=0.55, seed=5700 + 10 * i + m), gg,
                         0.34 * (1 if (i + m) % 2 else -1))
                add_mono(B["perc"], tt, kick(104.0, 46.0, 0.10, dur=0.55, click=0.3, seed=5720 + 10 * i + m), gg * 0.75, 0.0)
        if i >= 4:
            for tt, gg, pit in [(ts + 0.5 * (te - ts), 0.42, 62.0), (te - 0.11, 0.52, 58.0)]:
                if tt < 11.60:
                    add_mono(B["perc"], tt, taiko(tt, pitch=pit, decay=0.20, noise=0.55, seed=5750 + i + int(tt * 100)), gg, 0.0)

    # =============== D. HEAVIER 11.64 SHOCKWAVE + SUB RUMBLE =================
    imp = B["impact"]
    t0 = T_IMPACT
    # D1: shock rumble — D1 throb with 3.2 Hz + 7.4 Hz AM through the whiteout to ~12.0
    n_r = n_of(2.3)
    tr = np.arange(n_r) / SR
    gr = t0 + tr
    fr = hz("D1") + 5.5 * np.exp(-tr / 0.45) + 1.2 * np.sin(TWO_PI * 1.7 * tr)
    phr = TWO_PI * np.cumsum(fr) / SR
    rum = np.sin(phr) + 0.22 * np.sin(2 * phr + 0.4) + 0.10 * np.sin(3 * phr + 1.1)
    rum *= 1.0 + 0.22 * np.sin(TWO_PI * 3.2 * tr + 0.6) + 0.10 * np.sin(TWO_PI * 7.4 * tr + 0.2)
    env_r = smooth_env(gr, [(11.64, 0.0), (11.655, 1.0), (11.72, 1.0), (11.95, 0.88), (12.06, 0.66),
                            (12.16, 0.34), (12.22, 0.16), (12.40, 0.05), (12.75, 0.0)])
    rum = np.tanh(1.9 * rum * env_r)
    add_mono(imp, t0, norm_peak(rum, 1.0), 0.82, 0.0)
    # D2: shock-ring noise — outward downward-swept blast 11.64, wide, ~1.1 s
    add_stereo(imp, t0, noise_sweep(t0, 11.64 + 1.1, 6800.0, 180.0,
                                    [(11.638, 0.0), (11.65, 1.0), (11.72, 0.80), (11.9, 0.42), (12.08, 0.16), (12.3, 0.0)],
                                    gain=0.28, seed=5801, curve=0.8, tremolo=(16.0, 5.0, 0.28)), 1.0, 0.0)
    # D3: high metallic shock ring / glints (A D F A D F, 6 glass bells) + second shock taiko/kick
    for k, (nm, g, pan) in enumerate([("A5", 0.055, -0.45), ("D6", 0.065, 0.40), ("F6", 0.050, -0.20),
                                      ("A6", 0.055, 0.55), ("D7", 0.040, -0.60), ("F7", 0.022, 0.30)]):
        add_stereo(imp, t0 + 0.004 * k, glass_bell(t0, hz(nm), dur=2.4, decay=0.9, kind="glass", bright=1.0, seed=5820 + k), g, pan)
    add_mono(imp, t0 + 0.022, taiko(t0 + 0.022, pitch=42.0, decay=0.72, noise=0.5, dur=2.2, seed=5831, drive=1.9), 0.60, 0.0)
    add_mono(imp, t0 + 0.030, kick(130.0, 40.0, 0.25, dur=1.0, click=0.4, seed=5832), 0.46, 0.0)
    # D4: low brass power chord (Dm + Eb colour), 0.72 s decay, saturated
    for j, (nm, g) in enumerate([("D2", 0.098), ("A2", 0.078), ("D3", 0.098), ("F3", 0.072), ("A3", 0.065), ("Eb4", 0.039)]):
        add_stereo(imp, t0, brass(t0, hz(nm), 0.72, attack=0.016, release=0.16, bright=0.90, voices=2, detune=8.0,
                                  growl=0.17, growl_rate=26.0, drive=2.1, scoop_cents=30.0, seed=5840 + j,
                                  env_pts=[(t0, 0.0), (t0 + 0.022, 1.0), (t0 + 0.14, 0.90), (t0 + 0.34, 0.62),
                                           (t0 + 0.48, 0.30), (t0 + 0.60, 0.08), (t0 + 0.72, 0.0)]), g,
                   pan=0.22 * (1 if j % 2 else -1))
    # D5: lusher whiteout 12.0-12.2 — high choir, high strings, D-major glints, white air
    wo_env2 = [(11.88, 0.0), (12.0, 0.50), (12.08, 0.94), (12.12, 1.0), (12.145, 0.92), (12.18, 0.45),
               (12.215, 0.08), (12.28, 0.0)]
    for j, nm in enumerate(["F#5", "A5", "D6", "F#6", "A6"]):
        add_stereo(imp, 11.88, choir(11.88, hz(nm), 0.42, voices=3, vowel_from="oh", vowel_to="ah", pan_spread=0.8,
                                     seed=5860 + j, morph_pts=[(11.88, 0.2), (12.04, 0.85), (12.15, 1.0)],
                                     env_pts=wo_env2), 0.072 * (1.0 - 0.08 * j), 0.3 * (1 if j % 2 else -1))
    for j, nm in enumerate(["F#5", "A5", "D6", "F#6"]):
        add_stereo(imp, 11.88, bowed(11.88, hz(nm), 0.42, bright=0.95, voices=2, detune=8.0, vib_cents=7.0,
                                     pan_spread=0.6, seed=5880 + j, env_pts=wo_env2), 0.072 * (1.0 - 0.1 * j),
                   0.35 * (1 if j % 2 else -1))
    for k, (tt, nm, g, pan) in enumerate([(12.02, "F#6", 0.084, -0.40), (12.06, "A6", 0.090, 0.40), (12.09, "D7", 0.072, -0.10),
                                          (12.12, "F#7", 0.054, 0.30), (12.15, "A6", 0.066, -0.35)]):
        add_stereo(imp, tt, glass_bell(tt, hz(nm), dur=1.8, decay=0.65, kind="glass", bright=1.0, seed=5900 + k), g, pan)
    n_w2 = n_of(0.44)
    tw2 = np.arange(n_w2) / SR
    gw2 = 11.88 + tw2
    shw = np.stack([shaped_noise(n_w2, g_band(2400.0, 9500.0, 2.0, tilt=-0.2), 5920 + c) for c in range(2)])
    shw *= smooth_env(gw2, wo_env2)[None, :] * (0.62 + 0.38 * np.sin(TWO_PI * 23.0 * tw2 + 0.4))[None, :]
    add_stereo(imp, 11.88, norm_peak(shw, 1.0), 0.28, 0.0)

    # ============== E. MORE RADIANT TITLE BLOOM + LONGER TAIL ===============
    bl = B["bloom"]
    # E1: extra high choir D4..D6, very wide
    for j, (nm, g) in enumerate([("D4", 0.050), ("A4", 0.048), ("D5", 0.052), ("F#5", 0.050), ("A5", 0.042), ("D6", 0.036)]):
        add_stereo(bl, 13.14, choir(13.14, hz(nm), 1.80, voices=3, vowel_from="oo", vowel_to="ah", pan_spread=0.88,
                                    seed=6000 + j,
                                    morph_pts=[(13.14, 0.06), (13.58, 0.58), (13.9, 0.96), (14.28, 1.0), (14.95, 0.8)],
                                    env_pts=[(13.12, 0.0), (13.38, 0.42), (13.62, 0.78), (13.86, 0.98), (14.05, 1.0),
                                             (14.3, 0.96), (14.5, 0.88), (14.7, 0.66), (14.86, 0.26), (14.96, 0.0)]), g,
                   pan=0.28 * (1 if j % 2 else -1))
    # E2: extra high strings (D5 A5 D6 F#6 A6), wide
    for j, (nm, g) in enumerate([("D5", 0.070), ("A5", 0.060), ("D6", 0.052), ("F#6", 0.050), ("A6", 0.035)]):
        add_stereo(bl, 13.12, bowed(13.12, hz(nm), 1.84, bright=0.70, voices=2, detune=8.0, vib_cents=7.0,
                                    vib_rate=5.2, pan_spread=0.72, seed=6050 + j,
                                    env_pts=[(13.12, 0.0), (13.38, 0.38), (13.62, 0.76), (13.86, 0.98), (14.05, 1.0),
                                             (14.3, 0.96), (14.5, 0.88), (14.7, 0.66), (14.86, 0.26), (14.96, 0.0)]), g,
                   pan=0.36 * (1 if j % 2 else -1))
    # E3: warm horns / brass higher harmony + low F#2/D3
    for j, (nm, g) in enumerate([("F#2", 0.070), ("F#3", 0.065), ("A3", 0.060), ("D4", 0.062), ("F#4", 0.055), ("A4", 0.048)]):
        add_stereo(bl, 13.12, brass(13.12, hz(nm), 1.84, bright=0.48, voices=2, detune=6.0, growl=0.025,
                                    growl_rate=24.0, drive=1.3, scoop_cents=0.0, vib_cents=2.0, pan_spread=0.34,
                                    seed=6100 + j,
                                    env_pts=[(13.10, 0.0), (13.34, 0.44), (13.58, 0.82), (13.76, 0.96), (13.90, 1.0),
                                             (14.15, 0.98), (14.35, 0.93), (14.55, 0.84), (14.7, 0.62), (14.86, 0.24), (14.96, 0.0)]), g,
                   pan=0.18 * (1 if j % 2 else -1))
    # E4: celestial D-F#-A glint cascade 13.70 -> 14.56 (also rings through the tail)
    glints = [(13.70, "A6", 0.060, 0.40), (13.78, "D7", 0.050, -0.35), (13.86, "F#6", 0.060, 0.15),
              (13.96, "A6", 0.056, -0.45), (14.06, "D7", 0.052, 0.50), (14.16, "F#7", 0.032, -0.25),
              (14.26, "A6", 0.052, 0.30), (14.34, "D7", 0.050, -0.30), (14.42, "F#6", 0.058, 0.10),
              (14.50, "A6", 0.046, 0.42), (14.56, "D7", 0.040, -0.40)]
    for k, (tt, nm, g, pan) in enumerate(glints):
        add_stereo(bl, tt, glass_bell(tt, hz(nm), dur=2.4, decay=0.95, kind="celesta" if k % 2 else "glass",
                                      bright=0.95, seed=6150 + k), g, pan)
        if k < 6:
            add_stereo(bl, tt + 0.004, mallet(hz(nm) * 0.5, decay=0.34, bright=0.5, seed=6170 + k), g * 0.35, -pan * 0.6)
    # E5: brighter top shimmer + air halo (13.08 -> 14.97)
    n_sh2 = n_of(1.86)
    ts2 = np.arange(n_sh2) / SR
    gs2 = 13.08 + ts2
    env_s2 = smooth_env(gs2, [(13.08, 0.0), (13.34, 0.38), (13.6, 0.78), (13.86, 0.98), (14.08, 1.0), (14.3, 0.96),
                              (14.5, 0.88), (14.7, 0.66), (14.86, 0.26), (14.97, 0.0)])
    sh2 = np.zeros((2, n_sh2))
    for k, (nm, g, rate, ph, pan) in enumerate([("D6", 0.55, 0.29, 0.2, -0.90), ("F#6", 0.50, 0.37, 1.1, 0.90),
                                                ("A6", 0.46, 0.23, 2.0, -0.45), ("D7", 0.26, 0.41, 0.7, 0.60),
                                                ("E7", 0.12, 0.31, 1.8, -0.70), ("A5", 0.30, 0.33, 2.4, 0.65),
                                                ("F#7", 0.08, 0.51, 0.5, -0.15)]):
        s = np.sin(TWO_PI * hz(nm) * ts2 + ph) + 0.5 * np.sin(TWO_PI * hz(nm) * 1.0009 * ts2 + ph * 1.7)
        am = 0.62 + 0.38 * np.sin(TWO_PI * rate * ts2 + ph)
        gl, gr = pan_gains(pan)
        sh2[0] += s * am * gl * 1.41421356 * g
        sh2[1] += s * am * gr * 1.41421356 * g
    add_stereo(bl, 13.08, norm_peak(sh2 * env_s2[None, :], 1.0), 0.038, 0.0)
    nz2 = np.stack([shaped_noise(n_sh2, g_band(5200.0, 11500.0, 2.0, tilt=-0.15), 6200 + c) for c in range(2)])
    add_stereo(bl, 13.08, norm_peak(nz2 * env_s2[None, :], 1.0), 0.020, 0.0)
    # E6: longer luminous tail — gentle lift of the held bloom from 14.3 to the fade
    B["bloom"] *= smooth_env(T, [(13.0, 1.0), (14.28, 1.0), (14.42, 1.16), (14.60, 1.30), (14.76, 1.22),
                                 (14.90, 1.0), (14.97, 1.0)])[None, :]
    B["bloom"] *= 1.16

    # ---- G. section lifts: larger collapse build, heavier hit core, airier intro ----
    lift = smooth_env(T, [(8.40, 1.0), (8.62, 1.02), (9.10, 1.08), (10.0, 1.13), (11.0, 1.18),
                          (11.55, 1.22), (11.625, 1.22), (11.636, 1.0)])
    for nm, k in [("perc", 1.0), ("ostinato", 1.0), ("strings", 0.85), ("brass_choir", 0.90)]:
        B[nm] *= (1.0 + (lift - 1.0) * k)[None, :]
    B["impact"] *= smooth_env(T, [(11.0, 1.14), (12.14, 1.14), (12.20, 1.0), (13.2, 1.0)])[None, :]
    B["glass"] *= smooth_env(T, [(0.03, 1.28), (2.12, 1.28), (2.34, 1.0), (2.5, 1.0)])[None, :]
    # deeper pulse through the descent: perc / ostinato / sub gently lifted 5.4 -> 8.4
    dl = smooth_env(T, [(5.38, 1.0), (5.45, 1.08), (6.6, 1.10), (7.8, 1.15), (8.40, 1.17), (8.44, 1.0)])
    B["perc"] *= (1.0 + (dl - 1.0) * 1.0)[None, :]
    B["ostinato"] *= (1.0 + (dl - 1.0) * 0.8)[None, :]
    B["sub"] *= (1.0 + (dl - 1.0) * 0.9)[None, :]


# ----------------------------------------------------------------------------
# sidechain, sends, mixing, mastering
# ----------------------------------------------------------------------------
def apply_sidechain():
    """Felt sidechain: sub + pads duck under each kick / heartbeat."""
    times, depths = [], []
    for k, tt in enumerate(KICK_TIMES):
        times.append(tt)
        depths.append(0.24 + 0.05 * (k / max(len(KICK_TIMES) - 1, 1)))
    # reveal boom + heartbeats (lighter)
    times.append(T_REVEAL)
    depths.append(0.26)
    for tt in HEARTBEATS:
        times.append(tt)
        depths.append(0.15)
        times.append(tt + 0.268)
        depths.append(0.10)
    order = np.argsort(times)
    times = [times[i] for i in order]
    depths = [depths[i] for i in order]
    gain = duck_curve(T, times, depths, attack=0.006, release=0.13)
    amount = 1.0 - gain
    STRENGTH = {"sub": 1.0, "strings": 0.95, "brass_choir": 0.88, "glass": 0.42,
                "ostinato": 0.0, "perc": 0.0, "riser": 0.25, "impact": 0.0, "bloom": 0.0}
    for name in BUS_NAMES:
        st = STRENGTH[name]
        if st > 0:
            B[name] *= (1.0 - st * amount)[None, :]


SEND_HALL = {"sub": 0.035, "strings": 0.42, "brass_choir": 0.44, "glass": 0.62,
             "perc": 0.20, "ostinato": 0.15, "riser": 0.32, "impact": 0.40, "bloom": 0.62}
SEND_ROOM = {"sub": 0.0, "strings": 0.07, "brass_choir": 0.09, "glass": 0.0,
             "perc": 0.34, "ostinato": 0.26, "riser": 0.0, "impact": 0.15, "bloom": 0.0}
# bus -> (send gain, delay seconds, feedback)
SEND_DELAY = {"glass": (0.24, 0.42, 0.36), "ostinato": (0.14, 0.30, 0.34),
              "bloom": (0.21, 0.42, 0.36)}
BUS_GAIN = {"sub": 0.64, "strings": 1.10, "brass_choir": 1.12, "glass": 1.22, "perc": 1.10,
            "ostinato": 1.45, "riser": 1.00, "impact": 1.85, "bloom": 1.55}

EQ = g_mul(g_hp(23.0, 2.0),
           g_shelf(70.0, 0.6, high=False, width_oct=0.9),
           g_bump(260.0, 150.0, -1.4),
           g_shelf(8000.0, -2.0, high=True, width_oct=0.9),
           g_hp(26.0, 2.0))


# After the picture splice (12.1667) the whole EVENT return (dry + hall + room)
# is gated down so the 12.22-13.14 hush is genuinely quiet; the hall tail that
# escapes is about -26 dBFS RMS underneath three soft falling glass bells.
POST_GATE = {
    "impact": smooth_env(T, [(11.60, 1.0), (12.09, 1.0), (12.14, 0.86), (12.18, 0.62),
                             (12.22, 0.32), (12.45, 0.28), (12.75, 0.24), (13.12, 0.22),
                             (13.20, 0.22)]),
}


def build_bus_outputs():
    """Per-bus linear prints (dry + its own sends/delay) -> dict name -> (2,N)."""
    t_start = time.time()
    hall = make_hall_ir(rt60=2.9, length=3.6, predelay=0.045, seed=11)
    room = make_room_ir(rt60=1.15, length=1.6, predelay=0.012, seed=23)
    outs = {}
    for name in BUS_NAMES:
        dry = B[name] * BUS_GAIN[name]
        out = dry.copy()
        sh = SEND_HALL[name]
        if sh > 0:
            out += sh * reverb_stereo(dry, hall, out_len=N)
        sr_ = SEND_ROOM[name]
        if sr_ > 0:
            out += sr_ * reverb_stereo(dry, room, out_len=N)
        if name in SEND_DELAY:
            sg, dly, fb = SEND_DELAY[name]
            out += sg * pingpong(dry, delay_s=dly, fb=fb, taps=6, first_gain=1.0,
                                 hpf=320.0, lpf=3600.0, out_len=N)
        if name in POST_GATE:
            out *= POST_GATE[name][None, :]
        outs[name] = out
        print(f"  bus {name:<12s} peak {peak_db(out):6.1f} dBFS  rms {rms_db(out):6.1f} dBFS  ({time.time()-t_start:.1f}s)")
    return outs


def limiter(x, ceiling_db=-1.0, lookahead_ms=4.0, release_ms=80.0):
    """Transparent look-ahead peak limiter (stereo-linked)."""
    c = amp_from_db(ceiling_db)
    pk = np.max(np.abs(x), axis=0)
    need = np.minimum(1.0, c / np.maximum(pk, 1e-12))
    L = max(2, n_of(lookahead_ms / 1000.0))
    n = len(need)
    if L < n:
        win = np.lib.stride_tricks.sliding_window_view(need, L)
        fut = np.empty(n, dtype=np.float64)
        fut[: n - L + 1] = win.min(axis=1)
        fut[n - L + 1:] = need[n - L + 1:].min()
    else:
        fut = np.minimum.accumulate(need[::-1])[::-1]
    rel = math.exp(-1.0 / (release_ms * 0.001 * SR))
    g = np.empty(n, dtype=np.float64)
    prev = 1.0
    for i in range(n):
        tgt = fut[i]
        if tgt < prev:
            prev = tgt
        else:
            prev = tgt + (prev - tgt) * rel
        g[i] = prev
    # 1.2 ms smoothing of the gain curve (keeps attack corners gentle)
    k = max(1, n_of(0.0012))
    kern = np.ones(k) / k
    gp = np.pad(g, (k // 2, k - 1 - k // 2), mode="edge")
    gs = np.convolve(gp, kern, mode="valid")[:n]
    # never let smoothing exceed the required gain
    gs = np.minimum(gs, g)
    return x * gs[None, :], gs


def master(outs, target_lufs=-14.0, ceiling_db=-1.20, drive=1.20, verbose=True):
    """Sum buses -> master EQ -> fades -> gain staging through soft saturation
    and look-ahead limiter to hit target integrated loudness and ceiling."""
    mix = np.zeros((2, N), dtype=np.float64)
    for name in BUS_NAMES:
        mix += outs[name]
    eq = spectral_shape(mix, EQ)
    pre_peak = peak_db(eq)
    pre_lufs = lufs_integrated(eq)

    # edge fades: zero before 0.05, smooth in; final fade 14.55 -> 14.92, zero after 14.93
    mask = np.ones(N, dtype=np.float64)
    fi = n_of(0.05)
    mask[:fi] = 0.0
    a = n_of(0.16)
    mask[fi:fi + a] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, a))
    t_f0 = 14.70
    t_f1 = 14.965
    i0, i1 = n_of(t_f0), n_of(t_f1)
    mask[i0:i1] = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, i1 - i0))
    mask[i1:] = 0.0
    eq *= mask[None, :]

    g = amp_from_db(target_lufs - pre_lufs)
    best = None
    for it in range(7):
        y = eq * g
        # tanh saturation without /drive: retains the +1.6 dB small-signal lift,
        # saturates peaks toward 1.0, then the look-ahead limiter trims to ceiling.
        y = np.tanh(drive * y)
        pre_lim_pk = peak_db(y)
        y, gs = limiter(y, ceiling_db=ceiling_db, lookahead_ms=4.0, release_ms=80.0)
        L = lufs_integrated(y)
        pk = peak_db(y)
        if verbose:
            print(f"  master iter {it}: gain {db_from_amp(g):+.2f} dB -> LUFS {L:.2f}, peak {pk:.2f} dBFS"
                  f" (pre-limit {pre_lim_pk:.2f}, limiter max {db_from_amp(float(gs.min())):.1f} dB,"
                  f" true-peak {true_peak_db(y):.2f})")
        err = target_lufs - L
        best = (g, y, L, pk)
        if abs(err) < 0.04:
            break
        g *= amp_from_db(err)
    g_final, y_final, L_final, pk_final = best
    return {
        "mix": y_final, "gain": g_final, "mask": mask, "eq": eq, "pre_peak": pre_peak,
        "pre_lufs": pre_lufs, "lufs": L_final, "peak": pk_final,
    }


# ----------------------------------------------------------------------------
# reporting
# ----------------------------------------------------------------------------
SECTIONS = [
    ("INK", 0.00, 2.30), ("REVEAL", 2.30, 5.40), ("DESCENT", 5.40, 8.40),
    ("COLLAPSE", 8.40, 11.64), ("IMPACT", 11.64, 12.22), ("HUSH", 12.22, 13.14),
    ("TITLE", 13.14, 14.70), ("TAIL", 14.70, 15.00),
]


def section_stats(x):
    out = []
    for nm, t0, t1 in SECTIONS:
        i0, i1 = n_of(t0), n_of(t1)
        seg = x[:, i0:i1]
        out.append({"name": nm, "t0": t0, "t1": t1, "rms_dbfs": round(rms_db(seg), 2),
                    "peak_dbfs": round(peak_db(seg), 2)})
    return out


def stereo_stats(x):
    L, R = x[0], x[1]
    mid = 0.5 * (L + R)
    side = 0.5 * (L - R)
    denom = math.sqrt(float(np.mean(L * L)) * float(np.mean(R * R)))
    corr = float(np.mean(L * R)) / denom if denom > 0 else 0.0
    return {
        "rms_dbfs": round(rms_db(x), 2),
        "peak_dbfs": round(peak_db(x), 2),
        "true_peak_dbtp": round(true_peak_db(x), 2),
        "crest_db": round(peak_db(x) - rms_db(x), 2),
        "lufs_integrated": round(lufs_integrated(x), 2),
        "side_mid_db": round(db_from_amp(rms(side)) - db_from_amp(rms(mid)), 2),
        "lr_correlation": round(corr, 3),
        "dc_offset": [round(float(np.mean(L)), 6), round(float(np.mean(R)), 6)],
        "clipped_samples": int(np.sum(np.abs(x) >= 0.9999)),
    }


def rms(x):
    return float(np.sqrt(np.mean(np.square(x))))


def band_energy_report(x, label=""):
    """Spectral balance per section: energy in six bands (dB relative to total)."""
    edges = [(20, 60), (60, 120), (120, 300), (300, 1000), (1000, 4000), (4000, 12000), (12000, 24000)]
    rows = []
    for nm, t0, t1 in SECTIONS[:-1]:
        seg = x[:, n_of(t0):n_of(t1)]
        m = seg.mean(axis=0)
        n = len(m)
        w = np.hanning(n)
        sp = np.abs(np.fft.rfft(m * w)) ** 2
        f = np.fft.rfftfreq(n, 1.0 / SR)
        tot = float(sp.sum()) + 1e-20
        row = {"name": nm}
        for lo, hi in edges:
            row[f"{lo}-{hi}"] = round(10 * math.log10(float(sp[(f >= lo) & (f < hi)].sum()) / tot + 1e-15), 1)
        rows.append(row)
    return rows


def shorten_sections(x, hop=0.4):
    """Short momentary loudness profile around key beats (0.4 s windows)."""
    times, l = short_term_loudness(x, win=0.4, hop=0.1)
    return [(round(float(t), 2), round(float(v), 1)) for t, v in zip(times, l)]


# ----------------------------------------------------------------------------
# main
# ----------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.dirname(HERE))
    ap.add_argument("--skip-stems", action="store_true")
    ap.add_argument("--skip-m4a", action="store_true")
    ap.add_argument("--tag", default="")
    args = ap.parse_args()
    root = os.path.abspath(args.root)
    audio_dir = os.path.join(root, "audio")
    sound_dir = os.path.join(root, "labs", "sound")
    out_dir = os.path.join(sound_dir, "spectacle")
    stem_dir = os.path.join(out_dir, "stems")
    for p in (audio_dir, sound_dir, out_dir, stem_dir):
        os.makedirs(p, exist_ok=True)

    t_all = time.time()
    print("== THE LAST EQUATION — SPECTACLE EDITION score ==")
    print("building layers...")
    t0 = time.time()
    build_sub(); print(f"  sub          {time.time()-t0:.1f}s"); t0 = time.time()
    build_strings(); print(f"  strings      {time.time()-t0:.1f}s"); t0 = time.time()
    build_brass_choir(); print(f"  brass_choir  {time.time()-t0:.1f}s"); t0 = time.time()
    build_glass(); print(f"  glass        {time.time()-t0:.1f}s"); t0 = time.time()
    build_perc(); print(f"  perc         {time.time()-t0:.1f}s"); t0 = time.time()
    build_ostinato(); print(f"  ostinato     {time.time()-t0:.1f}s"); t0 = time.time()
    build_riser(); print(f"  riser        {time.time()-t0:.1f}s"); t0 = time.time()
    build_impact(); print(f"  impact       {time.time()-t0:.1f}s"); t0 = time.time()
    build_bloom(); print(f"  bloom        {time.time()-t0:.1f}s"); t0 = time.time()
    build_spectacle(); print(f"  spectacle    {time.time()-t0:.1f}s"); t0 = time.time()

    apply_sidechain()
    print("reverb / delay / bus sums...")
    outs = build_bus_outputs()

    print("mastering...")
    m = master(outs)
    master_sig = m["mix"]

    # ---- verify & measure -------------------------------------------------
    st = stereo_stats(master_sig)
    print(json.dumps(st, indent=2))
    sec = section_stats(master_sig)
    for s in sec:
        print(f"  {s['name']:<11s} {s['t0']:5.2f}-{s['t1']:5.2f}  rms {s['rms_dbfs']:6.1f}  peak {s['peak_dbfs']:6.1f}")
    bands = band_energy_report(master_sig)
    print("band energy dB rel. total:")
    for r in bands:
        print("  ", r)

    # ---- write master WAVs -------------------------------------------------
    m24 = os.path.join(audio_dir, "soundtrack_spectacle.wav")
    write_wav24(m24, master_sig, dither=True, seed=2026)
    f32 = os.path.join(out_dir, "soundtrack_spectacle_f32.wav")
    write_wav_f32(f32, master_sig)
    print("wrote", m24, "and", f32)

    # ---- stems (post-EQ, post-gain, pre-saturation/limiter, floored) ------
    stem_files = []
    if not args.skip_stems:
        t0 = time.time()
        fade_mask = m["mask"]
        for k, name in enumerate(BUS_NAMES):
            stem = spectral_shape(outs[name], EQ) * m["gain"] * fade_mask[None, :]
            # tiny fade-in/out hygiene identical to master edges
            path = os.path.join(stem_dir, f"{k+1:02d}_{name}.wav")
            write_wav_f32(path, stem)
            stem_files.append({"file": os.path.relpath(path, root).replace("\\", "/"),
                               "bus": name, "peak_dbfs": round(peak_db(stem), 2),
                               "rms_dbfs": round(rms_db(stem), 2)})
        print(f"stems written ({time.time()-t0:.1f}s)")
        # stem sum consistency
        stem_sum = np.zeros((2, N))
        for k, name in enumerate(BUS_NAMES):
            stem = spectral_shape(outs[name], EQ) * m["gain"] * fade_mask[None, :]
            stem_sum += stem
        pre_lim_peak = peak_db(stem_sum)
        print("  stem sum peak:", round(pre_lim_peak, 2), "dBFS;  master peak:", round(peak_db(master_sig), 2))

    # ---- m4a 320k preview ---------------------------------------------------
    m4a = os.path.join(audio_dir, "soundtrack_spectacle_320.m4a")
    if not args.skip_m4a:
        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", m24,
               "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", "2",
               "-movflags", "+faststart", "-metadata", "title=THE LAST EQUATION — Spectacle Edition (Original Score)",
               "-metadata", "artist=THE LAST EQUATION", m4a]
        try:
            subprocess.run(cmd, check=True)
            print("wrote", m4a)
        except Exception as e:
            print("m4a encode failed:", e)

    # ---- report json -------------------------------------------------------
    lts_t, lts_l = short_term_loudness(master_sig, win=0.4, hop=0.1)
    st_t, st_l = short_term_loudness(master_sig, win=3.0, hop=0.25)
    report = {
        "title": "THE LAST EQUATION — Spectacle Edition score",
        "generated_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "sample_rate": SR, "channels": 2, "duration_s": DUR, "samples": N,
        "target": {"peak_ceiling_dbfs": -1.20, "target_lufs": -14.0},
        "stereo_stats": st,
        "mastered_stats": {**st,
                           "lufs_integrated": round(lufs_integrated(master_sig), 2),
                           "true_peak_dbtp": round(true_peak_db(master_sig), 2),
                           "sample_peak_dbfs": round(peak_db(master_sig), 2),
                           "rms_dbfs": round(rms_db(master_sig), 2)},
        "master_gain_db": round(float(db_from_amp(m["gain"])), 2),
        "pre_master": {"eq_peak_dbfs": round(m["pre_peak"], 2), "eq_lufs": round(m["pre_lufs"], 2)},
        "sections": sec,
        "band_energy_pct_db": bands,
        "momentary_loudness_400ms_hop100ms": [[round(float(t), 2), round(float(v), 1)] for t, v in zip(lts_t, lts_l)],
        "short_term_loudness_3s_hop250ms": [[round(float(t), 2), round(float(v), 1)] for t, v in zip(st_t, st_l)],
        "stems": stem_files,
        "cue_times": {"reveal": T_REVEAL, "descent": T_DESCENT, "collapse": T_COLLAPSE,
                      "impact": T_IMPACT, "hush": T_HUSH, "bloom": T_BLOOM,
                      "fade_start": 14.70, "zero_from": 14.965, "end": DUR},
        "render_seconds": round(time.time() - t_all, 1),
    }
    rep_path = os.path.join(out_dir, "mix_report.json")
    with open(rep_path, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2, ensure_ascii=False)
    print("wrote", rep_path)
    print(f"TOTAL {time.time()-t_all:.1f}s")


if __name__ == "__main__":
    main()
