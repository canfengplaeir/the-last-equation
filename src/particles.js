// ============================================================================
//  THE LAST EQUATION — SPECTACLE EDITION · glyph storm particle generator  (v2)
//  labs/membrane/spectacle/particles.js
//
//  Art direction (v2, after lead feedback): NOT confetti. A sparse, law-like
//  storm: ~62 % fine dust 2–8 px, ~29 % glyph tiles 12–36 px, ~9 % hero symbols
//  40–80 px (@4K) clustered into coherent Keplerian streams with dark gaps,
//  soft lower-opacity additivity, gold/ivory + pale steel-blue accents only,
//  faded inside the BH shadow, bottom arc faded before the title zone.
//
//  COHORTS (aCohort)
//    0  PEEL    5 coherent lifts off the codex torn edge → wind into the hole
//               birth 5.65..9.90 s, life 1.55..3.7 s; fade 11.05–11.85
//    1  INFALL  6 spiral streams (2 strands on each of the 3 law-vortex arms),
//               r 6.7..14.8 → 2.35, looping; active 4.3..12.0 s
//    2  HALO    afterimage ghost orbit: 4 grouped clusters at r 4.1..9.2,
//               very slow; active 12.20..15.0 s
//    3  SPARK   ambient dust riding the same streams (r 5.5..16.5); all film
//    4  RIM     hot tiny sparks on the photon ring (r 2.7..4.3); 2.2..12.1 s
//
//  ATTRIBUTE LAYOUT — one interleaved Float32Array, STRIDE = 16 floats (64 B):
//    f0..2   aPos0   world anchor: PEEL (x,y,sheetH) · INFALL (r0, y0, thetaJit)
//                     · HALO (r, theta0, y0) · SPARK (r, theta0, y0) · RIM (r, theta0, y0)
//    f3      aCohort  0..4
//    f4      aGlyph   glyph atlas cell 0..63, or -1 = ember dot
//    f5      aSize    glyph height in world units (rs); embers: diameter (rs)
//    f6      aBirth   PEEL: absolute birth time (s) · others: phase offset (s)
//    f7      aLife    PEEL: lifetime (s) · others: loop period (s)
//    f8..10  aColor   linear RGB tint
//    f11     aSeed    0..1
//    f12     aSpin    PEEL/INFALL: glyph rotation rad/s; HALO/SPARK/RIM: orbital omega rad/s
//    f13     aLane    INFALL/SPARK: stream index 0..5 (arm = lane%3, strand = lane/3)
//    f14     aLift    PEEL: lift/wind amplitude · INFALL: y wobble · HALO: breathing amp
//                     · SPARK: y drift amp · RIM: wobble amp
//    f15     aBright  brightness multiplier (pre-exposure radiance-ish)
//
//  The vertex shader evaluates position analytically from uTime → every temporal
//  sample (motion blur / AA) simply calls the draw again with tk; nothing is
//  simulated, no state, fully deterministic.
// ============================================================================

export const STRIDE = 16;
export const COHORT = Object.freeze({ PEEL: 0, INFALL: 1, HALO: 2, SPARK: 3, RIM: 4 });
export const DEFAULT_COUNTS = Object.freeze({ PEEL: 500, INFALL: 880, HALO: 300, SPARK: 660, RIM: 200 });
export const TOTAL_DEFAULT = 2540;

// ---- glyph ids (indices into the 8x8 glyph atlas, row-major) ---------------
export const GLYPH = Object.freeze({
  alpha: 0, beta: 1, gamma: 2, delta: 3, epsilon: 4, theta: 5, kappa: 6, lambda: 7,
  mu: 8, nu: 9, xi: 10, pi: 11, rho: 12, sigma: 13, tau: 14, phi: 15, chi: 16, psi: 17, omega: 18,
  Gamma: 19, Delta: 20, Lambda: 21, Sigma: 22, Phi: 23, Psi: 24, Omega: 25,
  partial: 26, nabla: 27, integral: 28, contour: 29, sum: 30, product: 31, infinity: 32,
  hbar: 33, equals: 34, plus: 35, minus: 36, times: 37, approx: 38, leq: 39, arrow: 40,
  tensor: 41, oplus: 42, in: 43, pm: 44, E: 45, m: 46, c: 47, g: 48, R: 49, S: 50, T: 51,
  x: 52, t: 53, d0: 54, d1: 55, d2: 56, d3: 57, d4: 58, d5: 59, d6: 60, d7: 61, d8: 62, d9: 63,
});

const GLYPHS_PEEL = [
  [26, 5], [27, 5], [28, 6], [30, 5], [32, 4], [33, 4], [17, 5], [24, 4], [25, 4], [15, 4],
  [22, 4], [23, 4], [5, 3], [7, 3], [13, 3], [18, 3], [16, 2], [20, 3], [21, 2], [0, 2], [1, 2],
  [2, 2], [3, 2], [4, 2], [6, 2], [8, 2], [9, 2], [10, 2], [11, 2], [12, 2], [14, 2],
  [45, 2], [46, 1], [47, 1], [48, 2], [49, 2], [50, 2], [51, 2], [34, 1], [37, 1], [38, 1],
  [40, 1], [41, 1],
];
const GLYPHS_INFALL = [
  [26, 6], [27, 6], [28, 7], [30, 6], [32, 5], [33, 4], [17, 4], [24, 3], [25, 3], [15, 4],
  [22, 4], [23, 3], [5, 4], [7, 4], [13, 4], [18, 3], [16, 2], [20, 3], [21, 2], [0, 2], [1, 2],
  [2, 2], [3, 2], [4, 2], [6, 2], [8, 2], [9, 2], [10, 2], [11, 2], [12, 2], [14, 2],
  [45, 2], [48, 2], [49, 2], [50, 2], [51, 2], [41, 1], [40, 1], [34, 1], [38, 1],
];
const GLYPHS_HALO = [
  [24, 8], [17, 7], [27, 7], [28, 8], [22, 7], [25, 7], [33, 6], [32, 6], [15, 6], [26, 6],
  [23, 5], [19, 5], [20, 5], [5, 5], [7, 5], [13, 5], [18, 5], [11, 4], [0, 4], [1, 4],
  [2, 4], [3, 4], [4, 4], [6, 4], [8, 4], [9, 4], [10, 4], [12, 4], [14, 4], [16, 4],
  [45, 4], [49, 4], [50, 4], [51, 4], [46, 3], [47, 3], [48, 3], [41, 3], [30, 4], [40, 3],
  [38, 3], [34, 3], [21, 3],
];
const GLYPHS_TINY = [
  [26, 4], [27, 4], [28, 4], [32, 3], [33, 3], [30, 3], [17, 2], [24, 2], [15, 2], [5, 2],
  [7, 2], [13, 2], [18, 2], [0, 2], [1, 2], [2, 2], [3, 2], [12, 2], [22, 2], [25, 2],
  [45, 2], [49, 2], [50, 2], [41, 2], [40, 1], [38, 1],
];

function pickWeighted(table, r) {
  let tot = 0;
  for (const t of table) tot += t[1];
  let x = r * tot;
  for (const t of table) { x -= t[1]; if (x <= 0) return t[0]; }
  return table[table.length - 1][0];
}

// linear RGB palette — gold / ivory + pale steel-blue accents only
const PAL = {
  gold: [1.00, 0.62, 0.24],
  amber: [1.00, 0.47, 0.14],
  ivory: [1.00, 0.86, 0.62],
  white: [1.00, 0.95, 0.84],
  steel: [0.52, 0.70, 0.90],
  pale: [0.74, 0.83, 0.95],
};

function pickTint(r, warmBias = 0.84) {
  if (r < warmBias * 0.50) return PAL.gold;
  if (r < warmBias * 0.82) return PAL.ivory;
  if (r < warmBias) return PAL.amber;
  if (r < warmBias + (1 - warmBias) * 0.62) return PAL.steel;
  return PAL.pale;
}

// deterministic PRNG (mulberry32)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- film geometry ports (keep in sync with src/shaders/scene.frag) ---------
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const sstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };

export function sheetXMin(y) {
  return 0.92 + 6.3 * sstep(0.2, 5.4, y) + 3.5 * sstep(5.4, 8.6, y)
    + 4.4 * sstep(-0.4, -7.2, y) + 0.09 * Math.sin(y * 1.1 + 0.7);
}
export function sheetH(x, y, t) {
  const collapse = sstep(8.4, 11.64, t);
  let z = 0.30 * x + 0.19 * y - 0.80;
  z += 0.64 * Math.sin(0.38 * x + 0.17 * y - 0.20 * t) + 0.27 * Math.sin(0.77 * y - 0.30 * x + 0.14 * t);
  z += 0.16 * Math.sin(1.45 * x + 0.85 * y + 0.30 * t) * sstep(0.0, 6.0, x);
  z += 1.55 * sstep(5.0, 10.5, y) * (0.62 + 0.38 * Math.sin(0.30 * x + 0.25 * t + 1.0));
  z += 0.55 * sstep(8.0, 16.0, x) * (0.6 + 0.4 * Math.sin(0.5 * y - 0.2 * t));
  const rr = Math.hypot(x - 1.35, y - 0.40);
  z -= 2.25 * Math.exp(-rr * rr / 12.0) * (0.85 + 0.15 * Math.sin(rr * 1.2 - 0.8 * t));
  const ang = Math.atan2(y - 0.5, x - 1.2);
  z += 0.30 * Math.sin(3.0 * ang - 0.85 * Math.log(Math.max(rr, 0.4)) + 0.35 * t) * sstep(10.0, 2.0, rr);
  z += collapse * 0.65 * Math.sin(2.1 * ang - 1.2 * Math.log(Math.max(rr, 0.3)) + 0.8 * t) * Math.exp(-rr * 0.14);
  return z;
}

// size classes (world units → target 4K px at typical cohort depth):
//   dust: 2–8 px  ·  tile: 12–36 px  ·  hero: 40–80 px  (at hero depth ~12: px≈193*size)
function sizeClasses(rnd, ember, tileMin, tileMax, heroMin, heroMax, dustMin, dustMax, heroFrac = 0.10) {
  if (ember) return dustMin + (dustMax - dustMin) * Math.pow(rnd(), 1.6);
  const u = rnd();
  if (u < heroFrac) return heroMin + (heroMax - heroMin) * rnd();
  return tileMin + (tileMax - tileMin) * Math.pow(rnd(), 1.2);
}

// ---- generator --------------------------------------------------------------
export function buildParticles(opts = {}) {
  const counts = { ...DEFAULT_COUNTS, ...(opts.counts || {}) };
  const seed = (opts.seed ?? 0xC0DE) >>> 0;
  const rnd = mulberry32(seed);
  const total = counts.PEEL + counts.INFALL + counts.HALO + counts.SPARK + counts.RIM;
  const data = new Float32Array(total * STRIDE);
  let p = 0;

  function push(a) {
    const o = p * STRIDE;
    data[o + 0] = a.pos[0]; data[o + 1] = a.pos[1]; data[o + 2] = a.pos[2];
    data[o + 3] = a.cohort; data[o + 4] = a.glyph; data[o + 5] = a.size;
    data[o + 6] = a.birth; data[o + 7] = a.life;
    data[o + 8] = a.color[0]; data[o + 9] = a.color[1]; data[o + 10] = a.color[2];
    data[o + 11] = a.seed; data[o + 12] = a.spin; data[o + 13] = a.lane;
    data[o + 14] = a.lift; data[o + 15] = a.bright;
    p++;
  }

  // ---------------------------------------------------------------- PEEL ----
  // 5 coherent lift columns off the torn inner edge of the page
  const peelCols = [-5.6, -2.6, 0.8, 4.0, 7.4];
  for (let i = 0; i < counts.PEEL; i++) {
    const col = i % 5;
    const y = peelCols[col] + (rnd() * 2 - 1) * 0.95;
    const xmin = sheetXMin(y);
    // tight band hugging the torn edge → coherent ribbons of lifting glyphs
    const x = xmin + 0.25 + 2.7 * Math.pow(rnd(), 1.5);
    const birth = 5.70 + 4.15 * Math.pow(rnd(), 0.9);
    const life = 1.55 + 2.05 * rnd();
    const z = sheetH(x, y, birth) + 0.02;
    const ember = rnd() < 0.52;
    const size = sizeClasses(rnd, ember, 0.060, 0.170, 0.24, 0.42, 0.010, 0.040, 0.22);
    const glyph = ember ? -1 : pickWeighted(GLYPHS_PEEL, rnd());
    const color = pickTint(rnd(), 0.88);
    push({
      pos: [x, y, z], cohort: 0, glyph, size, birth, life, color,
      seed: rnd(), spin: (rnd() - 0.5) * 1.1, lane: col,
      lift: 0.55 + 0.65 * rnd(), bright: (ember ? 0.62 : 0.50) + 0.70 * Math.pow(rnd(), 1.4),
    });
  }

  // -------------------------------------------------------------- INFALL ----
  // 6 streams = 2 strands on each of the 3 law-vortex arms
  for (let i = 0; i < counts.INFALL; i++) {
    const lane = i % 6;
    const r0 = 6.7 + 8.1 * Math.pow(rnd(), 0.85);
    const high = rnd() < 0.08;
    const y0 = high ? (rnd() < 0.5 ? -1 : 1) * (1.5 + 1.8 * rnd()) : (rnd() * 2 - 1) * Math.pow(rnd(), 0.55) * 1.25;
    const jit = (rnd() * 2 - 1) * 0.082;                          // tight to the stream ridge
    const life = 3.0 + 3.0 * rnd();
    const birth = rnd() * 6.0;
    const ember = rnd() < 0.55;
    const size = sizeClasses(rnd, ember, 0.055, 0.160, 0.22, 0.36, 0.010, 0.040, 0.22);
    const glyph = ember ? -1 : pickWeighted(GLYPHS_INFALL, rnd());
    const color = pickTint(rnd(), 0.86);
    push({
      pos: [r0, y0, jit], cohort: 1, glyph, size, birth, life, color,
      seed: rnd(), spin: (rnd() - 0.5) * 1.4, lane,
      lift: 0.18 + 0.42 * rnd(), bright: (ember ? 0.58 : 0.48) + 0.72 * Math.pow(rnd(), 1.3),
    });
  }

  // ---------------------------------------------------------------- HALO ----
  // 4 grouped ghost-orbit clusters at r 4.1..9.2, slow; upper/side arcs.
  const haloGroups = [
    { a: 2.20, r: 5.9 }, { a: 3.35, r: 7.4 }, { a: 4.75, r: 5.2 }, { a: 5.85, r: 8.2 },
  ];
  for (let i = 0; i < counts.HALO; i++) {
    const g = haloGroups[i % 4];
    const theta = g.a + (rnd() * 2 - 1) * 0.42;
    const r = Math.min(9.2, Math.max(4.1, g.r + (rnd() * 2 - 1) * 1.15));
    const y0 = (rnd() * 2 - 1) * 0.75;
    const dir = 1;                                                 // all drift the same way (ghost orbit)
    const omega = dir * (0.026 + 0.030 * rnd());                  // very slow
    const ember = rnd() < 0.06;
    const size = sizeClasses(rnd, ember, 0.130, 0.36, 0.44, 0.80, 0.020, 0.060, 0.28);
    const glyph = ember ? -1 : pickWeighted(GLYPHS_HALO, rnd());
    const color = pickTint(rnd(), 0.78);
    push({
      pos: [r, theta, y0], cohort: 2, glyph, size, birth: 0, life: 100, color,
      seed: rnd(), spin: omega, lane: 0,
      lift: 0.10 + 0.32 * rnd(), bright: (ember ? 0.68 : 0.60) + 0.58 * Math.pow(rnd(), 1.2),
    });
  }

  // --------------------------------------------------------------- SPARK ----
  // fine dust riding the same 6 streams (r 5.5..16.5), never a uniform fog
  for (let i = 0; i < counts.SPARK; i++) {
    const lane = i % 6;
    const r0 = 5.6 + 11.0 * Math.pow(rnd(), 0.9);
    const arm = lane % 3, strand = Math.floor(lane / 3);
    const armW = TAU / 3;
    const theta = (arm + 0.5 + (strand - 0.5) * 0.44) * armW + 2.20 * Math.log(6.5 / r0) + (rnd() * 2 - 1) * 0.16;
    const y0 = (rnd() * 2 - 1) * Math.pow(rnd(), 0.7) * 1.9;
    const life = 8.0 + 8.0 * rnd();
    const birth = rnd() * life;
    const ember = rnd() < 0.92;
    const size = ember ? 0.008 + 0.028 * Math.pow(rnd(), 1.7) : 0.050 + 0.070 * rnd();
    const glyph = ember ? -1 : pickWeighted(GLYPHS_TINY, rnd());
    const color = pickTint(rnd(), 0.84);
    push({
      pos: [r0, theta, y0], cohort: 3, glyph, size, birth, life, color,
      seed: rnd(), spin: (rnd() * 2 - 1) * 0.055, lane,
      lift: 0.25 + 0.95 * rnd(), bright: 0.42 + 0.8 * Math.pow(rnd(), 1.6),
    });
  }

  // ----------------------------------------------------------------- RIM ----
  for (let i = 0; i < counts.RIM; i++) {
    const r = 2.75 + 1.55 * rnd();
    const theta = rnd() * TAU;
    const y0 = (rnd() * 2 - 1) * (0.18 + 0.34 * rnd());
    const life = 1.4 + 1.6 * rnd();
    const birth = rnd() * life;
    const dir = rnd() < 0.92 ? 1 : -1;
    const omega = dir * (0.55 + 0.4 * rnd()) * Math.pow(6.0 / r, 1.5);
    const ember = rnd() < 0.86;
    const size = ember ? 0.010 + 0.026 * rnd() : 0.050 + 0.075 * rnd();
    const glyph = ember ? -1 : pickWeighted(GLYPHS_TINY, rnd());
    const warm = rnd();
    const color = warm < 0.40 ? PAL.gold : warm < 0.68 ? PAL.ivory : warm < 0.82 ? PAL.white : warm < 0.93 ? PAL.steel : PAL.pale;
    push({
      pos: [r, theta, y0], cohort: 4, glyph, size, birth, life, color,
      seed: rnd(), spin: omega, lane: 0,
      lift: 0.05 + 0.22 * rnd(), bright: 0.75 + 1.15 * Math.pow(rnd(), 1.3),
    });
  }

  return { data, count: p, stride: STRIDE, counts, seed };
}

export default buildParticles;
