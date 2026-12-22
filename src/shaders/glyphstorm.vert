#version 300 es
// ============================================================================
//  glyphstorm.vert — THE LAST EQUATION · SPECTACLE EDITION
//  World-space point-sprite glyph storm (raw WebGL2 / GLSL ES 3.00)
//
//  Inputs: interleaved particle attributes (see particles.js / README.md):
//    location 0  aPos0   vec3   world anchor (cohort-specific)
//    location 1  aCohort float  0=peel 1=infall 2=halo 3=spark 4=rim
//    location 2  aGlyph  float  glyph atlas cell 0..63, or -1 = ember dot
//    location 3  aSize   float  glyph height in world units (rs)
//    location 4  aBirth  float  birth (s) / phase offset (s)
//    location 5  aLife   float  life (s) / loop period (s)
//    location 6  aColor  vec3   linear RGB tint
//    location 7  aSeed   float  0..1
//    location 8  aSpin   float  glyph rot rad/s (peel/infall) · orbital omega (halo/spark/rim)
//    location 9  aLane   float  infall arm 0..2
//    location 10 aLift   float  lift / wobble / breathing amplitude
//    location 11 aBright float  brightness multiplier
//
//  UNIFORMS (per temporal sample):
//    uTime        float  sample time tk (s)
//    uSplice      float  hidden cut time (12.1667)
//    uCamPos, uCamRight, uCamUp, uCamFwd  vec3  (same basis as scene pass)
//    uTanHalf     float  tan(verticalFov/2)
//    uRes         vec2   canvas size in px
//    uBHDir       vec3   unit dir camera -> BH  = normalize(-uCamPos)
//    uShadowAlpha float  apparent shadow angular radius (rad), shadowGeometry()
//    uWeight      float  1/N for temporal accumulation (blend ONE, ONE)
//    uParticleGain float global gain (1.0)
//    uSizeMul     float  size multiplier (1.0)
//    uShutter     float  shutter fraction (0.58)
//    uFps         float  fps (30)
// ============================================================================
precision highp float;

layout(location = 0) in vec3  aPos0;
layout(location = 1) in float aCohort;
layout(location = 2) in float aGlyph;
layout(location = 3) in float aSize;
layout(location = 4) in float aBirth;
layout(location = 5) in float aLife;
layout(location = 6) in vec3  aColor;
layout(location = 7) in float aSeed;
layout(location = 8) in float aSpin;
layout(location = 9) in float aLane;
layout(location = 10) in float aLift;
layout(location = 11) in float aBright;

uniform float uTime;
uniform float uSplice;
uniform vec3  uCamPos;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamFwd;
uniform float uTanHalf;
uniform vec2  uRes;
uniform vec3  uBHDir;
uniform float uShadowAlpha;
uniform float uWeight;
uniform float uParticleGain;
uniform float uSizeMul;
uniform float uShutter;
uniform float uFps;
uniform float uSmearMul;

out vec3  vTint;
out float vAlpha;
out vec2  vCell;      // (col,row) of glyph cell; x < 0 → ember dot
out vec2  vVel;       // screen-space velocity dir (px, y down)
out float vSmear;     // motion-smear half length in glyph units
out float vRot;
out float vPix;
out float vEmber;

const float TAU = 6.28318530718;

vec3 rotY(vec3 p, float a) { return vec3(p.x * cos(a) - p.z * sin(a), p.y, p.x * sin(a) + p.z * cos(a)); }

// ---- analytic position as a function of time; alphaMul carries fades -------
vec3 posAt(float tt, out float alphaMul) {
  alphaMul = 0.0;

  if (aCohort < 0.5) {
    // ---------------------------------------------------------------- PEEL --
    // lifts off the codex surface (anchor = page point z=H), peels out (+y,+z),
    // then winds into the hole: r -> 2.28, angle winds +1.1..2.05 rad
    float age = (tt - aBirth) / aLife;
    if (age <= 0.0 || age >= 1.0) return vec3(0.0);
    float ph = age;
    float q = smoothstep(0.14, 1.0, ph);
    float r0 = length(aPos0.xz);
    float a0 = atan(aPos0.x, aPos0.z);
    float ang = a0 + (1.05 + 0.95 * aSeed) * pow(q, 1.35) + 0.5 * aLift * ph;
    float r = mix(r0, 2.28, pow(q, 1.75));
    float y = mix(aPos0.y, 0.30 * sin(ang * 2.1 + aSeed * 6.28), smoothstep(0.12, 0.95, ph));
    vec3 P = vec3(r * sin(ang), y, r * cos(ang));
    float peel = smoothstep(0.0, 0.16, ph) * (1.0 - smoothstep(0.24, 0.70, ph));
    P += vec3(0.22, 0.74, 1.08) * peel * aLift;
    float win = smoothstep(5.55, 6.20, tt) * (1.0 - smoothstep(11.05, 11.85, tt));
    alphaMul = win * smoothstep(0.0, 0.07, ph) * (1.0 - smoothstep(0.80, 1.0, ph));
    return P;
  }

  if (aCohort < 1.5) {
    // -------------------------------------------------------------- INFALL --
    // rides the 3 law-vortex arms (s = phi + 2.20 ln(r/6.5) + 0.085 t) inward
    float win = smoothstep(4.30, 5.70, tt) * (1.0 - smoothstep(11.72, 12.04, tt));
    float ph = fract((tt + aBirth) / aLife);
    float q = pow(ph, 1.55);
    float r = mix(aPos0.x, 2.34, q);
    float armW = TAU / 3.0;
    float arm = mod(aLane, 3.0);
    float strand = floor(aLane / 3.0);
    float phi = (arm + 0.5) * armW + (strand - 0.5) * 0.44 * armW
              - 2.20 * log(max(r, 0.2) / 6.5) - 0.085 * tt
              + aPos0.z + 0.30 * q * (aSeed - 0.5);
    float y = mix(aPos0.y, 0.07, smoothstep(0.06, 0.92, ph))
            + aLift * sin(phi * 3.0 + aSeed * 6.28) * (1.0 - q) * 0.55;
    alphaMul = win * smoothstep(0.0, 0.10, ph) * (1.0 - smoothstep(0.68, 1.0, ph));
    return vec3(r * cos(phi), y, r * sin(phi));
  }

  if (aCohort < 2.5) {
    // ---------------------------------------------------------------- HALO --
    // afterimage: slow orbital halo of legible glyphs around the black sun
    float win = smoothstep(12.20, 12.74, tt) * (1.0 - smoothstep(14.78, 15.0, tt));
    float dt = tt - 12.1667;
    float phi = aPos0.y + aSpin * dt;
    float r = aPos0.x + aLift * 0.65 * sin(phi * 2.0 + aSeed * 6.28);
    float y = aPos0.z + aLift * 0.50 * sin(phi * 2.0 + aSeed * 6.28 + 1.3);
    float tw = 0.80 + 0.20 * sin(tt * 1.6 + aSeed * 6.28);
    alphaMul = win * tw;
    return vec3(r * sin(phi), y, r * cos(phi));
  }

  if (aCohort < 3.5) {
    // --------------------------------------------------------------- SPARK --
    float ph = fract((tt + aBirth) / aLife);
    float win = tt < uSplice
      ? (0.48 + 0.35 * smoothstep(2.0, 6.0, tt) + 0.35 * smoothstep(8.4, 11.4, tt))
      : (0.68 + 0.08 * smoothstep(13.0, 14.0, tt));
    float ang = aPos0.y + aSpin * tt + 0.07 * sin(tt * 0.31 + aSeed * 6.28);
    float r = aPos0.x * (1.0 + 0.035 * sin(tt * 0.55 + aSeed * 9.0));
    float y = aPos0.z + aLift * sin(tt * 0.52 + aSeed * 6.28) + (ph - 0.5) * 0.4;
    float tw = 0.35 + 0.65 * (0.5 + 0.5 * sin(tt * 2.1 + aSeed * 6.28));
    alphaMul = win * tw * smoothstep(0.0, 0.18, ph) * (1.0 - smoothstep(0.82, 1.0, ph));
    return vec3(r * cos(ang), y, r * sin(ang));
  }

  // ------------------------------------------------------------------ RIM --
  float win = smoothstep(2.2, 4.6, tt) * (1.0 - smoothstep(11.92, 12.15, tt));
  float ang = aPos0.y + aSpin * tt;
  float r = aPos0.x + aLift * 0.24 * sin(tt * 2.0 + aSeed * 6.28);
  float y = aPos0.z + aLift * 0.40 * sin(tt * 1.6 + aSeed * 6.28);
  alphaMul = win * (0.62 + 0.38 * sin(tt * 4.0 + aSeed * 6.28));
  return vec3(r * cos(ang), y, r * sin(ang));
}

vec2 toScreen(vec3 P, out float zOut) {
  vec3 rel = P - uCamPos;
  float z = max(dot(rel, uCamFwd), 1e-3);
  zOut = z;
  float aspect = uRes.x / uRes.y;
  return vec2(dot(rel, uCamRight) / (z * uTanHalf * aspect),
              dot(rel, uCamUp) / (z * uTanHalf));       // NDC
}

void main() {
  float am;
  vec3 P = posAt(uTime, am);

  float z; vec2 ndc = toScreen(P, z);
  if (am <= 0.0008 || z < 0.45) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    vAlpha = 0.0; vTint = vec3(0.0); vCell = vec2(-1.0, 0.0);
    vVel = vec2(1.0, 0.0); vSmear = 0.0; vRot = 0.0; vPix = 1.0; vEmber = 1.0;
    return;
  }

  // ---- BH shadow fade: angular test (fade/kill anything projecting inside the
  // shadow, + soft penumbra); the lead asked for a clean black shadow.
  float ang = acos(clamp(dot(normalize(P - uCamPos), uBHDir), -1.0, 1.0));
  float inside = smoothstep(uShadowAlpha * 1.04, uShadowAlpha * 0.84, ang);
  float occ = 1.0 - inside;
  occ *= 1.0 - 0.45 * smoothstep(uShadowAlpha * 1.55, uShadowAlpha * 1.04, ang);

  // ---- screen-edge fade for big sprites
  float edge = smoothstep(1.22, 0.99, max(abs(ndc.x), abs(ndc.y)));
  // afterimage: fade the bottom arc before the title zone (screen y > ~0.68)
  float screenY = 0.5 - ndc.y * 0.5;
  if (uTime > uSplice) edge *= smoothstep(0.74, 0.60, screenY);
  // don't let sprites balloon when they fly very close to the lens
  edge *= smoothstep(1.0, 2.4, z);

  // ---- pixel size from perspective: aSize (rs) -> px at this depth
  float pix = aSize * uSizeMul * uRes.y / (2.0 * uTanHalf * z);
  pix = clamp(pix, 1.2, 86.0 * uRes.y / 2160.0);

  // ---- velocity for motion smear: finite difference 1/60 s
  float am2; vec3 P2 = posAt(uTime - 0.0167, am2);
  float z2; vec2 ndc2 = toScreen(P2, z2);
  vec2 s1 = vec2((ndc.x * 0.5 + 0.5) * uRes.x, (0.5 - ndc.y * 0.5) * uRes.y);
  vec2 s2 = vec2((ndc2.x * 0.5 + 0.5) * uRes.x, (0.5 - ndc2.y * 0.5) * uRes.y);
  vec2 vel = (am2 > 0.0008 && z2 > 0.45) ? (s1 - s2) : vec2(0.0);
  float speed = length(vel);
  vec2 vdir = speed > 1e-3 ? vel / speed : vec2(1.0, 0.0);
  float smear = clamp(speed * (uShutter / uFps) * 0.5 / max(pix, 1.0), 0.0, 0.30) * uSmearMul;

  gl_PointSize = pix * (1.0 + 2.0 * smear);
  gl_Position = vec4(ndc, 0.0, 1.0);

  float tw = 0.84 + 0.16 * sin(uTime * 2.3 + aSeed * 41.0);
  vTint = aColor * (aBright * uParticleGain);
  vAlpha = am * occ * edge * tw;
  vCell = aGlyph < 0.0 ? vec2(-1.0, 0.0) : vec2(mod(aGlyph, 8.0), floor(aGlyph / 8.0));
  vEmber = aGlyph < 0.0 ? 1.0 : 0.0;
  vVel = vdir;
  vSmear = smear;
  vRot = aSpin * uTime + aSeed * 6.2831853;
  vPix = pix;
}
