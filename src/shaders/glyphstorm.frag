#version 300 es
// ============================================================================
//  glyphstorm.frag — additive point-sprite glyph / ember shading
//  Atlas: 8x8 cells (256 px), RGBA white ink + straight alpha; cell row-major.
//  Sample with textureLod (explicit mip from sprite pixel size) so derivatives
//  are never needed across the point-sprite quad.
//  4-tap smear along the screen-space velocity direction → single-sample
//  motion blur (temporal accumulation also adds true multi-sample blur).
// ============================================================================
precision highp float;

uniform sampler2D uGlyph;
uniform float uWeight;        // 1/N for temporal accumulation

in vec3  vTint;
in float vAlpha;
in vec2  vCell;               // (col,row), x < 0 → ember dot
in vec2  vVel;                // screen velocity dir, px, y down
in float vSmear;              // smear half length in glyph units
in float vRot;
in float vPix;
in float vEmber;

out vec4 o;

void main(){
  if (vAlpha <= 0.0006) discard;

  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q.y = -q.y;                                   // y up

  float a = 0.0;
  if (vEmber > 0.5) {
    float r2 = dot(q, q);
    float core = exp(-r2 * 7.0);
    float halo = exp(-r2 * 1.9);
    a = core + 0.34 * halo;
    a += 0.45 * exp(-r2 * 60.0);                // hot pin core
  } else {
    float c = cos(vRot), s = sin(vRot);
    vec2 g = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);   // glyph space
    float sc = 1.0 / (1.0 + 2.0 * vSmear);
    vec2 gg = g * sc;
    vec2 vg = vec2(c * vVel.x - s * vVel.y, s * vVel.x + c * vVel.y);
    vg = vec2(vg.x, -vg.y);                      // vVel is screen y-down
    float lod = clamp(log2(256.0 / max(vPix, 1.0)), 0.0, 6.0);
    float acc = 0.0, wsum = 0.0;
    for (int i = 0; i < 4; i++) {
      float f = (float(i) - 1.5) * 0.62 * vSmear;
      vec2 d = gg - vg * f * 1.35;
      vec2 lc = clamp(d, vec2(-0.985), vec2(0.985));
      vec2 uv = vec2((vCell.x + 0.5 + 0.5 * lc.x) / 8.0,
                     (vCell.y + 0.5 - 0.5 * lc.y) / 8.0);
      float w = (i == 1 || i == 2) ? 1.0 : 0.62;
      acc += w * textureLod(uGlyph, uv, lod).a;
      wsum += w;
    }
    a = acc / wsum;
    a = a * a * 0.35 + a * 0.65;                 // slightly crisper core
  }

  o = vec4(vTint * a * vAlpha * uWeight, 1.0);
}
