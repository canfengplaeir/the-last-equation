// THE LAST EQUATION — picture timing / envelope functions.
// All times in seconds. Camera + beats come from camera.js (art department).
import { TIMELINE, sampleCamera, DURATION, FPS, FRAMES } from './camera.js';

export { DURATION, FPS, FRAMES, TIMELINE, sampleCamera };

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smoothstep = (a, b, x) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
export const smoothstep5 = (a, b, x) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * u * (u * (u * 6 - 15) + 10);
};
export const pulse = (t, a, b, c, d) => smoothstep(a, b, t) * (1 - smoothstep(c, d, t));

// Shot A = the continuous plunge (0..12.1667), Shot B = the high, silent afterimage.
export const SPLICE_T = TIMELINE.splice;

export function envelope(t) {
  const inShotA = t < SPLICE_T;

  // Codex: tears / funnel ripple / flow acceleration.
  const collapse = inShotA ? smoothstep(8.4, 11.64, t) : 0.42;
  const descent = smoothstep(5.40, 8.40, t);

  // Equatorial law-vortex: a ghost of the codex orbiting the hole.
  let vortex = 0.04 + 0.24 * smoothstep(5.4, 8.4, t) + 0.46 * smoothstep(8.4, 11.64, t) + 0.26 * smoothstep(11.64, 12.1667, t);
  if (!inShotA) vortex = 1.0;

  // Page presence. The page seeps out at the cut, leaving its orbit and embers.
  let sheetAmount = inShotA ? 1.0 : 0.62;
  if (!inShotA) sheetAmount = 0.62 * (1 - 0.25 * smoothstep(13.2, 14.7, t));

  // Prologue micro-line, title, tagline, master fades (frame-accurate, from art).
  const prologue = smoothstep(0.85, 1.25, t) * (1 - smoothstep(2.05, 2.45, t));
  const title = smoothstep(13.14, 13.68, t) * (1 - smoothstep(14.68, 14.96, t));
  const tagline = smoothstep(13.36, 13.82, t) * (1 - smoothstep(14.62, 14.92, t));
  const titleGlow = smoothstep(13.22, 13.72, t) * (1 - smoothstep(14.64, 14.95, t));
  const masterFade = smoothstep(0.0, 0.62, t) * (1 - smoothstep(14.70, 15.0, t));

  // Whiteout envelope returned by camera (0..1); peak = 1 at 12.00–12.20, clears 12.62.
  const whiteout = sampleCamera(t).whiteout;

  // A soft extra exposure / light bloom in the last heartbeats before the cut.
  const eventPush = smoothstep(11.20, 11.90, t) * (1 - smoothstep(12.05, 12.40, t));

  // Ambient embers floating through the foreground; sparse in the opening, denser in the collapse.
  const embers = 0.30 + 0.45 * smoothstep(2.0, 6.0, t) + 0.40 * smoothstep(8.4, 11.4, t);
  const embersAfter = 0.48 + 0.20 * smoothstep(13.0, 14.0, t);
  const emberGain = inShotA ? embers : embersAfter;

  // Deep-sky dust and stars brighten slightly with the reveal; calm in final.
  const skyGain = inShotA ? (0.55 + 0.45 * smoothstep(0.4, 3.0, t)) : 0.85;

  return { collapse, descent, vortex, sheetAmount, prologue, title, tagline, titleGlow, masterFade, whiteout, eventPush, emberGain, skyGain, inShotA };
}

// Exposure (linear) as a curve. Base exposure sits ~0.24; the final moments get a small lift and
// the whiteout is handled separately in the composite shader.
export function exposureAt(t) {
  let e = 0.235;
  e *= 0.80 + 0.20 * smoothstep(0.0, 1.2, t);
  e *= 0.94 + 0.12 * smoothstep(2.2, 3.4, t);
  e *= 1.0 + 0.11 * smoothstep(9.0, 11.9, t);
  if (t >= SPLICE_T) e = 0.300 + 0.02 * smoothstep(13.0, 14.4, t);
  return e;
}

// =============================================================================
// SPECTACLE EDITION envelopes — light bursts, warp, shockwaves, title shimmer.
// Everything is derived from the same locked beats so sound/camera stay in sync.
// =============================================================================
export function spectacle(t) {
  const inA = t < SPLICE_T;
  const e = envelope(t);
  const collapse = inA ? smoothstep(8.4, 11.64, t) : 0;
  const after = inA ? 0 : smoothstep(12.22, 13.05, t) * (1 - smoothstep(14.25, 14.92, t));
  const reveal = inA ? smoothstep(2.5, 4.0, t) * (1 - smoothstep(6.4, 8.2, t)) : 0;
  // Delayed event ramp: keep the black sun + hot ring crisp at 11.64–11.82; the
  // whiteout then owns 11.95–12.20. evLate replaces eventPush for optical energy.
  const evLate = inA ? smoothstep(11.58, 11.95, t) * (1 - smoothstep(12.05, 12.35, t)) : 0;
  const preEv = inA ? smoothstep(8.1, 10.0, t) * (1 - smoothstep(11.5, 12.0, t)) : 0;

  // Radial zoom/warp rush toward the singularity (scene composite multi-tap).
  const warp = inA
    ? Math.min(0.30, 0.07 * smoothstep(8.6, 10.5, t) * (1 - smoothstep(11.55, 12.0, t)) + 0.16 * evLate)
    : 0.05 * smoothstep(12.22, 12.55, t) * (1 - smoothstep(12.8, 13.15, t));

  // Radial lens-flare rays + starburst around the black sun.
  const flare = inA
    ? Math.min(0.85, 0.008 + 0.015 * reveal + 0.13 * preEv + 0.62 * evLate)
    : Math.min(0.30, 0.012 + 0.055 * after);

  // Shock rings: one at the 11.64 impact, one for the final title bloom.
  let shock1 = { mul: 0, amp: 0 };
  if (inA) {
    shock1 = {
      mul: 0.46 + 1.16 * smoothstep(11.64, 12.05, t),   // radius in frame-height units
      amp: smoothstep(11.62, 11.70, t) * (1 - smoothstep(11.86, 12.10, t)),
    };
  }
  let shock2 = { mul: 0, amp: 0 };
  if (!inA) {
    shock2 = {
      mul: 0.17 + 0.12 * smoothstep(13.18, 14.55, t),   // radius in frame-height units
      amp: 0.42 * smoothstep(13.18, 13.58, t) * (1 - smoothstep(14.25, 14.85, t)),
    };
  }

  // Dynamic optical energy: bloom, halation and anamorphic streak swell with the collapse.
  const inAmp = inA ? 1 : 0;
  const bloomMul = 1 + inAmp * (0.68 * smoothstep(8.2, 10.8, t) * (1 - smoothstep(11.65, 12.0, t)) + 1.35 * evLate)
                    + (inA ? 0 : 0.30 * after);
  const halationMul = 1 + inAmp * (0.32 * collapse + 1.25 * evLate) + (inA ? 0 : 0.55 * after);
  const streakMul = 1 + inAmp * (0.72 * smoothstep(8.2, 10.8, t) * (1 - smoothstep(11.7, 12.0, t)) + 2.1 * evLate)
                      + (inA ? 0 : 0.80 * after);

  // Title shimmer: a narrow golden light band sweeps across the letters left→right.
  const sweepAmp = smoothstep(13.36, 13.6, t) * (1 - smoothstep(14.32, 14.64, t));
  const sweep = smoothstep(13.42, 14.25, t);

  // Jets / cosmic energy envelope (used by the volumetric pass when present).
  const jets = inA
    ? Math.min(1, 0.06 * reveal + 0.34 * smoothstep(6.8, 9.2, t) * (1 - smoothstep(10.8, 11.8, t)) + 0.85 * smoothstep(9.0, 11.4, t) + 0.18 * e.eventPush)
    : Math.min(1, 0.82 + 0.18 * smoothstep(12.6, 13.6, t) - 0.10 * smoothstep(14.3, 14.9, t));
  // Glyph storm particle envelope (0..1): lifts after reveal, peaks at collapse/event, settles as orbit halo.
  const glyphs = inA
    ? Math.min(1, 0.18 * smoothstep(4.2, 6.6, t) + 0.55 * smoothstep(7.2, 9.6, t) + 0.35 * smoothstep(9.6, 11.3, t))
    : 0.86 + 0.14 * smoothstep(12.7, 13.6, t) - 0.18 * smoothstep(14.3, 14.85, t);
  const sparks = inA ? 0.45 + 0.55 * smoothstep(8.4, 11.2, t) : 0.7;
  // Lensed star arcs / Einstein ring gain: constant cold counterpoint, strongest after the event.
  const arcs = inA
    ? 0.55 + 0.22 * smoothstep(5.5, 8.8, t) + 0.22 * evLate
    : 0.86 + 0.14 * smoothstep(12.6, 13.4, t) - 0.12 * smoothstep(14.45, 14.85, t);
  // "Last equation" ghost-orbit arc: appears with the title bloom, holds, dissolves at the end.
  const arcA = smoothstep(13.24, 13.52, t) * (1 - smoothstep(14.55, 14.86, t));

  return { warp, flare, shock1, shock2, bloomMul, halationMul, streakMul, sweepAmp, sweep, jets, glyphs, sparks, arcs, arcA, evLate, after };
}

// Timeline markers for optional UI / docs.
export const BEAT_MARKERS = [
  { t: 0.0, name: 'INK' },
  { t: 2.3, name: 'REVEAL' },
  { t: 5.4, name: 'DESCENT' },
  { t: 8.4, name: 'COLLAPSE' },
  { t: 11.64, name: 'EVENT' },
  { t: 12.1667, name: 'AFTERIMAGE' },
  { t: 13.1, name: 'SILENCE' },
  { t: 15.0, name: 'END' },
];

// -----------------------------------------------------------------------------
// SPECTACLE EDITION — volumetric jets / accretion flares / lensed shock shell
// (from the lensing lab's spectacle pass; synced to the same locked beats)
// -----------------------------------------------------------------------------
export function spectacleAt(t) {
  const inShotA = t < SPLICE_T;
  let jet;
  if (inShotA) {
    const ignite = smoothstep(6.2, 8.6, t);
    const collapse = smoothstep(8.4, 11.64, t);
    const preEvent = smoothstep(11.15, 11.64, t);
    jet = ignite * (0.38 + 0.30 * collapse + 0.36 * preEvent);
  } else {
    jet = 0.78 + 0.10 * smoothstep(12.8, 13.8, t) - 0.16 * smoothstep(14.55, 15.0, t);
  }
  const heat = inShotA ? 0.55 + 0.55 * smoothstep(9.0, 11.64, t) : 0.64 + 0.10 * smoothstep(13.0, 14.2, t);
  const lowerLen = inShotA ? 30.0 : 4.6;
  const upperLen = inShotA ? 26.0 : 6.2;
  let flare;
  if (inShotA) {
    flare = 0.08 + 0.26 * smoothstep(5.4, 8.4, t) + 0.24 * smoothstep(8.4, 11.64, t) + 0.16 * smoothstep(11.05, 11.64, t);
  } else {
    flare = 0.20 * (1 - 0.35 * smoothstep(14.3, 15.0, t));
  }
  const shock = smoothstep(11.44, 11.68, t) * (1 - smoothstep(11.9, 12.35, t));
  const shockR = 2.25 + 5.2 * clamp01((t - 11.46) / 0.82);
  return { jet, heat, lowerLen, upperLen, flare, shock, shockR };
}
