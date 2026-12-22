#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2  uTexel;    // 1 / source resolution
uniform float uSigma;    // sigma in source texels
uniform float uGain;
void main(){
  vec3 sum=vec3(0.0); float wsum=0.0;
  for(int i=-14;i<=14;i++){
    float x=float(i);
    float w=exp(-0.5*x*x/(uSigma*uSigma));
    sum += texture(uSrc, vUv+vec2(x*uTexel.x,0.0)).rgb*w;
    wsum += w;
  }
  outColor=vec4(sum/max(wsum,1e-5)*uGain,1.0);
}
