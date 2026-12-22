// =============================================================================
// THE LAST EQUATION — final film runtime
// Raw WebGL2 / GLSL ES 3.00, hand-written passes, no engine.
//
// Public API (used by tools/capture.mjs and preview tools):
//   await window.FILM.ready
//   FILM.renderAt(t)      draw the complete composited frame at t seconds into #film
//   FILM.setSize(w, h)    resize backing store + reallocate targets (preview helper)
//   FILM.setSamples(n)    override temporal/spatial samples (1..8)
// =============================================================================
import { sampleCamera, DURATION, FPS, FRAMES, SPLICE_T } from './camera.js';
import { envelope, exposureAt, spectacle, spectacleAt, smoothstep } from './timeline.js';
import { buildParticles } from './particles.js';

const qs = new URLSearchParams(location.search);
const CAPTURE = qs.get('capture') === '1';
const UI = qs.get('ui') === '1';
const canvas = document.getElementById('film');
const errorBox = document.getElementById('err');

function fail(err) {
  const msg = String(err && err.stack || err);
  console.error(msg);
  if (errorBox) { errorBox.style.display = 'block'; errorBox.textContent = msg; }
  window.FILM_ERROR = msg;
  throw err;
}

// ---- backing store ---------------------------------------------------------
// Capture contract: fixed 3840x2160 regardless of browser viewport.
let initialW = 3840, initialH = 2160;
if (UI) { initialW = 1440; initialH = 810; }
if (qs.get('w') || qs.get('width')) initialW = +(qs.get('w') || qs.get('width'));
if (qs.get('h') || qs.get('height')) initialH = +(qs.get('h') || qs.get('height'));
canvas.width = initialW; canvas.height = initialH;

const gl = canvas.getContext('webgl2', {
  antialias: false, alpha: false, depth: false, stencil: false,
  preserveDrawingBuffer: false, powerPreference: 'high-performance',
  desynchronized: false,
});
if (!gl) fail(new Error('WebGL2 is not available in this browser.'));
const extCBF = gl.getExtension('EXT_color_buffer_float');
if (!extCBF) fail(new Error('EXT_color_buffer_float is required for HDR rendering.'));
const extAniso = gl.getExtension('EXT_texture_filter_anisotropic');

// ---- tunable film parameters ----------------------------------------------
const DEFAULTS = {
  exposure: 0.27,
  bloom: 0.055,
  bloomThreshold: 0.82,
  bloomKnee: 0.55,
  halation: 0.014,
  streak: 0.028,
  ca: 0.0022,
  barrel: 0.016,
  vignette: 0.56,
  grain: 0.026,
  finalDark: 1.0,
  shutter: 0.58,
  samples: 0,
  diskInner: 3.0,
  diskOuter: 13.2,
  afterDiskOuter: 8.4,
  diskBright: 1.8,
  diskOpacity: 0.90,
  beamExp: 2.9,
  doppler: 1.0,
  tempFalloff: 0.62,
  orbitSpeed: 6.0,
  spiral: 6.0,
  corona: 0.35,
  ring: 1.0,
  stars: 0.28,
  skyBand: 1.15,
  sheetGain: 1.0,
  vortexGain: 1.0,
  particleGain: 2.65,
};
const params = { ...DEFAULTS };
const queryMap = {
  exposure: 'exposure', bloom: 'bloom', threshold: 'bloomThreshold', knee: 'bloomKnee',
  halation: 'halation', streak: 'streak', ca: 'ca', barrel: 'barrel', vignette: 'vignette',
  grain: 'grain', dark: 'finalDark', shutter: 'shutter', samples: 'samples',
  diskInner: 'diskInner', diskOuter: 'diskOuter', disk: 'diskBright', diskBright: 'diskBright',
  afterDiskOuter: 'afterDiskOuter',
  diskOpacity: 'diskOpacity', beam: 'beamExp', doppler: 'doppler', temp: 'tempFalloff',
  orbit: 'orbitSpeed', spiral: 'spiral', corona: 'corona', ring: 'ring', stars: 'stars',
  skyband: 'skyBand', sheet: 'sheetGain', vortexgain: 'vortexGain',
  particleGain: 'particleGain', pgain: 'particleGain',
};
for (const [q, p] of Object.entries(queryMap)) {
  if (qs.has(q)) { const v = Number(qs.get(q)); if (Number.isFinite(v)) params[p] = v; }
}
let sampleOverride = params.samples > 0 ? Math.round(params.samples) : 0;

const SAMPLES_4K = 8;

function autoSamples() {
  if (sampleOverride > 0) return Math.min(8, Math.max(1, sampleOverride));
  const px = canvas.width * canvas.height;
  if (px >= 7000000) return SAMPLES_4K;
  if (px >= 1800000) return 2;
  return 1;
}

// =============================================================================
// GL helpers
// =============================================================================
function compile(type, src, label) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    throw new Error(`Shader compile failed (${label}):\n${log}`);
  }
  return s;
}
function makeProgram(vsSrc, fsSrc, label) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc, label + '.vert'));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc, label + '.frag'));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link failed (${label}):\n${gl.getProgramInfoLog(p)}`);
  const locs = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    locs[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, locs };
}
function bindTex(unit, tex) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
}

const emptyVAO = gl.createVertexArray();

// =============================================================================
// Render targets
// =============================================================================
let targets = null;

function makeTarget(w, h, filter = gl.LINEAR) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplete: ' + st);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo, w, h };
}
function destroyTarget(t) { if (!t) return; gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }

function ensureTargets() {
  const W = canvas.width, H = canvas.height;
  if (targets && targets.W === W && targets.H === H) return;
  if (targets) {
    destroyTarget(targets.accum);
    targets.bloom.forEach(destroyTarget);
    destroyTarget(targets.streakA); destroyTarget(targets.streakB);
    targets = null;
  }
  const t = { W, H, bloom: [] };
  t.accum = makeTarget(W, H);
  for (let i = 0; i < 6; i++) {
    t.bloom.push(makeTarget(Math.max(1, Math.round(W / Math.pow(2, i + 1))), Math.max(1, Math.round(H / Math.pow(2, i + 1)))));
  }
  t.streakA = makeTarget(Math.max(1, Math.round(W / 4)), Math.max(1, Math.round(H / 4)));
  t.streakB = makeTarget(Math.max(1, Math.round(W / 8)), Math.max(1, Math.round(H / 8)));
  targets = t;
}

// =============================================================================
// Texture helpers
// =============================================================================
function uploadImage(img, opts = {}) {
  const { flipY = true, mip = false, wrapS = gl.CLAMP_TO_EDGE, wrapT = gl.CLAMP_TO_EDGE, aniso = 1, label = '' } = opts;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
  try { gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); } catch (e) {}
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (mip) {
    gl.generateMipmap(gl.TEXTURE_2D);
    if (extAniso && aniso > 1) {
      const mx = gl.getParameter(extAniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(gl.TEXTURE_2D, extAniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(aniso, mx));
    }
  }
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}
function dummyTex() {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}
async function loadImage(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

// =============================================================================
// Boot
// =============================================================================
const glslDir = new URL('./shaders/', import.meta.url);
async function fetchText(name) {
  const r = await fetch(new URL(name, glslDir), { cache: 'no-store' });
  if (!r.ok) throw new Error(`Failed to load shader ${name}: HTTP ${r.status}`);
  return await r.text();
}

let scenePass, bloomPass, streakPass, compositePass;
let atlasTex, dummy;
let titleTex = {}, proTex = {};
let glyphPass = null, glyphTex = null, glyphVAO = null, glyphVBO = null, glyphCount = 0;

async function boot() {
  const [vs, sceneSrc, bloomSrc, streakSrc, compositeSrc] = await Promise.all([
    fetchText('fullscreen.vert'), fetchText('scene.frag'), fetchText('bloom_down.frag'),
    fetchText('streak.frag'), fetchText('composite.frag'),
  ]);
  scenePass = makeProgram(vs, sceneSrc, 'scene');
  bloomPass = makeProgram(vs, bloomSrc, 'bloom_down');
  streakPass = makeProgram(vs, streakSrc, 'streak');
  compositePass = makeProgram(vs, compositeSrc, 'composite');

  dummy = dummyTex();
  // atlas resolution is inlined by the shader; load the combined production atlas first.
  const atlasBase = new URL('../assets/atlas/', import.meta.url);
  const atlasCandidates = [
    new URL('formula_atlas_combined.png', atlasBase).href,
    new URL('formula_atlas_rg8.png', atlasBase).href,
  ];
  let atlasUrl = atlasCandidates[0];
  // optional explicit override ?atlas=...
  if (qs.get('atlas')) atlasUrl = new URL(qs.get('atlas'), document.baseURI).href;
  let atlasImg = null;
  for (const u of [atlasUrl, ...atlasCandidates]) {
    try { atlasImg = await loadImage(u); break; } catch (e) { console.warn('atlas candidate failed', u, e && e.message); }
  }
  if (!atlasImg) throw new Error('No formula atlas found in assets/atlas/.');
  atlasTex = uploadImage(atlasImg, { flipY: true, mip: true, wrapS: gl.REPEAT, wrapT: gl.CLAMP_TO_EDGE, aniso: 16, label: 'atlas' });
  console.log('atlas loaded', atlasImg.naturalWidth, 'x', atlasImg.naturalHeight);

  // Typography plates (full-frame RGBA). Missing files fall back to transparent dummy textures.
  const titleBase = new URL('../assets/title/', import.meta.url);
  const plates = {
    titleMain: 'endcard.png', titleMainGlow: 'endcard_glow.png',
    prologue: 'prologue.png', prologueGlow: 'prologue_glow.png',
    lastEquation: 'last_equation_arc.png', lastEquationGlow: 'last_equation_arc_glow.png',
  };
  for (const [k, file] of Object.entries(plates)) {
    try {
      const img = await loadImage(new URL(file, titleBase).href);
      titleTex[k] = uploadImage(img, { flipY: true, mip: false });
    } catch (e) {
      console.warn('title asset missing', file);
      titleTex[k] = dummy;
    }
  }

  // Glyph storm particle pass (Spectacle Edition): 8x8 white-alpha glyph atlas + deterministic
  // world-space point sprites. Marked optional: if anything fails the film still renders.
  try {
    const glyphImg = await loadImage(new URL('../assets/atlas/glyph_atlas_8x8_alpha.png', import.meta.url).href);
    // flipY:false is required — the shader assumes image row 0 = atlas top (row-major cells).
    glyphTex = uploadImage(glyphImg, { flipY: false, mip: true, wrapS: gl.CLAMP_TO_EDGE, wrapT: gl.CLAMP_TO_EDGE, aniso: 4 });
    const built = buildParticles({ seed: 0xC0DE });
    glyphCount = built.count;
    glyphVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, glyphVBO);
    gl.bufferData(gl.ARRAY_BUFFER, built.data, gl.STATIC_DRAW);
    glyphVAO = gl.createVertexArray();
    gl.bindVertexArray(glyphVAO);
    const attrs = [[0,3,0],[1,1,12],[2,1,16],[3,1,20],[4,1,24],[5,1,28],[6,3,32],[7,1,44],[8,1,48],[9,1,52],[10,1,56],[11,1,60]];
    for (const [loc, size, off] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 64, off);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (qs.get('noglyphs') === '1') {
      glyphPass = null;
      console.log('glyph storm disabled by query');
    } else {
      const [gvs, gfs] = await Promise.all([fetchText('glyphstorm.vert'), fetchText('glyphstorm.frag')]);
      glyphPass = makeProgram(gvs, gfs, 'glyphstorm');
      console.log('glyph storm loaded', glyphCount, 'particles');
    }
  } catch (e) {
    console.warn('glyph storm unavailable:', e && e.message);
    glyphPass = null;
  }
}

// =============================================================================
// Camera math / sampling
// =============================================================================
function buildBasis(pos, target, rollRad) {
  let f = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
  const fl = Math.hypot(f[0], f[1], f[2]) || 1; f = f.map(v => v / fl);
  let r0 = [-f[2], 0, f[0]];
  const rl = Math.hypot(r0[0], r0[1], r0[2]) || 1; r0 = r0.map(v => v / rl);
  const u0 = [r0[1] * f[2] - r0[2] * f[1], r0[2] * f[0] - r0[0] * f[2], r0[0] * f[1] - r0[1] * f[0]];
  const c = Math.cos(rollRad), s = Math.sin(rollRad);
  const right = [r0[0] * c - u0[0] * s, r0[1] * c - u0[1] * s, r0[2] * c - u0[2] * s];
  const up = [u0[0] * c + r0[0] * s, u0[1] * c + r0[1] * s, u0[2] * c + r0[2] * s];
  return { forward: f, right, up };
}

function halton(index, base) {
  let f = 1, r = 0, i = index;
  while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); }
  return r;
}
const JITTER_4 = [
  [-0.375, -0.125], [0.125, -0.375], [-0.125, 0.375], [0.375, 0.125],
];
function jitterFor(k, n) {
  if (n <= 1) return [0, 0];
  if (n === 4) return JITTER_4[k];
  return [halton(k + 1, 2) - 0.5, halton(k + 1, 3) - 0.5];
}

// ---- Spectacle Edition: extra camera energy on top of the locked art path ----
function spectacleCamera(t) {
  const c = sampleCamera(t);
  const env = envelope(t);
  const inA = t < SPLICE_T;
  const ev = env.eventPush;
  const w = 2 * Math.PI;
  if (!inA) {
    // BLACK-SUN PORTRAIT (Spectacle v3): closer, lower, more oblique than the top-down
    // art path. The shadow dominates, the disk wraps across the front and lenses over the
    // top, and the twin jets read as vertical cosmic pillars. BH sits at (0.50, 0.40 H).
    const u = Math.min(1, Math.max(0, (t - SPLICE_T) / (DURATION - SPLICE_T)));
    const R = 19.2 - 1.8 * u;
    const az = (-24.0 + 5.5 * u) * Math.PI / 180;
    const el = (24.5 + 1.8 * u) * Math.PI / 180;
    const fovB = 44.2 - 0.5 * u;
    const thB = Math.tan(fovB * Math.PI / 360);
    const ey = 0.20 * thB * R / Math.cos(el);   // aim below BH → BH centre at ≈ (0.50, 0.40 H top-down)
    const posB = [R * Math.cos(el) * Math.sin(az), R * Math.sin(el), R * Math.cos(el) * Math.cos(az)];
    const rollB = 2.2 + 0.6 * u + 0.22 * Math.sin(w * 0.19 * (t - 12.17) + 0.4);
    const fov = fovB + 0.45 * Math.sin(w * 0.23 * (t - 12.17) + 1.2);
    return { ...c, position: posB, target: [0, -ey, 0], roll: rollB, fov };
  }
  const fall = smoothstep(8.4, 11.64, t) * (1 - smoothstep(11.85, 12.16, t));
  const kick = smoothstep(8.9, 10.9, t) * (1 - smoothstep(11.82, 12.12, t));
  const pos = [
    c.position[0] + 0.022 * fall * Math.sin(w * 9.1 * t + 0.4) + 0.050 * ev * Math.sin(w * 13.3 * t + 0.2),
    c.position[1] + 0.020 * fall * Math.sin(w * 8.4 * t + 1.3) + 0.042 * ev * Math.sin(w * 11.9 * t + 2.1),
    c.position[2] + 0.018 * fall * Math.sin(w * 7.7 * t + 2.4) + 0.048 * ev * Math.sin(w * 12.7 * t + 0.9),
  ];
  const target = [
    c.target[0] + 0.060 * fall * Math.sin(w * 7.3 * t + 1.1) + 0.130 * ev * Math.sin(w * 10.7 * t + 0.5),
    c.target[1] + 0.050 * fall * Math.sin(w * 9.7 * t + 0.2) + 0.110 * ev * Math.sin(w * 12.1 * t + 1.8),
    c.target[2] + 0.045 * fall * Math.sin(w * 6.5 * t + 2.7) + 0.090 * ev * Math.sin(w * 9.3 * t + 1.0),
  ];
  let roll = c.roll;
  let fov = c.fov;
  roll += 3.0 * kick + 0.9 * ev * Math.sin(w * 8.3 * t + 0.6);
  fov += 2.2 * kick + 1.4 * ev * Math.sin(w * 5.5 * t + 0.3);
  // Push the hero black hole ~11 % larger for more gravitational presence (soft zoom in reveal).
  fov -= 4.0 * smoothstep(2.55, 3.9, t) * (1 - smoothstep(5.5, 6.9, t));
  return { ...c, position: pos, target, roll, fov };
}

// Project the black hole and its apparent shadow into the composite's aspect-corrected screen space.
function projectBH(cam, W, H) {
  const B = buildBasis(cam.position, cam.target, cam.roll * Math.PI / 180);
  const r = Math.hypot(cam.position[0], cam.position[1], cam.position[2]);
  let d = [-cam.position[0], -cam.position[1], -cam.position[2]];
  const dl = Math.hypot(d[0], d[1], d[2]) || 1; d = d.map(v => v / dl);
  const f = Math.max(0.01, d[0] * B.forward[0] + d[1] * B.forward[1] + d[2] * B.forward[2]);
  const rx = d[0] * B.right[0] + d[1] * B.right[1] + d[2] * B.right[2];
  const ry = d[0] * B.up[0] + d[1] * B.up[1] + d[2] * B.up[2];
  const th = Math.tan(cam.fov * Math.PI / 360);
  const aspect = W / H;
  const cx = 0.5 + 0.5 * rx / (f * th * aspect);
  const cy = 0.5 + 0.5 * ry / (f * th);
  const sinA = 2.598076211353316 * Math.sqrt(Math.max(0, 1 - 1 / r)) / r;
  const alpha = Math.asin(Math.min(1, sinA));
  const rH = 0.5 * Math.tan(alpha) / th;
  return { x: (cx - 0.5) * aspect, y: cy - 0.5, r: rH };
}

// =============================================================================
// Draw passes
// =============================================================================
function setCommon(prog) {
  gl.useProgram(prog.p);
  gl.bindVertexArray(emptyVAO);
}

function drawTriangle() { gl.drawArrays(gl.TRIANGLES, 0, 3); }

function renderAt(tIn, opts = {}) {
  if (!scenePass) throw new Error('FILM.renderAt called before boot completed — await FILM.ready first.');
  const t = Math.min(DURATION - 1e-6, Math.max(0, Number.isFinite(tIn) ? tIn : 0));
  const W = canvas.width, H = canvas.height;
  ensureTargets();
  const env = envelope(t);
  const sp = spectacle(t);
  const fx = spectacleAt(t);
  if (qs.get('nosheet') === '1') env.sheetAmount = 0;
  if (qs.get('novortex') === '1') env.vortex = 0;
  const N = opts.samples ? Math.max(1, Math.min(8, opts.samples | 0)) : autoSamples();
  const shutter = opts.shutter !== undefined ? opts.shutter : params.shutter;

  // reset state that a capture harness may have altered
  gl.disable(gl.SCISSOR_TEST); gl.disable(gl.RASTERIZER_DISCARD);
  gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
  gl.colorMask(true, true, true, true); gl.depthMask(false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.PACK_ALIGNMENT, 1);

  // ---- 1. HDR scene accumulation (temporal AA + motion blur) ----
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets.accum.fbo);
  gl.viewport(0, 0, W, H);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);

  setCommon(scenePass);
  const L = scenePass.locs;
  bindTex(0, atlasTex); gl.uniform1i(L.uAtlas, 0);
  gl.uniform1i(L.uAtlasMode, 1);
  gl.uniform2f(L.uRes, W, H);
  gl.uniform1f(L.uWeight, 1 / N);
  gl.uniform1f(L.uCollapse, env.collapse);
  gl.uniform1f(L.uVortex, env.inShotA ? env.vortex : env.vortex * 0.72);
  gl.uniform1f(L.uSheetAmount, env.sheetAmount);
  gl.uniform1f(L.uSkyGain, env.skyGain);
  gl.uniform1f(L.uDiskInner, params.diskInner);
  gl.uniform1f(L.uDiskOuter, env.inShotA ? params.diskOuter : params.afterDiskOuter);
  gl.uniform1f(L.uDiskBright, params.diskBright * (env.inShotA ? (1 + 0.18 * smoothstep(8.4, 11.0, t) + 0.28 * sp.evLate) : 0.78));
  gl.uniform1f(L.uDiskOpacity, params.diskOpacity);
  gl.uniform1f(L.uBeamExp, params.beamExp);
  gl.uniform1f(L.uDoppler, params.doppler);
  gl.uniform1f(L.uTempFalloff, params.tempFalloff);
  gl.uniform1f(L.uOrbitSpeed, params.orbitSpeed * (1 + (env.inShotA ? 0.22 * smoothstep(7.0, 10.8, t) + 0.45 * sp.evLate : 0.10)));
  gl.uniform1f(L.uSpiral, params.spiral);
  gl.uniform1f(L.uCoronaGain, params.corona * (env.inShotA ? (1 + 0.45 * smoothstep(8.4, 11.4, t) + 0.65 * sp.evLate) : 0.55));
  gl.uniform1f(L.uRingGain, params.ring * (env.inShotA ? (1 + 0.30 * smoothstep(8.4, 11.4, t) + 0.90 * sp.evLate) : 1.35));
  gl.uniform1f(L.uStarGain, params.stars);
  gl.uniform1f(L.uSkyBand, params.skyBand);
  gl.uniform1f(L.uVortexGain, params.vortexGain * (env.inShotA ? (1 + 0.45 * smoothstep(8.4, 11.4, t)) : 0.55));
  gl.uniform1f(L.uSheetGain, params.sheetGain);
  const jetMul = env.inShotA ? (1.85 - 1.0 * smoothstep(10.2, 11.64, t)) : 2.90;
  gl.uniform1f(L.uJetGain, fx.jet * jetMul);
  gl.uniform1f(L.uJetHeat, Math.min(1.35, fx.heat + 0.08));
  gl.uniform1f(L.uJetLowerLen, fx.lowerLen);
  gl.uniform1f(L.uJetUpperLen, fx.upperLen);
  gl.uniform1f(L.uFlareGain, fx.flare * (env.inShotA ? 0.85 : 1.0));
  gl.uniform1f(L.uShockGain, fx.shock * 0.75);
  gl.uniform1f(L.uShockR, fx.shockR);

  for (let k = 0; k < N; k++) {
    // Restore the scene program/VAO/sampler each sample: the glyph pass below switches
    // program, VAO and texture unit 0, so without this all samples after k=0 would be
    // drawn with the wrong state (and leave a GL error for the capture readback).
    setCommon(scenePass);
    bindTex(0, atlasTex);
    gl.uniform1i(L.uAtlas, 0);
    let tk = t;
    if (N > 1) {
      const off = ((k + 0.5) / N - 0.5) * shutter / FPS;
      tk = t + off;
      // never blend temporal samples across the hidden splice
      if (t >= SPLICE_T) tk = Math.max(tk, SPLICE_T + 1e-5); else tk = Math.min(tk, SPLICE_T - 1e-5);
      tk = Math.min(DURATION - 1e-6, Math.max(0, tk));
    }
    const c = spectacleCamera(tk);
    const B = buildBasis(c.position, c.target, c.roll * Math.PI / 180);
    const tanHalf = Math.tan(c.fov * Math.PI / 360);
    const [jx, jy] = jitterFor(k, N);
    gl.uniform1f(L.uTime, tk);
    gl.uniform3f(L.uCamPos, c.position[0], c.position[1], c.position[2]);
    gl.uniform3f(L.uCamRight, B.right[0], B.right[1], B.right[2]);
    gl.uniform3f(L.uCamUp, B.up[0], B.up[1], B.up[2]);
    gl.uniform3f(L.uCamFwd, B.forward[0], B.forward[1], B.forward[2]);
    gl.uniform1f(L.uTanHalf, tanHalf);
    gl.uniform1f(L.uPixelAngle, 2 * tanHalf / H);
    gl.uniform2f(L.uJitter, jx, jy);
    drawTriangle();

    // ---- Spectacle glyph storm: additive point sprites into the same HDR accumulation ----
    if (glyphPass && glyphCount > 0) {
      gl.useProgram(glyphPass.p);
      gl.bindVertexArray(glyphVAO);
      const G = glyphPass.locs;
      bindTex(0, glyphTex);
      if (G.uGlyph) gl.uniform1i(G.uGlyph, 0);
      const gsg = projectBH(c, W, H);
      const gp = c.position;
      const gbl = Math.hypot(gp[0], gp[1], gp[2]) || 1;
      gl.uniform1f(G.uTime, tk);
      gl.uniform1f(G.uSplice, SPLICE_T);
      gl.uniform3f(G.uCamPos, gp[0], gp[1], gp[2]);
      gl.uniform3f(G.uCamRight, B.right[0], B.right[1], B.right[2]);
      gl.uniform3f(G.uCamUp, B.up[0], B.up[1], B.up[2]);
      gl.uniform3f(G.uCamFwd, B.forward[0], B.forward[1], B.forward[2]);
      gl.uniform1f(G.uTanHalf, tanHalf);
      gl.uniform2f(G.uRes, W, H);
      gl.uniform3f(G.uBHDir, -gp[0] / gbl, -gp[1] / gbl, -gp[2] / gbl);
      gl.uniform1f(G.uShadowAlpha, Math.atan(2 * gsg.r * tanHalf));
      gl.uniform1f(G.uWeight, 1 / N);
      gl.uniform1f(G.uParticleGain, params.particleGain);
      gl.uniform1f(G.uSizeMul, 1.0);
      gl.uniform1f(G.uShutter, shutter);
      gl.uniform1f(G.uFps, FPS);
      gl.uniform1f(G.uSmearMul, 1.0);
      gl.drawArrays(gl.POINTS, 0, glyphCount);
    }
  }
  gl.disable(gl.BLEND);

  // ---- 2. Exposure-aware bright pass + 6-level bloom chain ----
  const exposure = exposureAt(t);
  const srcFor = [targets.accum, targets.bloom[0], targets.bloom[1], targets.bloom[2], targets.bloom[3], targets.bloom[4]];
  setCommon(bloomPass);
  const BL = bloomPass.locs;
  gl.uniform1i(BL.uSrc, 0);
  gl.uniform1f(BL.uExposure, exposure);
  gl.uniform1f(BL.uThreshold, params.bloomThreshold);
  gl.uniform1f(BL.uKnee, params.bloomKnee);
  for (let i = 0; i < 6; i++) {
    const src = srcFor[i], dst = targets.bloom[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    bindTex(0, src.tex);
    gl.uniform2f(BL.uTexel, 1 / src.w, 1 / src.h);
    gl.uniform1f(BL.uFirst, i === 0 ? 1 : 0);
    drawTriangle();
  }

  // ---- 3. Anamorphic horizontal streaks (2 scales) ----
  setCommon(streakPass);
  const SL = streakPass.locs;
  gl.uniform1i(SL.uSrc, 0);
  // A: quarter res, source bloom[1] (quarter res)
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets.streakA.fbo);
  gl.viewport(0, 0, targets.streakA.w, targets.streakA.h);
  bindTex(0, targets.bloom[1].tex);
  gl.uniform2f(SL.uTexel, 1 / targets.bloom[1].w, 1 / targets.bloom[1].h);
  gl.uniform1f(SL.uSigma, 5.5);
  gl.uniform1f(SL.uGain, 1.0);
  drawTriangle();
  // B: eighth res, source streakA
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets.streakB.fbo);
  gl.viewport(0, 0, targets.streakB.w, targets.streakB.h);
  bindTex(0, targets.streakA.tex);
  gl.uniform2f(SL.uTexel, 1 / targets.streakA.w, 1 / targets.streakA.h);
  gl.uniform1f(SL.uSigma, 4.5);
  gl.uniform1f(SL.uGain, 0.85);
  drawTriangle();

  // ---- 4. Composite to the canvas default framebuffer ----
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.disable(gl.BLEND);
  setCommon(compositePass);
  const C = compositePass.locs;
  const units = [
    ['uScene', targets.accum.tex, 0],
    ['uBloom0', targets.bloom[0].tex, 1], ['uBloom1', targets.bloom[1].tex, 2],
    ['uBloom2', targets.bloom[2].tex, 3], ['uBloom3', targets.bloom[3].tex, 4],
    ['uBloom4', targets.bloom[4].tex, 5], ['uBloom5', targets.bloom[5].tex, 6],
    ['uStreakA', targets.streakA.tex, 7], ['uStreakB', targets.streakB.tex, 8],
    ['uTitleMain', titleTex.titleMain || dummy, 9], ['uTitleGlowTex', titleTex.titleMainGlow || dummy, 10],
    ['uPrologue', titleTex.prologue || dummy, 13], ['uPrologueGlow', titleTex.prologueGlow || dummy, 14],
    ['uArcMain', titleTex.lastEquation || dummy, 15], ['uArcGlow', titleTex.lastEquationGlow || dummy, 16],
  ];
  for (const [name, tex, unit] of units) {
    bindTex(unit, tex);
    const loc = C[name]; if (loc) gl.uniform1i(loc, unit);
  }
  gl.uniform2f(C.uRes, W, H);
  gl.uniform1f(C.uTime, t);
  gl.uniform1f(C.uSeed, Math.round(t * FPS) + (opts.seedOffset || 0));
  gl.uniform1f(C.uExposure, exposure);
  gl.uniform1f(C.uBloomStrength, params.bloom * sp.bloomMul);
  gl.uniform1f(C.uHalation, params.halation * sp.halationMul);
  gl.uniform1f(C.uStreakStrength, params.streak * sp.streakMul);
  gl.uniform1f(C.uCA, params.ca);
  gl.uniform1f(C.uBarrel, params.barrel);
  gl.uniform1f(C.uVignette, params.vignette);
  gl.uniform1f(C.uGrain, params.grain);
  gl.uniform1f(C.uWhiteout, env.whiteout);
  gl.uniform1f(C.uEventPush, env.eventPush);
  gl.uniform1f(C.uFinalDark, env.inShotA ? 0 : params.finalDark);
  gl.uniform1f(C.uMasterFade, env.masterFade);
  gl.uniform1f(C.uTitleA, env.title);
  gl.uniform1f(C.uTitleGlow, env.titleGlow);
  gl.uniform1f(C.uTagA, 0.0);
  gl.uniform1f(C.uTagGlow, 0.0);
  gl.uniform1f(C.uProA, env.prologue);
  gl.uniform1f(C.uProGlow, env.prologue);
  gl.uniform1f(C.uEmberGain, env.emberGain);
  // ---- Spectacle Edition post-FX uniforms ----
  const camMain = spectacleCamera(t);
  const bh = projectBH(camMain, W, H);
  gl.uniform2f(C.uBHC, bh.x, bh.y);
  gl.uniform1f(C.uBHR, bh.r);
  gl.uniform1f(C.uWarp, sp.warp);
  gl.uniform1f(C.uFlare, sp.flare);
  gl.uniform1f(C.uShock1Mul, sp.shock1.mul);
  gl.uniform1f(C.uShock1Amp, sp.shock1.amp);
  gl.uniform1f(C.uShock2Mul, sp.shock2.mul);
  gl.uniform1f(C.uShock2Amp, sp.shock2.amp);
  gl.uniform1f(C.uSweep, sp.sweep);
  gl.uniform1f(C.uSweepAmp, sp.sweepAmp);
  gl.uniform1f(C.uFinalEnergy, env.inShotA ? 0 : 1);
  gl.uniform1f(C.uArcA, sp.arcA);
  gl.uniform1f(C.uArcGlowA, sp.arcA);
  gl.uniform1f(C.uArcGain, sp.arcs);

  drawTriangle();
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.flush();
  if (opts.finish !== false) gl.finish();
}

// =============================================================================
// Public API
// =============================================================================
let resolveReady, rejectReady;
const readyPromise = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });

window.FILM = {
  duration: DURATION, fps: FPS, frames: FRAMES,
  get width() { return canvas.width; },
  get height() { return canvas.height; },
  ready: readyPromise,
  renderAt,
  setSize(w, h) {
    w = Math.max(16, w | 0); h = Math.max(16, h | 0);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return [w, h];
  },
  setSamples(n) { sampleOverride = Math.max(0, Math.min(8, n | 0)); },
  getParams() { return { ...params, samples: autoSamples() }; },
  setParams(o) { Object.assign(params, o || {}); },
  get time() { return lastT; },
};

let lastT = 4.2;
let playing = false, playStart = 0, playFrom = 0;

async function init() {
  try {
    await boot();
    ensureTargets();
    // initial still / poster
    let t0 = qs.has('t') ? +qs.get('t') : 4.2;
    t0 = Math.min(DURATION - 1e-4, Math.max(0, t0));
    renderAt(t0, { finish: true });
    lastT = t0;
    resolveReady(window.FILM);
    if (!CAPTURE) setupUI();
  } catch (e) {
    try { rejectReady(e); } catch (err) {}
    fail(e);
  }
}

// =============================================================================
// Optional interactive preview (only with ?ui=1 or ?preview=1)
// =============================================================================
function setupUI() {
  if (!UI && qs.get('preview') !== '1') return;
  document.body.classList.add('with-ui');
  const hud = document.getElementById('hud');
  if (hud) hud.style.display = 'flex';
  const slider = document.getElementById('scrub');
  const timeEl = document.getElementById('timecode');
  const btnPlay = document.getElementById('play');
  const btnSound = document.getElementById('sound');
  const audio = document.getElementById('score');
  let audioOn = false;
  const setTime = (t) => {
    lastT = Math.min(DURATION - 1e-4, Math.max(0, t));
    renderAt(lastT, { finish: true });
    if (slider) slider.value = String(Math.round(lastT * 100));
    if (slider) slider.style.setProperty('--p', (lastT / DURATION * 100).toFixed(1) + '%');
    if (timeEl) timeEl.textContent = `${lastT.toFixed(2)} / ${DURATION.toFixed(2)} s`;
  };
  window.FILM.setTime = setTime;
  if (slider) {
    slider.max = '1000';
    slider.addEventListener('input', () => {
      playing = false; if (btnPlay) btnPlay.textContent = 'PLAY';
      if (audio) audio.pause();
      setTime(+slider.value / 1000 * DURATION);
    });
  }
  if (btnPlay) btnPlay.addEventListener('click', () => {
    playing = !playing;
    if (playing) {
      playFrom = lastT >= DURATION - 0.06 ? 0 : lastT;
      playStart = performance.now() - playFrom * 1000;
      if (audioOn && audio) { audio.currentTime = playFrom; audio.play().catch(() => {}); }
      if (btnPlay) btnPlay.textContent = 'PAUSE';
      requestAnimationFrame(tick);
    } else {
      if (btnPlay) btnPlay.textContent = 'PLAY';
      if (audio) audio.pause();
    }
  });
  if (btnSound) btnSound.addEventListener('click', () => {
    audioOn = !audioOn;
    btnSound.textContent = audioOn ? 'SOUND ON' : 'SOUND OFF';
    if (audioOn && playing && audio) { audio.currentTime = lastT; audio.play().catch(() => {}); }
    if (!audioOn && audio) audio.pause();
  });
  function tick(now) {
    if (!playing) return;
    let t = ((now - playStart) / 1000) % DURATION;
    setTime(t >= DURATION - 0.04 ? 0 : t);
    requestAnimationFrame(tick);
  }
  if (slider) slider.value = String(Math.round(lastT * 100));
  if (timeEl) timeEl.textContent = `${lastT.toFixed(2)} / ${DURATION.toFixed(2)} s`;
  if (slider) slider.style.setProperty('--p', (lastT / DURATION * 100).toFixed(1) + '%');
  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'Space') { ev.preventDefault(); btnPlay && btnPlay.click(); }
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      const d = ev.key === 'ArrowRight' ? (ev.shiftKey ? 1 : 1 / FPS) : -(ev.shiftKey ? 1 : 1 / FPS);
      playing = false; if (btnPlay) btnPlay.textContent = 'PLAY'; if (audio) audio.pause();
      setTime(Math.min(DURATION - 1e-3, Math.max(0, lastT + d)));
    }
  });
}

init().catch((e) => { console.error(e); });
