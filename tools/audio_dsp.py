"""DSP primitives for THE LAST EQUATION procedural score.

Pure numpy (no scipy/soundfile). 48 kHz, deterministic.
Everything here is original, hand-written code: polyBLEP saws, zero-phase FFT
shaping, synthetic hall impulse responses + FFT convolution, ping-pong delay,
WAV I/O (24-bit PCM / float32), and a BS.1770-4 integrated-loudness meter.
"""
from __future__ import annotations

import math
import struct
import wave

import numpy as np

SR = 48000
TWO_PI = 2.0 * np.pi
EPS = 1e-12


# ----------------------------------------------------------------------------
# small utilities
# ----------------------------------------------------------------------------
def n_of(t: float) -> int:
    return int(round(t * SR))


def db_from_amp(a):
    return 20.0 * np.log10(np.maximum(np.abs(a), 1e-12))


def amp_from_db(d):
    return 10.0 ** (d / 20.0)


def rms(x) -> float:
    x = np.asarray(x, dtype=np.float64)
    return float(np.sqrt(np.mean(x * x))) if x.size else 0.0


def rms_db(x) -> float:
    return float(db_from_amp(rms(x)))


def peak_db(x) -> float:
    x = np.asarray(x, dtype=np.float64)
    return float(db_from_amp(np.max(np.abs(x)))) if x.size else -240.0


def smoothstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def smooth_env(t, pts):
    """Piecewise cosine-smoothed automation. pts = [(time, value), ...].

    Values are held flat before the first / after the last keyframe.
    """
    t = np.asarray(t, dtype=np.float64)
    ts = np.array([p[0] for p in pts], dtype=np.float64)
    vs = np.array([p[1] for p in pts], dtype=np.float64)
    if len(ts) == 1:
        return np.full(t.shape, vs[0])
    idx = np.clip(np.searchsorted(ts, t, side="right") - 1, 0, len(ts) - 2)
    span = np.maximum(ts[idx + 1] - ts[idx], 1e-9)
    u = np.clip((t - ts[idx]) / span, 0.0, 1.0)
    u = u * u * (3.0 - 2.0 * u)
    return vs[idx] + (vs[idx + 1] - vs[idx]) * u


def pan_gains(pan: float):
    """Constant-power pan, pan in [-1, 1]. Centre = (1/sqrt2, 1/sqrt2)."""
    p = float(np.clip(pan, -1.0, 1.0))
    th = (p + 1.0) * 0.25 * np.pi
    return math.cos(th), math.sin(th)


def add_mono(buf, t0: float, sig, gain: float = 1.0, pan: float = 0.0):
    """Add a mono signal into a stereo bus buffer at time t0 (seconds)."""
    i0 = n_of(t0)
    if i0 >= buf.shape[1]:
        return
    if i0 < 0:
        sig = sig[-i0:]
        i0 = 0
    i1 = min(buf.shape[1], i0 + len(sig))
    if i1 <= i0:
        return
    gl, gr = pan_gains(pan)
    seg = sig[: i1 - i0] * gain
    buf[0, i0:i1] += seg * gl
    buf[1, i0:i1] += seg * gr


def add_stereo(buf, t0: float, sig, gain: float = 1.0, pan: float = 0.0):
    """Add a (2, n) stereo signal into a stereo bus buffer."""
    i0 = n_of(t0)
    if i0 >= buf.shape[1]:
        return
    if i0 < 0:
        sig = sig[:, -i0:]
        i0 = 0
    i1 = min(buf.shape[1], i0 + sig.shape[1])
    if i1 <= i0:
        return
    gl, gr = pan_gains(pan)
    buf[0, i0:i1] += sig[0, : i1 - i0] * gain * (gl * math.sqrt(2.0))
    buf[1, i0:i1] += sig[1, : i1 - i0] * gain * (gr * math.sqrt(2.0))


def norm_peak(sig, target: float = 1.0, floor: float = 1e-9):
    p = float(np.max(np.abs(sig)))
    if p < floor:
        return sig
    return sig * (target / p)


# ----------------------------------------------------------------------------
# oscillators
# ----------------------------------------------------------------------------
def saw_osc(freq, n=None, phase0: float = 0.0, sr: int = SR):
    """PolyBLEP band-limited sawtooth. freq scalar or array of len n."""
    if np.isscalar(freq):
        ph = (phase0 + float(freq) * np.arange(n) / sr) % 1.0
        dt = np.full(n, float(freq) / sr)
    else:
        freq = np.asarray(freq, dtype=np.float64)
        n = len(freq)
        ph = (phase0 + np.concatenate(([0.0], np.cumsum(freq[:-1]))) / sr) % 1.0
        dt = np.maximum(freq / sr, 1e-7)
    y = 2.0 * ph - 1.0
    m = ph < dt
    if np.any(m):
        x = ph[m] / dt[m]
        y[m] -= 2.0 * x - x * x - 1.0
    m = ph > 1.0 - dt
    if np.any(m):
        x = (ph[m] - 1.0) / dt[m]
        y[m] -= x * x + 2.0 * x + 1.0
    return y


def sine_osc(freq, n=None, phase0: float = 0.0, sr: int = SR):
    if np.isscalar(freq):
        return np.sin(TWO_PI * float(freq) * np.arange(n) / sr + phase0)
    freq = np.asarray(freq, dtype=np.float64)
    return np.sin(TWO_PI * np.cumsum(freq) / sr + phase0)


def vib_freq(n, f0, detune_cents=0.0, vib_rate=5.0, vib_cents=7.0, vib_phase=0.0,
             drift_cents=2.0, drift_rate=0.21, drift_phase=0.0,
             glide_cents=0.0, glide_tau=0.08):
    """Frequency contour with vibrato, slow drift and optional onset glide."""
    t = np.arange(n, dtype=np.float64) / SR
    cents = np.full(n, float(detune_cents))
    if vib_cents:
        cents = cents + vib_cents * np.sin(TWO_PI * vib_rate * t + vib_phase)
    if drift_cents:
        cents = cents + drift_cents * np.sin(TWO_PI * drift_rate * t + drift_phase)
    if glide_cents:
        cents = cents + glide_cents * np.exp(-t / max(glide_tau, 1e-4))
    return f0 * np.power(2.0, cents / 1200.0)


# ----------------------------------------------------------------------------
# spectral shaping (zero-phase, FFT domain)
# ----------------------------------------------------------------------------
def spectral_shape(x, gain_fn, sr: int = SR):
    """Apply a real zero-phase magnitude response gain_fn(f) via FFT."""
    x = np.asarray(x, dtype=np.float64)
    n = x.shape[-1]
    X = np.fft.rfft(x, axis=-1)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    g = np.asarray(gain_fn(f), dtype=np.float64)
    return np.fft.irfft(X * g, n=n, axis=-1)


def g_lp(fc, order=2.0):
    return lambda f: 1.0 / np.sqrt(1.0 + (f / fc) ** (2.0 * order))


def g_hp(fc, order=2.0):
    return lambda f: 1.0 / np.sqrt(1.0 + (fc / np.maximum(f, 1e-3)) ** (2.0 * order))


def g_band(lo, hi, order=2.0, tilt=0.0):
    def fn(f):
        ff = np.maximum(f, 1e-3)
        g = 1.0 / np.sqrt(1.0 + (lo / ff) ** (2.0 * order)) / np.sqrt(1.0 + (ff / hi) ** (2.0 * order))
        if tilt:
            g = g * (np.maximum(ff, 20.0) / 1000.0) ** tilt
        return g
    return fn


def g_mul(*fns):
    def fn(f):
        g = np.ones_like(f, dtype=np.float64)
        for fn_i in fns:
            g = g * fn_i(f)
        return g
    return fn


def g_shelf(fc, gain_db, high=True, width_oct=1.0):
    """Gentle smooth shelf (zero-phase, logistic in log2 frequency)."""
    g = 10.0 ** (gain_db / 20.0)

    def fn(f):
        ff = np.maximum(f, 1e-3)
        u = np.log2(ff / fc) / max(width_oct, 1e-3)
        s = 1.0 / (1.0 + np.exp(-u * 2.0))
        if not high:
            s = 1.0 - s
        return 1.0 + (g - 1.0) * s
    return fn


def g_bump(fc, bw, gain_db):
    a = 10.0 ** (gain_db / 20.0) - 1.0

    def fn(f):
        return 1.0 + a * np.exp(-0.5 * ((f - fc) / bw) ** 2)
    return fn


def g_strings_body(f):
    """Bowed low-string body resonances: woody, dark, with a hint of bow bite."""
    ff = np.maximum(f, 1e-3)
    g = 1.0
    g = g + 0.85 * np.exp(-0.5 * ((ff - 255.0) / 150.0) ** 2)
    g = g + 0.55 * np.exp(-0.5 * ((ff - 540.0) / 210.0) ** 2)
    g = g + 0.42 * np.exp(-0.5 * ((ff - 1180.0) / 420.0) ** 2)
    g = g + 0.26 * np.exp(-0.5 * ((ff - 2350.0) / 650.0) ** 2)
    return g / np.sqrt(1.0 + (ff / 3000.0) ** 6)


def g_brass_body(f):
    """Low brass / braam formant: broad 400 Hz chest + 900 Hz snarl + 2 k bite."""
    ff = np.maximum(f, 1e-3)
    g = 0.45
    g = g + 1.15 * np.exp(-0.5 * ((ff - 380.0) / 230.0) ** 2)
    g = g + 1.00 * np.exp(-0.5 * ((ff - 860.0) / 330.0) ** 2)
    g = g + 0.72 * np.exp(-0.5 * ((ff - 1750.0) / 520.0) ** 2)
    g = g + 0.44 * np.exp(-0.5 * ((ff - 2850.0) / 650.0) ** 2)
    return g / np.sqrt(1.0 + (ff / 3700.0) ** 6)


def g_choir_formant(vowel="ah"):
    """Linear-magnitude vowel envelope applied on a saw ensemble."""
    VOWELS = {
        "oo": [(320.0, 70.0, 15.0), (760.0, 110.0, 9.5), (2450.0, 190.0, 2.0)],
        "oh": [(470.0, 85.0, 15.0), (850.0, 120.0, 10.0), (2600.0, 210.0, 3.0)],
        "ah": [(720.0, 110.0, 15.0), (1130.0, 140.0, 11.5), (2650.0, 250.0, 5.0),
               (3450.0, 320.0, 2.0)],
        "eh": [(560.0, 95.0, 14.5), (1700.0, 180.0, 8.5), (2600.0, 230.0, 3.5)],
    }
    specs = VOWELS[vowel]

    def fn(f):
        ff = np.maximum(f, 1e-3)
        g = 0.06
        for fc, bw, db in specs:
            g = g + (10.0 ** (db / 20.0)) * np.exp(-0.5 * ((ff - fc) / bw) ** 2)
        return g / np.sqrt(1.0 + (ff / 4300.0) ** 4)
    return fn


def shaped_noise(n, gain_fn, seed, normalize=True, sr: int = SR):
    """Deterministic noise shaped in the FFT domain (zero-phase)."""
    w = np.random.default_rng(seed).standard_normal(n)
    y = spectral_shape(w, gain_fn, sr=sr)
    if normalize:
        s = float(np.std(y))
        if s > 1e-12:
            y = y / s
    return y


def fft_convolve(x, h, out_len=None):
    """FFT convolution along the last axis; x/h 1-D or 2-D (channels first)."""
    x = np.asarray(x, dtype=np.float64)
    h = np.asarray(h, dtype=np.float64)
    n = x.shape[-1] + h.shape[-1] - 1
    nfft = 1 << int(math.ceil(math.log2(max(n, 2))))
    if x.ndim == 1:
        y = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(h, nfft), n=nfft)[:n]
    else:
        X = np.fft.rfft(x, nfft, axis=-1)
        H = np.fft.rfft(h, nfft, axis=-1)
        y = np.fft.irfft(X * H, n=nfft, axis=-1)[:, :n]
    if out_len is not None:
        y = y[..., :out_len]
    return y


# ----------------------------------------------------------------------------
# reverbs / delay
# ----------------------------------------------------------------------------
def make_hall_ir(rt60=2.9, length=3.6, predelay=0.045, seed=11, hpf=130.0,
                 lpf=9500.0, early=True):
    """Synthetic stereo concert-hall impulse response.

    Frequency-dependent decay (4 bands), decorrelated L/R, sparse early
    reflections, high-passed so the low end never turns to wash.  Unit energy.
    """
    n = n_of(length)
    t = np.arange(n, dtype=np.float64) / SR
    out = np.zeros((2, n), dtype=np.float64)
    bands = [
        (hpf, 430.0, rt60 * 1.08),
        (430.0, 1700.0, rt60),
        (1700.0, 4800.0, rt60 * 0.62),
        (4800.0, lpf, rt60 * 0.36),
    ]
    for bi, (lo, hi, rt) in enumerate(bands):
        gfn = g_band(lo, hi, order=1.6)
        for ch in (0, 1):
            w = shaped_noise(n, gfn, seed + 101 * bi + 37 * ch, normalize=False)
            env = np.exp(-6.9078 * t / rt)
            out[ch] += w * env
    # early reflections: sparse stereo taps over 8..95 ms
    rng = np.random.default_rng(seed + 999)
    if early:
        for k in range(16):
            dt = 0.008 + 0.085 * (k / 15.0) ** 1.35 + rng.uniform(-0.0015, 0.0015)
            i = int(dt * SR)
            if i >= n:
                continue
            g = (0.9 * math.exp(-dt / 0.045)) * rng.uniform(0.35, 1.0)
            pl = rng.uniform(-0.85, 0.85)
            gl, gr = pan_gains(pl)
            out[0, i] += g * gl * 12.0
            out[1, i] += g * gr * 12.0
    # tiny fade-in so the IR doesn't click, pre-delay
    fi = n_of(0.006)
    out[:, :fi] *= np.linspace(0.0, 1.0, fi) ** 2
    pd = n_of(predelay)
    if pd > 0:
        out = np.concatenate([np.zeros((2, pd)), out[:, :-pd]], axis=1)
    # unit energy per channel
    for ch in (0, 1):
        e = float(np.sqrt(np.sum(out[ch] ** 2)))
        if e > 0:
            out[ch] /= e
    out[:, -n_of(0.05):] *= np.linspace(1.0, 0.0, n_of(0.05)) ** 2
    return out


def make_room_ir(rt60=1.15, length=1.6, predelay=0.012, seed=23, hpf=110.0, lpf=7500.0):
    """Shorter, tighter 'scoring stage' IR for percussion / ostinato."""
    return make_hall_ir(rt60=rt60, length=length, predelay=predelay, seed=seed,
                        hpf=hpf, lpf=lpf, early=True)


def reverb_stereo(x, ir, out_len=None):
    """Convolve stereo x (2,n) with stereo IR (2,m), same-channel (decorrelated)."""
    x = np.asarray(x, dtype=np.float64)
    n = x.shape[-1]
    if out_len is None:
        out_len = n
    nfft = 1 << int(math.ceil(math.log2(max(n + ir.shape[1] - 1, 2))))
    X = np.fft.rfft(x, nfft, axis=-1)
    H = np.fft.rfft(ir, nfft, axis=-1)
    y = np.fft.irfft(X * H, n=nfft, axis=-1)[:, :out_len]
    # a touch of cross-feed makes the tail enveloping rather than 'dual mono'
    yl = 0.92 * y[0] + 0.14 * y[1]
    yr = 0.92 * y[1] + 0.14 * y[0]
    return np.stack([yl, yr], axis=0)


def pingpong(x, delay_s=0.45, fb=0.42, taps=5, first_gain=1.0, hpf=350.0,
             lpf=3800.0, out_len=None, wet=1.0):
    """Ping-pong echo. x can be mono (n,) or stereo (2,n); returns stereo."""
    if x.ndim == 2:
        m = 0.5 * (x[0] + x[1])
    else:
        m = np.asarray(x, dtype=np.float64)
    n = len(m)
    if out_len is None:
        out_len = n
    m = spectral_shape(m, g_mul(g_hp(hpf, 2.0), g_lp(lpf, 2.0)))
    out = np.zeros((2, out_len), dtype=np.float64)
    d = n_of(delay_s)
    g = first_gain
    for k in range(1, taps + 1):
        s = k * d
        if s >= out_len:
            break
        ch = (k - 1) % 2
        other = 1 - ch
        seg = m[: min(n, out_len - s)] * g
        out[ch, s: s + len(seg)] += seg * 0.78
        out[other, s: s + len(seg)] += seg * 0.32
        g *= fb
    return out * wet


# ----------------------------------------------------------------------------
# dynamics helpers
# ----------------------------------------------------------------------------
def soft_sat(x, drive=1.5):
    """tanh saturation that preserves small-signal gain (no accidental loudness)."""
    return np.tanh(drive * x) / drive


def duck_curve(t, times, depth=0.3, attack=0.005, release=0.13, hold=0.0):
    """Sidechain-style ducking envelope: 1.0 = no duck, 1-depth at the hit.

    Returns gain (not the amount). Each hit contributes (1 - depth*shape),
    taking the minimum over hits, with a short cosine attack and exponential
    release.  depth may be a scalar or per-hit array.
    """
    t = np.asarray(t, dtype=np.float64)
    gain = np.ones_like(t)
    for i, tk in enumerate(times):
        d = depth[i] if np.ndim(depth) else depth
        a = attack[i] if np.ndim(attack) else attack
        r = release[i] if np.ndim(release) else release
        m = (t >= tk) & (t < tk + 0.8)
        if not np.any(m):
            continue
        dt = t[m] - tk
        sh = smoothstep(np.clip(dt / max(a, 1e-4), 0.0, 1.0)) * np.exp(-np.maximum(dt - a - hold, 0.0) / r)
        gain[m] = np.minimum(gain[m], 1.0 - d * sh)
    return gain


def fade_edges(x, fade_in=0.0, fade_out=0.0):
    """Cosine edge fades along the last axis."""
    x = np.array(x, dtype=np.float64, copy=True)
    n = x.shape[-1]
    fi = min(n_of(fade_in), n)
    fo = min(n_of(fade_out), n)
    if fi > 0:
        w = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, fi))
        x[..., :fi] *= w
    if fo > 0:
        w = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fo))
        x[..., n - fo:] *= w
    return x


# ----------------------------------------------------------------------------
# metering: BS.1770-4 integrated loudness, true peak, stereo stats
# ----------------------------------------------------------------------------
def _k_weight(x, sr=SR):
    """BS.1770 K-weighting applied in the frequency domain (exact biquad response)."""
    x = np.asarray(x, dtype=np.float64)
    n = x.shape[-1]
    X = np.fft.rfft(x, axis=-1)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    z = np.exp(-2j * np.pi * f / sr)  # z^-1

    # stage 1: high-shelf pre-filter
    f0 = 1681.974450955533
    G = 3.999843853973347
    Q = 0.7071752369554196
    K = math.tan(math.pi * f0 / sr)
    Vh = 10.0 ** (G / 20.0)
    Vb = Vh ** 0.4996667741545416
    a0 = 1.0 + K / Q + K * K
    b = np.array([(Vh + Vb * K / Q + K * K) / a0, 2.0 * (K * K - Vh) / a0,
                  (Vh - Vb * K / Q + K * K) / a0])
    a = np.array([1.0, 2.0 * (K * K - 1.0) / a0, (1.0 - K / Q + K * K) / a0])
    H1 = (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)

    # stage 2: RLB high-pass
    f0 = 38.13547087602444
    Q = 0.5003270373238773
    K = math.tan(math.pi * f0 / sr)
    a0 = 1.0 + K / Q + K * K
    b = np.array([1.0 / a0, -2.0 / a0, 1.0 / a0])
    a = np.array([1.0, 2.0 * (K * K - 1.0) / a0, (1.0 - K / Q + K * K) / a0])
    H2 = (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)

    return np.fft.irfft(X * H1 * H2, n=n, axis=-1)


def short_term_loudness(x, sr=SR, win=3.0, hop=0.1):
    """Ungated momentary(400ms)/short-term(3s) loudness curve. Returns (times, lufs)."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[None, :]
    y = _k_weight(x, sr=sr)
    sq = y * y
    n = sq.shape[-1]
    cs = np.concatenate([np.zeros((sq.shape[0], 1)), np.cumsum(sq, axis=1)], axis=1)
    w = min(n_of(win), n)
    starts = np.arange(0, max(n - w + 1, 1), n_of(hop))
    times = (starts + w / 2.0) / sr
    z = np.zeros(len(starts))
    for i, s in enumerate(starts):
        z[i] = float(np.sum(cs[:, s + w] - cs[:, s]) / w)
    l = -0.691 + 10.0 * np.log10(np.maximum(z, 1e-20))
    return times, l


def lufs_integrated(x, sr=SR):
    """BS.1770-4 integrated loudness for stereo (L/R weights = 1)."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[None, :]
    y = _k_weight(x, sr=sr)
    sq = y * y
    n = sq.shape[-1]
    block = n_of(0.4)
    step = n_of(0.1)
    cs = np.concatenate([np.zeros((sq.shape[0], 1)), np.cumsum(sq, axis=1)], axis=1)
    starts = np.arange(0, max(n - block + 1, 1), step)
    z = np.zeros(len(starts))
    for i, s in enumerate(starts):
        z[i] = float(np.sum(cs[:, s + block] - cs[:, s]) / block)
    abs_gate = -70.0
    with np.errstate(divide="ignore"):
        l = -0.691 + 10.0 * np.log10(np.maximum(z, 1e-20))
    keep = l > abs_gate
    if not np.any(keep):
        return -120.0
    z_abs = float(np.mean(z[keep]))
    rel_gate = -0.691 + 10.0 * math.log10(z_abs) - 10.0
    keep2 = keep & (l > rel_gate)
    if not np.any(keep2):
        keep2 = keep
    z_rel = float(np.mean(z[keep2]))
    return float(-0.691 + 10.0 * math.log10(max(z_rel, 1e-20)))


def true_peak_db(x, oversample=4):
    """4x oversampled peak estimate (FFT zero-padding)."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[None, :]
    best = 0.0
    for ch in range(x.shape[0]):
        n = x.shape[1]
        X = np.fft.rfft(x[ch])
        Xp = np.zeros(n * oversample // 2 + 1, dtype=complex)
        Xp[: len(X)] = X
        y = np.fft.irfft(Xp, n=n * oversample) * oversample
        best = max(best, float(np.max(np.abs(y))))
    return float(db_from_amp(best))


def rms_window_db(x, t0, t1):
    i0, i1 = n_of(t0), min(n_of(t1), x.shape[-1])
    if i1 <= i0:
        return -240.0
    return rms_db(x[:, i0:i1])


# ----------------------------------------------------------------------------
# WAV I/O
# ----------------------------------------------------------------------------
def write_wav24(path, x, sr=SR, dither=True, seed=1234):
    """Write stereo float signal (2,n) as 24-bit PCM WAV (TPDF dither)."""
    x = np.asarray(x, dtype=np.float64)
    assert x.ndim == 2 and x.shape[0] == 2
    rng = np.random.default_rng(seed)
    d = (rng.random(x.shape) - rng.random(x.shape)) / 8388608.0 if dither else 0.0
    # keep true digital silence where the mix is silent (no dither floor in the tail)
    if dither:
        d = d * (np.abs(x) > 1e-7)
    pcm = np.round(np.clip(x + d, -1.0, 1.0) * 8388607.0).astype(np.int32)
    pcm = np.clip(pcm, -8388608, 8388607)
    arr = np.ascontiguousarray(pcm.T.astype("<i4"))
    b = arr.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(3)
        w.setframerate(sr)
        w.writeframes(b)


def read_wav(path):
    """Read 16/24/32-bit PCM or 32-bit float WAV -> (float64 array (nch,n), sr, info)."""
    with open(str(path), "rb") as fh:
        data = fh.read()
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("not a RIFF/WAVE file")
    pos = 12
    fmt = None
    raw = None
    while pos + 8 <= len(data):
        cid = data[pos: pos + 4]
        sz = struct.unpack("<I", data[pos + 4: pos + 8])[0]
        body = data[pos + 8: pos + 8 + sz]
        pos += 8 + sz + (sz & 1)
        if cid == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif cid == b"data":
            raw = body
    if fmt is None or raw is None:
        raise ValueError("WAV missing fmt/data chunk")
    tag, nch, sr, _, _, bits = fmt
    sw = bits // 8
    nf = len(raw) // (nch * sw)
    raw = raw[: nf * nch * sw]
    if tag == 3 and bits == 32:
        a = np.frombuffer(raw, dtype="<f4").astype(np.float64)
    elif tag == 3 and bits == 64:
        a = np.frombuffer(raw, dtype="<f8").astype(np.float64)
    elif tag == 1 and bits == 16:
        a = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    elif tag == 1 and bits == 24:
        u = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = u[:, 0] | (u[:, 1] << 8) | (u[:, 2] << 16)
        v = np.where(v >= 0x800000, v - 0x1000000, v)
        a = v.astype(np.float64) / 8388608.0
    elif tag == 1 and bits == 32:
        a = np.frombuffer(raw, dtype="<i4").astype(np.float64) / 2147483648.0
    else:
        raise ValueError(f"unsupported WAV format tag={tag} bits={bits}")
    a = a.reshape(-1, nch).T
    return a, sr, {"channels": nch, "sampwidth": sw, "bits": bits, "format": tag, "frames": nf}


def write_wav_f32(path, x, sr=SR):
    """Write stereo float32 WAV (WAVE_FORMAT_IEEE_FLOAT)."""
    x = np.asarray(x, dtype="<f4")
    assert x.ndim == 2 and x.shape[0] == 2
    data = x.T.tobytes()
    hdr = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(data), b"WAVE",
                      b"fmt ", 16, 3, 2, sr, sr * 8, 8, 32, b"data", len(data))
    with open(str(path), "wb") as fh:
        fh.write(hdr)
        fh.write(data)
