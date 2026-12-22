#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2  uTexel;     // 1 / source resolution
uniform float uExposure;
uniform float uThreshold;
uniform float uKnee;
uniform float uFirst;     // 1 = threshold the taps; 0 = plain downsample

float luma(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }
vec3 shape(vec3 c){
  c*=uExposure;
  float l=luma(c);
  float k=clamp((l-uThreshold)/max(uKnee,1e-4),0.0,1.0);
  return min(c,vec3(80.0))*k*k;
}
vec3 tap(vec2 o){
  vec3 c=texture(uSrc,vUv+o*uTexel).rgb;
  return uFirst>0.5 ? shape(c) : c;
}
void main(){
  // 13-tap physically-weighted downsample (Jimenez / COD style).
  vec3 a=tap(vec2(-2,-2)), b=tap(vec2(0,-2)), c=tap(vec2(2,-2));
  vec3 d=tap(vec2(-2,0)),  e=tap(vec2(0,0)),  f=tap(vec2(2,0));
  vec3 g=tap(vec2(-2,2)),  h=tap(vec2(0,2)),  i=tap(vec2(2,2));
  vec3 j=tap(vec2(-1,-1)), k=tap(vec2(1,-1));
  vec3 l=tap(vec2(-1,1)),  m=tap(vec2(1,1));
  vec3 col = e*0.125 + (a+c+g+i)*0.03125 + (b+d+f+h)*0.0625 + (j+k+l+m)*0.125;
  outColor=vec4(max(col,0.0),1.0);
}
