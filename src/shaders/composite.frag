#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;

uniform vec2  uRes;
uniform float uTime;
uniform float uSeed;        // frame index for grain
uniform float uExposure;
uniform float uBloomStrength;
uniform float uHalation;
uniform float uStreakStrength;
uniform float uCA;
uniform float uBarrel;
uniform float uVignette;
uniform float uGrain;
uniform float uWhiteout;
uniform float uEventPush;
uniform float uFinalDark;
uniform float uMasterFade;

uniform float uTitleA, uTitleGlow;
uniform float uTagA, uTagGlow;
uniform float uProA, uProGlow;
uniform float uEmberGain;
uniform vec2  uBHC;        // black-hole centre in aspect-corrected screen coords
uniform float uBHR;        // apparent shadow radius in frame-height units
uniform float uWarp;       // radial zoom/warp rush (0..1)
uniform float uFlare;      // radial rays + starburst energy
uniform float uShock1Mul, uShock1Amp;   // impact shock ring (11.64 s)
uniform float uShock2Mul, uShock2Amp;   // title-bloom shock ring (13.2–14.5 s)
uniform float uSweep, uSweepAmp;        // title light sweep
uniform float uFinalEnergy;             // 0 in the plunge, 1 in the afterimage
uniform float uArcA, uArcGlowA, uArcGain; // last-equation ghost orbit + lensed star arcs

uniform sampler2D uScene;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform sampler2D uBloom4;
uniform sampler2D uBloom5;
uniform sampler2D uStreakA;
uniform sampler2D uStreakB;
uniform sampler2D uTitleMain;
uniform sampler2D uTitleGlowTex;
uniform sampler2D uPrologue;
uniform sampler2D uPrologueGlow;
uniform sampler2D uArcMain;
uniform sampler2D uArcGlow;

float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*0.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 hash33(vec3 p){ p=fract(p*vec3(0.1031,0.1030,0.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
float luma(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }

vec3 sampleSceneCA(vec2 uv, vec2 p, float r2){
  float ca=uCA*r2;
  vec3 c;
  c.r=texture(uScene, uv+p*ca).r;
  c.g=texture(uScene, uv).g;
  c.b=texture(uScene, uv-p*ca).b;
  return c;
}

// Soft bokeh / firefly dust in the foreground — no texture, purely procedural.
vec3 embers(vec2 uv, float t){
  vec2 asp=vec2(uRes.x/uRes.y,1.0);
  vec3 acc=vec3(0.0);
  for(int i=0;i<3;i++){
    float fi=float(i);
    vec2 p=uv*asp;
    p += vec2(t*(0.005+0.004*fi), t*(0.002-0.002*fi))*(1.0+fi*0.5);
    p.x += 0.009*sin(t*0.31+fi*2.1+p.y*3.0);
    float scale=7.0+fi*5.0;
    vec2 g=p*scale; vec2 cell=floor(g); vec2 f=fract(g)-0.5;
    vec3 rnd=hash33(vec3(cell, fi*7.1+3.0));
    float has=step(0.925-0.03*fi, rnd.x);
    vec2 off=(hash33(vec3(cell+fi*13.0, 4.7))).xy-0.5;
    off*=0.62;
    vec2 d=f-off;
    float rad=0.018+0.055*rnd.y*(0.6+0.4*fi);
    float a=smoothstep(rad, rad*0.40, length(d));
    float tw=0.62+0.38*sin(t*(0.7+1.4*rnd.z)+rnd.x*29.0);
    float bright=0.018+0.12*pow(rnd.y,2.0);
    vec3 col=mix(vec3(1.0,0.38,0.10), vec3(1.0,0.82,0.52), rnd.z);
    if(i==2) col=mix(vec3(0.40,0.62,1.0), col, 0.40);
    acc += col*a*bright*tw*has;
  }
  return acc*uEmberGain*0.9;
}

float sweepBand(){
  float sx=mix(-0.20,1.20,uSweep);
  return exp(-pow((vUv.x+0.12*(vUv.y-0.80)-sx)/0.065,2.0))*uSweepAmp;
}

vec3 overlayLayer(vec3 col, sampler2D tex, float alpha){
  if(alpha<=0.0005) return col;
  vec4 c=texture(tex, vUv);
  float a=c.a*alpha;
  float sh=1.0+0.95*sweepBand();
  col=col*(1.0-0.42*a)+c.rgb*a*sh;
  col+=c.rgb*a*0.22*sweepBand();
  return col;
}
vec3 addGlow(vec3 col, sampler2D tex, float alpha, float gain){
  if(alpha<=0.0005) return col;
  vec4 c=texture(tex, vUv);
  return col + c.rgb*c.a*alpha*gain*(1.0+1.1*sweepBand());
}

void main(){
  vec2 aspect=vec2(uRes.x/uRes.y,1.0);
  vec2 p=vUv-0.5;
  vec2 pa=p*aspect;
  float r2=dot(pa,pa);

  // Large-format anamorphic optics: gentle barrel breathing + radial chromatic aberration.
  vec2 uv=0.5+p*(1.0+uBarrel*r2);
  // Out-of-barrel samples are clamped + given a soft optical edge falloff instead of a hard black
  // mask: bright event haze and the whiteout ramp now fill the frame edge-to-edge with no matte rim.
  float edgeD=min(min(vUv.x,1.0-vUv.x),min(vUv.y,1.0-vUv.y));
  float inb=0.68+0.32*smoothstep(0.0,0.030,edgeD);
  vec2 suv=clamp(uv,0.0,1.0);

  vec3 scene=sampleSceneCA(suv,p,r2)*inb;
  // Radial zoom/warp rush: multi-tap scene blur radiating from the black sun during collapse/event.
  if(uWarp>0.001){
    vec3 wacc=vec3(0.0); float wsum=0.0;
    vec2 wd=(uv-0.5)*aspect-uBHC;
    vec2 duv=wd/aspect;
    for(int i=0;i<5;i++){
      float fi=float(i)/4.0;
      float wt=(i==0?0.34:(i==1?0.24:(i==2?0.18:(i==3?0.14:0.10))));
      vec2 uvw=uv+duv*(uWarp*0.088*fi);
      vec2 cl=clamp(uvw,0.0,1.0);
      wacc+=sampleSceneCA(cl,p,r2)*wt; wsum+=wt;
    }
    scene=wacc/wsum*inb;
  }
  vec3 bloom=(texture(uBloom0,suv).rgb*0.50
            + texture(uBloom1,suv).rgb*0.50
            + texture(uBloom2,suv).rgb*0.46
            + texture(uBloom3,suv).rgb*0.40
            + texture(uBloom4,suv).rgb*0.32
            + texture(uBloom5,suv).rgb*0.24)*inb;
  vec3 halation=(texture(uBloom2,suv).rgb*0.48
               + texture(uBloom3,suv).rgb*0.58
               + texture(uBloom4,suv).rgb*0.62
               + texture(uBloom5,suv).rgb*0.56)*vec3(1.0,0.47,0.24)*inb;
  vec3 streak=(texture(uStreakA,suv).rgb*0.52+texture(uStreakB,suv).rgb*0.92)*vec3(1.0,0.78,0.52)*inb;

  vec3 col=scene*uExposure;
  col*=1.0+0.18*uEventPush;
  col += bloom*uBloomStrength + halation*uHalation + streak*uStreakStrength;
  col += embers(vUv,uTime);

  // ---- spectacle light: radial lens-flare rays, starburst, shock rings ----
  vec2 db=pa-uBHC;
  float rd=length(db);
  float ang=atan(db.y,db.x);
  float nr=rd/max(uBHR,0.02);
  float guard=1.0-uFinalDark*smoothstep(0.52,0.30,vUv.y);
  float ray1=pow(abs(sin(ang*7.0+0.85*sin(ang*3.0+uTime*0.43)+1.47)),14.0);
  float ray2=pow(abs(sin(ang*19.0-uTime*0.9+0.7*sin(ang*5.0-uTime*0.6))),30.0);
  float rayFall=exp(-rd/(uBHR*1.35+0.12));
  float rimGate=smoothstep(0.90*uBHR,1.32*uBHR,rd);
  vec3 rayCol=mix(vec3(1.0,0.68,0.38),vec3(0.68,0.84,1.0),smoothstep(1.3*uBHR,3.4*uBHR,rd));
  col += (ray1*0.85+ray2*0.40)*rayFall*rimGate*uFlare*guard*rayCol*0.80;
  // 8 short rotated diffraction spikes — replaces the old full-length HUD reticle cross.
  float spikes=0.0;
  for(int i=0;i<8;i++){
    float fi=float(i);
    float a0=0.30+fi*0.785398+0.10*sin(fi*2.7+uTime*0.35);
    vec2 dd=vec2(cos(a0),sin(a0));
    float s=dot(db,dd);
    float v=abs(dot(db,vec2(-dd.y,dd.x)));
    float len=0.085+0.055*uBHR;
    float q=s/max(len,0.01);
    float prof=smoothstep(0.0,0.20,q)*(1.0-smoothstep(0.45,1.0,q));
    prof*=smoothstep(0.94*uBHR,1.14*uBHR,s);
    spikes+=prof*exp(-pow(v/(0.0024+0.0032*uBHR),2.0))*(0.55+0.45*sin(fi*1.9+1.3));
  }
  col += spikes*uFlare*guard*vec3(1.0,0.88,0.72)*1.15;
  // soft wide anamorphic horizontal flare (no hard 1px line)
  float ana=exp(-pow(db.y/(0.004+0.012*uBHR),2.0))*exp(-pow(db.x/(0.55+0.9*uBHR),2.0));
  col += ana*uFlare*guard*vec3(1.0,0.84,0.62)*0.55;
  float srad1=uShock1Mul; float w1=0.010+0.008*uBHR;
  float ring1=exp(-pow((rd-srad1)/w1,2.0))+0.35*exp(-pow((rd-srad1)/(w1*3.2),2.0));
  ring1*=0.72+0.28*sin(ang*11.0+uTime*2.4);
  col += ring1*uShock1Amp*guard*(vec3(1.0,0.82,0.50)*1.20+vec3(0.55,0.76,1.0)*0.42);
  float srad2=uShock2Mul; float w2=0.010+0.008*uBHR;
  float ring2=exp(-pow((rd-srad2)/w2,2.0))+0.35*exp(-pow((rd-srad2)/(w2*3.0),2.0));
  ring2*=0.70+0.30*sin(ang*8.0+uTime*1.1+0.7);
  col += ring2*uShock2Amp*guard*vec3(1.0,0.70,0.35)*0.86;
  // Cold steel-blue inner rim + faint secondary golden halo around the shadow (eclipse hierarchy).
  float coldRim=exp(-pow((rd-uBHR*1.015)/(uBHR*0.013+0.0006),2.0));
  col += coldRim*(0.05+0.14*uFinalEnergy+0.15*uFlare)*guard*vec3(0.58,0.78,1.0);
  float ringB=exp(-pow((rd-uBHR*1.075)/(uBHR*0.016+0.0007),2.0));
  col += ringB*(0.025+0.08*uFinalEnergy+0.10*uFlare)*guard*vec3(1.0,0.74,0.42);

  // ---- LENSED STARFIELD ARCS / Einstein ring: space visibly bent around the shadow ----
  // Broken arcs of lensed starlight + a few intentionally-placed tangentially smeared star glints.
  // (No polar hash grid → avoids the "beaded chain" look; reads as warped background.)
  vec3 arcCol=vec3(0.0);
  for(int i=0;i<3;i++){
    float fi=float(i);
    float r0=1.14+fi*0.105+0.014*sin(ang*3.0+fi*1.7+uTime*0.10);
    float aw=0.0060+0.0026*fi;
    float band=exp(-pow((nr-r0)/aw,2.0));
    float seg=smoothstep(0.38,0.68,0.5+0.5*sin(ang*(1.25+fi*0.75)+fi*2.1+0.42*sin(ang*3.0-fi*0.7+uTime*0.08)));
    float faint=0.045+0.065*(0.5+0.5*sin(ang*(6.0+fi*2.0)+fi*1.3+uTime*0.07));
    float a=band*seg*faint;
    for(int j=0;j<4;j++){
      float fj=float(j);
      float aj=0.75+fi*1.13+fj*1.57+0.37*sin(fi*2.3+fj*1.9+0.6);
      float da=atan(sin(ang-aj),cos(ang-aj));
      float wA=0.020+0.008*fj;
      float g=exp(-pow(da/wA,2.0));
      float tw=0.72+0.28*sin(uTime*(0.6+0.35*fj)+fi*2.1+fj*1.4);
      a+=band*g*tw*(0.85+0.55*sin(fi*1.7+fj*2.3+0.4));
    }
    arcCol+=a*mix(vec3(0.68,0.82,1.0),vec3(1.0,0.88,0.70),fract(fi*0.37+0.21));
  }
  float ein=exp(-pow((nr-1.20)/0.050,2.0))*0.050*(0.3+0.7*pow(0.5+0.5*sin(ang*2.0+1.3+uTime*0.10),2.0));
  arcCol+=ein*vec3(0.58,0.74,1.0);
  float arcGate=smoothstep(1.04,1.10,nr);
  col += arcCol*arcGate*guard*uArcGain*1.32;

  // ABYSS: crush the shadow interior so bloom, the foreground disk band and stray light can
  // never turn the void into a glowing ring. The black hole must own the frame.
  col *= mix(0.42,1.0,smoothstep(0.52,1.0,nr));

  // Whiteout: warm-gold nuclear flash that hides the splice and then reveals the black sun.
  float wo=clamp(uWhiteout,0.0,1.0);
  float flash=wo*wo*wo;
  vec3 fcol=mix(vec3(1.0,0.76,0.44),vec3(1.0,0.93,0.78),exp(-rd*rd/(0.35+uBHR*1.8)));
  col += flash*(fcol*(1.6+7.2*flash));
  col += flash*bloom*1.6 + flash*streak*2.2;

  // Filmic tone map + display transfer.
  col=aces(col);
  col=pow(max(col,0.0),vec3(1.0/2.2));

  // Grade: cool velvet shadows, warm highlights, dense but open contrast.
  float lum=luma(col);
  col=mix(vec3(lum),col,1.12);
  col=(col-0.5)*1.07+0.5;
  float sh=1.0-smoothstep(0.0,0.24,lum);
  col+=vec3(0.004,0.009,0.020)*sh;
  col*=vec3(1.015,1.0,0.972);
  col=max(col,0.0);

  // Vignette + protected lower third for the final lockup.
  float vg=smoothstep(0.30,1.06,length(pa)*1.04);
  col*=1.0-uVignette*vg;
  col*=mix(1.0,1.0-0.68*smoothstep(0.55,0.94,vUv.y),uFinalDark);
  // Soft protective shadow behind the lockup: the lower third stays near-black, not orange-soaked.
  float tz=uFinalDark*smoothstep(0.36,0.24,vUv.y)*(1.0-smoothstep(0.05,0.0,vUv.y));
  col*=1.0-0.28*tz;

  // Whiteout veil in display space (fully covers the cut at peak).
  float veil=smoothstep(0.72,0.99,wo);
  vec3 veilCol=mix(vec3(0.97,0.84,0.58),vec3(0.992,0.952,0.865),exp(-rd*rd/(0.55+uBHR*2.2)));
  col=mix(col, veilCol, veil*0.955);
  col += (ray1*0.8+ray2*0.35)*rimGate*exp(-rd/(uBHR*2.2+0.25))*pow(wo,1.5)*guard*vec3(1.0,0.86,0.64)*0.11;
  col+=vec3(1.0,0.72,0.38)*pow(wo,9.0)*0.22;

  // ---- "The last equation" ghost-orbit arc: soft dark underlay → glow → curved equation ----
  if(uArcA>0.001){
    vec2 qa=pa-vec2(0.0,0.10);
    float ra=length(qa);
    float aa=atan(qa.x,-qa.y);
    float under=exp(-pow((ra-0.302)/0.055,2.0))*smoothstep(0.68,0.36,abs(aa));
    float lane=exp(-pow((ra-0.302)/0.085,2.0))*smoothstep(0.78,0.34,abs(aa));
    col*=1.0-0.78*uArcA*under;
    col*=1.0-0.30*uArcA*lane;
    col=addGlow(col,uArcGlow,uArcGlowA,0.78);
    col=overlayLayer(col,uArcMain,uArcA);
  }

  // Typography — warm ivory + restrained glow.
  col=addGlow(col,uTitleGlowTex,uTitleGlow,0.55);
  col=overlayLayer(col,uTitleMain,uTitleA);
  col=addGlow(col,uPrologueGlow,uProGlow,0.28);
  col=overlayLayer(col,uPrologue,uProA);

  // Highlight rolloff, grain, dither, master fade.
  col=col/(1.0+0.10*max(col-0.86,0.0));
  col=clamp(col,0.0,1.0);
  vec2 gp=gl_FragCoord.xy;
  float g1=hash12(gp+vec2(uSeed*37.13,uSeed*17.71));
  float g2=hash12(gp*1.37+vec2(91.7+uSeed*11.3,-uSeed*23.9));
  float gr=((g1-0.5)*0.7+(g2-0.5)*0.3);
  float gw=0.35+0.65*(1.0-smoothstep(0.0,0.55,lum));
  col+=gr*uGrain*gw;
  col+=(hash12(gp+vec2(7.31+uSeed*3.1,1.7))-0.5)/255.0;
  col=clamp(col*uMasterFade,0.0,1.0);
  outColor=vec4(col,1.0);
}
