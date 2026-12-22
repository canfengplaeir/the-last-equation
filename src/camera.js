// ============================================================================
// THE LAST EQUATION — camera choreography (0.00 → 15.00 s @ 30 fps)
// ----------------------------------------------------------------------------
// Owner: art (task-4).  No dependencies.  Works as an ES module in the browser
// and in Node (>= 18).  Also attaches a read-only convenience global
// `globalThis.LAST_EQUATION_CAMERA` for classic <script> injection.
//
// World (locked with BRIEF.md / lead):
//   units rs = 1 · black hole at origin · accretion disk in y = 0 · +Y up
//   az = 0°  → camera on +Z.  az > 0 swings toward +X.
//   sky convention: +Z toward viewer at az=0, +X screen-right, +Y screen-up.
//
// AUTHORING MODEL (spherical orbit + camera-relative aim):
//   r      orbital distance from the BH (rs)
//   az     azimuth in degrees
//   elev   elevation above the disk plane in degrees
//   position = (r cos(elev) sin(az), r sin(elev), r cos(elev) cos(az))
//   aim:  target = d * rightH(az) + e * Y + f * fwdH(az)
//         rightH = ( cos az, 0, -sin az)      (horizontal screen-right)
//         fwdH   = (-sin az, 0, -cos az)      (horizontal, toward BH)
//         d      → slides the aim point to the right of the BH; this is what
//                  puts the BH at the left third (hero: d≈0.256·r → x≈0.345 W)
//         e      → raises/lowers the look-at point (world Y)
//         f < 0  → aim point closer to the camera than the BH (INK: on the sheet)
//   roll   degrees, + = horizon rises to the right (image content rotated CCW)
//   fov    vertical field of view, degrees (anamorphic large-format feel)
//   shake  0..1 tremor gain (deterministic multi-sine, peaks at the Event)
//
// INTERPOLATION:
//   position & target  → centripetal Catmull–Rom (Barry–Goldman, α = 0.5)
//   roll / fov / shake → monotone cubic Hermite (Fritsch–Carlson, no overshoot)
//   Shake is a deterministic sum of incommensurate sines (no RNG, no state) so
//   every frame at a given t is bit-identical across machines.
//
// STRUCTURE: two camera "takes" with ONE hidden match-splice at t = 12.1667 s
// (frame 365), buried under the 100 % warm-white Event bloom. No hard cut is
// ever visible. See docs/ART_DIRECTION.md §4 for the rationale.
// ============================================================================

export const DURATION = 15.0;
export const FPS = 30;
export const FRAMES = 450; // 15.0 s × 30 fps, frames 0..449

// ---- TIMELINE (single source of truth for picture + sound + title) ---------
export const TIMELINE = Object.freeze({
  // beats (BRIEF.md skeleton, refined to frame-accurate seconds)
  ink:       { start: 0.0,  end: 2.3 },     // INK      — glyphs ignite, glide over sheet
  reveal:    { start: 2.3,  end: 5.4 },     // REVEAL   — reference hero (hero @ 4.20)
  descent:   { start: 5.4,  end: 8.4 },     // DESCENT  — low orbit toward the fire
  collapse:  { start: 8.4,  end: 11.64 },   // COLLAPSE — accelerating inward orbit
  event:     { start: 11.64, end: 13.1 },   // EVENT    — last light, whiteout, hush
  silence:   { start: 13.1, end: 15.0 },    // SILENCE  — black sun remains, title

  // hero frames (must-hit).  Frame = round(t * 30)
  heroFrames: {
    ink: 0.70,             // frame 21  — gilded manuscript close-up
    reveal: 4.2,           // frame 126 — reference-composition hero
    lastLight: 11.7,       // frame 351 — closest approach, ring flare
    title: 14.2            // frame 426 — final black-sun + title image
  },

  // Event / whiteout (see TITLE + grade notes)
  whiteout: { onset: 11.90, peakStart: 12.02, peakEnd: 12.2, clear: 12.62 },
  splice: 365 / 30,        // = 12.166666… s — frame 365 is the first AFTERIMAGE frame

  // typography (fades are picture-space, before the global fade)
  prologue: { in: 0.85, full: 1.25, hold: 2.05, out: 2.45 },
  title:    { in: 13.14, full: 13.68, hold: 14.68, out: 14.96, bloom: 13.3 },
  tagline:  { in: 13.36, full: 13.82, hold: 14.62, out: 14.92 },
  masterFade:{ start: 14.70, end: 15.0 }
});

export const SPLICE_T = TIMELINE.splice;

export const BEATS = Object.freeze([
  { id: 'ink',      index: 0, t0: 0.0,   t1: 2.3,   name: 'INK',       title: 'The manuscript wakes' },
  { id: 'reveal',   index: 1, t0: 2.3,   t1: 5.4,   name: 'REVEAL',    title: 'The black sun and the codex' },
  { id: 'descent',  index: 2, t0: 5.4,   t1: 8.4,   name: 'DESCENT',   title: 'Down toward the fire' },
  { id: 'collapse', index: 3, t0: 8.4,   t1: 11.64, name: 'COLLAPSE',  title: 'The laws come loose' },
  { id: 'event',    index: 4, t0: 11.64, t1: 13.1,  name: 'EVENT',     title: 'The last light' },
  { id: 'silence',  index: 5, t0: 13.1,  t1: 15.0,  name: 'SILENCE',   title: 'The black sun remains' }
]);

// ---- KEYFRAMES -------------------------------------------------------------
//  [ t, r, az, elev, d, e, f, roll, fov, shake ]
//  Angles in degrees, distances in rs.  See header for the aim model.
//  SHOT A — "PLUNGE": one continuous accelerating take, 0.00 → 12.1667 s.
const KEYS_A = [
  // t       r      az     elev    d      e      f      roll    fov    shake
  [0.0000, 11.80, 48.0, 21.5, 1.850,  3.550, -8.53,  9.0, 44.0, 0.000], // INK: ~3 rs from sheet, extreme close glide
  [0.5500, 11.95, 45.0, 20.9, 1.950,  3.250, -7.65,  9.5, 44.0, 0.000], // glide along glyph rows
  [1.3000, 13.00, 38.0, 18.6, 2.600,  2.300, -5.90, 11.0, 45.0, 0.000], // pull-back begins; sheet reads as a sail
  [1.9000, 14.80, 29.0, 15.2, 3.400,  1.250, -3.20, 11.8, 46.5, 0.005], // tilt to reveal: BH enters bottom-left
  [2.3000, 16.30, 21.5, 12.2, 3.922, -1.129, -0.60, 12.3, 48.0, 0.010], // REVEAL: hero composition locks
  [2.6000, 16.40, 17.0, 11.0, 4.168, -1.370,  0.00, 12.6, 49.0, 0.015], // widest frame of the pull-back
  [3.0000, 16.00, 13.0,  9.8, 4.107, -1.317,  0.00, 12.5, 50.0, 0.020], // hero: BH x=0.345, shadow 35 %H, codex right
  [3.9000, 15.60,  9.0,  9.2, 4.004, -1.237,  0.00, 12.5, 50.0, 0.030], // slow push + orbit; cold rim sweeps the sheet
  [4.7000, 15.00,  7.0,  9.0, 3.826, -1.108,  0.00, 12.0, 50.0, 0.040], // push continues; hero frame 126 (=4.20 s)
  [5.4000, 14.40,  5.0,  8.8, 3.651, -0.952,  0.00, 11.0, 50.0, 0.050], // DESCENT begins
  [6.2000, 13.00, -2.0,  7.5, 3.298, -0.666, -0.20,  9.5, 51.0, 0.090],
  [7.0000, 11.60, -10.0, 6.3, 2.899, -0.440, -0.30,  8.0, 52.0, 0.150],
  [7.8000, 10.40, -18.0, 5.4, 2.474, -0.256, -0.35,  6.5, 52.0, 0.230],
  [8.4000,  9.70, -24.0, 5.0, 2.254, -0.164, -0.35,  5.5, 53.0, 0.300], // COLLAPSE begins
  [9.2000,  9.10, -31.5, 4.8, 1.860, -0.088, -0.25,  4.5, 54.0, 0.400],
  [10.000,  8.30, -41.0, 4.5, 1.267, -0.024, -0.15,  3.2, 55.0, 0.530],
  [10.700,  7.40, -51.0, 4.2, 0.662,  0.003, -0.10,  2.0, 56.0, 0.680],
  [11.200,  6.70, -61.5, 4.0, 0.302,  0.004, -0.05,  1.0, 56.0, 0.820],
  [11.640,  5.80, -72.0, 3.9, 0.110, -0.001,  0.00,  0.5, 56.0, 1.000], // EVENT impact: closest approach, ring flare
  [11.900,  5.00, -80.5, 3.8, 0.028,  0.000,  0.00,  0.3, 56.0, 1.250], // frame floods; whiteout onset 11.86
  [12.1667, 4.30, -90.0, 3.7, 0.000,  0.000,  0.00,  0.2, 56.0, 1.450]  // frame 365: last PLUNGE frame (100 % bloom)
];

//  SHOT B — "AFTERIMAGE": god's-eye, slow inexorable push-in, 12.1667 → 15.0 s.
//  Azimuth resets to −18°, elevation rises to ~39°; the discontinuity is hidden
//  under the whiteout. The black sun sits at (0.50 W, 0.400 H); d=0.0.
const KEYS_B = [
  // t       r      az     elev    d      e      f      roll    fov    shake
  [12.1667, 28.40, -19.0, 38.4, 0.0, -2.962, 0.0,  8.0, 42.0, 0.00], // afterimage emerges; sun @ (0.50, 0.400)
  [13.0000, 27.60, -18.0, 38.8, 0.0, -2.928, 0.0,  8.0, 42.0, 0.00], // hush; ghost orbit turns; no type yet
  [13.8000, 26.60, -17.0, 39.3, 0.0, -2.845, 0.0,  8.0, 42.0, 0.00], // title bloom (13.30–13.68)
  [14.5000, 25.80, -16.3, 39.6, 0.0, -2.774, 0.0,  8.0, 42.0, 0.00], // title hold; embers thinning
  [15.0000, 25.20, -15.8, 39.8, 0.0, -2.719, 0.0,  8.0, 42.0, 0.00]  // final push; master fades to black
];

const RAW = [
  ...KEYS_A.map(k => ({ ...keyRowToObject(k), shot: 'plunge' })),
  ...KEYS_B.map(k => ({ ...keyRowToObject(k), shot: 'afterimage' }))
];

function keyRowToObject(row) {
  const [t, r, az, elev, d, e, f, roll, fov, shake] = row;
  return { t, r, az, elev, d, e, f, roll, fov, shake };
}

// ---- small vector helpers --------------------------------------------------
const DEG = Math.PI / 180;
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]
};

function orbitPosition(r, azDeg, elevDeg) {
  const az = azDeg * DEG, el = elevDeg * DEG;
  return [r * Math.cos(el) * Math.sin(az), r * Math.sin(el), r * Math.cos(el) * Math.cos(az)];
}
function aimTarget(azDeg, d, e, f) {
  const az = azDeg * DEG;
  return [d * Math.cos(az) - f * Math.sin(az), e, -d * Math.sin(az) - f * Math.cos(az)];
}

// World-space keyframe table (derived, frozen).  This is the table to read if
// you only need positions / look-at points / roll / fov per key time.
export const WORLD_KEYFRAMES = Object.freeze(RAW.map(k => Object.freeze({
  t: k.t, shot: k.shot,
  position: orbitPosition(k.r, k.az, k.elev),
  target: aimTarget(k.az, k.d, k.e, k.f),
  roll: k.roll, fov: k.fov, shake: k.shake,
  orbit: Object.freeze({ r: k.r, az: k.az, elev: k.elev, aimRight: k.d, aimY: k.e, aimForward: k.f })
})));

// ---- centripetal Catmull–Rom (Barry–Goldman, alpha = 0.5) -------------------
function crPoint(p0, p1, p2, p3, u, alpha = 0.5) {
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const t0 = 0;
  const t1 = t0 + Math.pow(Math.max(dist(p0, p1), 1e-6), alpha);
  const t2 = t1 + Math.pow(Math.max(dist(p1, p2), 1e-6), alpha);
  const t3 = t2 + Math.pow(Math.max(dist(p2, p3), 1e-6), alpha);
  const t = t1 + (t2 - t1) * u;
  const mix = (a, b, ta, tb) => {
    const w = (t - ta) / (tb - ta || 1e-9);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
  };
  const A1 = mix(p0, p1, t0, t1);
  const A2 = mix(p1, p2, t1, t2);
  const A3 = mix(p2, p3, t2, t3);
  const B1 = mix(A1, A2, t0, t2);
  const B2 = mix(A2, A3, t1, t3);
  return mix(B1, B2, t1, t2);
}

function ghost(pPrev, pNext) {
  // reflect endpoint to get a non-degenerate phantom control point
  return [2 * pNext[0] - pPrev[0], 2 * pNext[1] - pPrev[1], 2 * pNext[2] - pPrev[2]];
}

function sampleCR(keys, vals, t) {
  const n = keys.length;
  if (t <= keys[0]) return vals[0].slice();
  if (t >= keys[n - 1]) return vals[n - 1].slice();
  let i = 0;
  while (i < n - 2 && t > keys[i + 1]) i++;
  const t1 = keys[i], t2 = keys[i + 1];
  const u = (t - t1) / (t2 - t1);
  const p1 = vals[i], p2 = vals[i + 1];
  const p0 = i > 0 ? vals[i - 1] : ghost(vals[1], vals[0]);
  const p3 = i + 2 < n ? vals[i + 2] : ghost(vals[n - 2], vals[n - 1]);
  return crPoint(p0, p1, p2, p3, u, 0.5);
}

// ---- monotone cubic Hermite (Fritsch–Carlson) for scalar tracks ------------
function buildMonotone(keys, vals) {
  const n = keys.length;
  const d = new Array(n - 1);
  const h = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = keys[i + 1] - keys[i];
    d[i] = (vals[i + 1] - vals[i]) / h[i];
  }
  const m = new Array(n).fill(0);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return { keys, vals, m };
}
function sampleMonotone(track, t) {
  const { keys, vals, m } = track;
  const n = keys.length;
  if (t <= keys[0]) return vals[0];
  if (t >= keys[n - 1]) return vals[n - 1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1]) i++;
  const h = keys[i + 1] - keys[i];
  const u = (t - keys[i]) / h;
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  return h00 * vals[i] + h10 * h * m[i] + h01 * vals[i + 1] + h11 * h * m[i + 1];
}

// ---- per-shot tracks -------------------------------------------------------
function makeShot(keyObjects) {
  const times = keyObjects.map(k => k.t);
  return {
    t0: times[0], t1: times[times.length - 1],
    posTrack: { keys: times, vals: keyObjects.map(k => orbitPosition(k.r, k.az, k.elev)) },
    tgtTrack: { keys: times, vals: keyObjects.map(k => aimTarget(k.az, k.d, k.e, k.f)) },
    rollTrack: buildMonotone(times, keyObjects.map(k => k.roll)),
    fovTrack: buildMonotone(times, keyObjects.map(k => k.fov)),
    shakeTrack: buildMonotone(times, keyObjects.map(k => k.shake)),
    orbitTrack: { // QA / docs only: r, az, elev at any time (interpolated on the orbit)
      r: buildMonotone(times, keyObjects.map(k => k.r)),
      az: buildMonotone(times, keyObjects.map(k => k.az)),
      elev: buildMonotone(times, keyObjects.map(k => k.elev))
    }
  };
}
const SHOT_A = makeShot(RAW.filter(k => k.shot === 'plunge'));
const SHOT_B = makeShot(RAW.filter(k => k.shot === 'afterimage'));

// ---- deterministic tremor ---------------------------------------------------
// Multi-sine micro-tremor.  Amplitude is channel-scaled; the same t always
// yields the same offsets.  Channels: camera position (rs), target (rs), roll (deg).
function tremor(t, amp) {
  if (amp <= 0) return { pos: [0, 0, 0], tgt: [0, 0, 0], roll: 0 };
  const w = 2 * Math.PI;
  const n = (f, p) => Math.sin(w * f * t + p);
  return {
    pos: [
      amp * 0.034 * (0.62 * n(5.7, 0.3) + 0.38 * n(9.3, 1.7)),
      amp * 0.026 * (0.58 * n(6.4, 2.1) + 0.42 * n(10.9, 0.4)),
      amp * 0.030 * (0.60 * n(4.9, 1.1) + 0.40 * n(8.7, 2.6))
    ],
    tgt: [
      amp * 0.115 * (0.55 * n(6.1, 0.8) + 0.30 * n(11.3, 2.2) + 0.15 * n(17.1, 0.1)),
      amp * 0.090 * (0.55 * n(7.3, 1.9) + 0.30 * n(12.7, 0.6) + 0.15 * n(18.3, 2.9)),
      amp * 0.060 * (0.6 * n(5.3, 2.5) + 0.4 * n(9.9, 1.2))
    ],
    roll: amp * 0.22 * (0.6 * n(6.7, 0.2) + 0.4 * n(11.9, 1.4))
  };
}

// ---- camera basis & projection helpers (no WebGL, pure math) ---------------
export function buildBasis(position, target, rollDeg) {
  const forward = v3.norm(v3.sub(target, position));
  let right = v3.cross(forward, [0, 1, 0]);
  if (v3.len(right) < 1e-6) right = [1, 0, 0];
  right = v3.norm(right);
  const up0 = v3.cross(right, forward);
  const rr = rollDeg * DEG;
  // +roll = camera up tilts toward world-right → horizon rises to the right.
  const up = [
    Math.cos(rr) * up0[0] + Math.sin(rr) * right[0],
    Math.cos(rr) * up0[1] + Math.sin(rr) * right[1],
    Math.cos(rr) * up0[2] + Math.sin(rr) * right[2]
  ];
  return { forward, right, up0, up };
}

export function projectPoint(point, cam, aspect = 16 / 9) {
  // cam: result of sampleCamera(t); returns normalized screen coords (0..1, y down)
  const { position, target, up } = cam;
  const forward = v3.norm(v3.sub(target, position));
  const right = v3.norm(v3.cross(forward, [0, 1, 0]));
  const v = v3.sub(point, position);
  const z = v3.dot(v, forward);
  if (z <= 1e-4) return { visible: false, x: NaN, y: NaN, z };
  const ty = Math.tan(cam.fov * 0.5 * DEG);
  const tx = ty * aspect;
  const ndcX = v3.dot(v, right) / (z * tx);
  const ndcY = v3.dot(v, up) / (z * ty);
  return { visible: true, x: 0.5 + 0.5 * ndcX, y: 0.5 - 0.5 * ndcY, z, ndcX, ndcY };
}

export const SHADOW = Object.freeze({ criticalImpact: 1.5 * Math.sqrt(3), rs: 1.0 });

// Analytic apparent shadow circle on the sky for a static observer at radius r.
// Returns angular radius (rad) and the screen-space centre/radii for a camera.
export function shadowGeometry(cam, aspect = 16 / 9) {
  const P = cam.position;
  const r = v3.len(P);
  const sinA = Math.min(1, SHADOW.criticalImpact * Math.sqrt(Math.max(0, 1 - 1 / r)) / r);
  const alpha = Math.asin(sinA);
  const fwd = v3.norm(v3.sub(cam.target, P));
  const right = v3.norm(v3.cross(fwd, [0, 1, 0]));
  const up = cam.up;
  const d0 = v3.norm(v3.mul(P, -1));
  const skyR = v3.norm(v3.cross(d0, [0, 1, 0]));
  const skyU = v3.cross(skyR, d0);
  const ty = Math.tan(cam.fov * 0.5 * DEG), tx = ty * aspect;
  const projDir = (d) => {
    const z = v3.dot(d, fwd);
    return { x: 0.5 + 0.5 * v3.dot(d, right) / (z * tx), y: 0.5 - 0.5 * v3.dot(d, up) / (z * ty), z };
  };
  const c = projDir(d0);
  const pts = [];
  for (let k = 0; k < 32; k++) {
    const ph = (k / 32) * Math.PI * 2;
    const d = v3.add(v3.mul(d0, Math.cos(alpha)), v3.mul(v3.add(v3.mul(skyR, Math.cos(ph)), v3.mul(skyU, Math.sin(ph))), Math.sin(alpha)));
    pts.push(projDir(d));
  }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return {
    r, angularRadiusDeg: alpha / DEG,
    center: { x: c.x, y: c.y },
    radiusPx: {
      xMin: c.x - Math.min(...xs), xMax: Math.max(...xs) - c.x,
      yMin: c.y - Math.min(...ys), yMax: Math.max(...ys) - c.y
    },
    diameterFracH: (Math.max(...ys) - Math.min(...ys)),
    diameterFracW: (Math.max(...xs) - Math.min(...xs))
  };
}

// ---- MAIN API ---------------------------------------------------------------
/**
 * sampleCamera(t) → camera state at time t (seconds, clamped to [0, 15]).
 * @returns {{
 *   t:number, frame:number, shot:'plunge'|'afterimage', beat:string,
 *   position:number[], target:number[], up:number[], forward:number[], right:number[],
 *   roll:number, fov:number, fovRad:number,
 *   shake:number, shakeOffset:{pos:number[], tgt:number[], roll:number},
 *   orbit:{r:number, az:number, elev:number}, focus:number, whiteout:number
 * }}
 */
export function sampleCamera(tIn) {
  const t = Math.min(DURATION, Math.max(0, Number.isFinite(tIn) ? tIn : 0));
  const shot = t < SPLICE_T ? 'plunge' : 'afterimage';
  const S = shot === 'plunge' ? SHOT_A : SHOT_B;

  const basePos = sampleCR(S.posTrack.keys, S.posTrack.vals, t);
  const baseTgt = sampleCR(S.tgtTrack.keys, S.tgtTrack.vals, t);
  const roll = sampleMonotone(S.rollTrack, t);
  const fov = sampleMonotone(S.fovTrack, t);
  const shakeAmp = sampleMonotone(S.shakeTrack, t);

  const sh = tremor(t, shakeAmp);
  const position = v3.add(basePos, sh.pos);
  const target = v3.add(baseTgt, sh.tgt);
  const finalRoll = Math.max(0, roll + sh.roll);
  const basis = buildBasis(position, target, finalRoll);

  let beat = 'ink';
  for (const b of BEATS) if (t >= b.t0) beat = b.id;

  // whiteout envelope (0..1), used by the compositor; peak = 1.0 at 12.05–12.16
  const W = TIMELINE.whiteout;
  let whiteout = 0;
  if (t >= W.onset && t < W.peakStart) whiteout = smooth((t - W.onset) / (W.peakStart - W.onset));
  else if (t >= W.peakStart && t <= W.peakEnd) whiteout = 1;
  else if (t > W.peakEnd && t < W.clear) whiteout = 1 - smooth((t - W.peakEnd) / (W.clear - W.peakEnd));

  return {
    t, frame: Math.round(t * FPS), shot, beat,
    position, target,
    up: basis.up, forward: basis.forward, right: basis.right,
    roll: finalRoll, fov, fovRad: fov * DEG,
    shake: shakeAmp, shakeOffset: sh,
    orbit: {
      r: sampleMonotone(S.orbitTrack.r, t),
      az: sampleMonotone(S.orbitTrack.az, t),
      elev: sampleMonotone(S.orbitTrack.elev, t)
    },
    focus: v3.len(v3.sub(target, position)),
    whiteout
  };
}

export function cameraAtFrame(frame) {
  return sampleCamera(Math.min(FRAMES - 1, Math.max(0, frame)) / FPS);
}

function smooth(x) { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }

// convenience global for classic scripts / QA pages
if (typeof globalThis !== 'undefined') {
  globalThis.LAST_EQUATION_CAMERA = Object.freeze({
    DURATION, FPS, FRAMES, TIMELINE, BEATS, WORLD_KEYFRAMES, SPLICE_T,
    sampleCamera, cameraAtFrame, sampleShadow: shadowGeometry, projectPoint
  });
}

export default sampleCamera;
