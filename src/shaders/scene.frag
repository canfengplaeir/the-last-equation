#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
out vec4 outColor;

// =============================================================================
// THE LAST EQUATION — HDR scene pass
// Raw WebGL2 / GLSL ES 3.00. No engine.
//
// Units: rs = 1. Black hole at origin. Accretion disk in y = 0. +Y up.
// Null geodesics in Schwarzschild exterior:  x'' = -1.5 h^2 x / r^5, h = |x × v|.
// Photon sphere r = 1.5; critical impact parameter b_c = 3*sqrt(3)/2 = 2.598076.
// The codex membrane (a live heightfield z = H(x,y,t)) and the equatorial law
// vortex are traced along the same lensed photon path as the disk and stars.
// =============================================================================

uniform vec2  uRes;
uniform float uTime;
uniform vec3  uCamPos;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamFwd;
uniform float uTanHalf;
uniform float uPixelAngle;
uniform vec2  uJitter;
uniform float uWeight;

uniform float uCollapse;       // 0..1 codex tearing / funnel distortion
uniform float uVortex;         // 0..1 equatorial spiral of equations
uniform float uSheetAmount;    // 0..1 codex presence
uniform float uSkyGain;

uniform sampler2D uAtlas;
uniform int   uAtlasMode;      // 0 = debug grayscale, 1 = RG (fine, hero)

// scene tunables (allows live preview / QA without rebuilding)
uniform float uDiskInner;
uniform float uDiskOuter;
uniform float uDiskBright;
uniform float uDiskOpacity;
uniform float uBeamExp;
uniform float uDoppler;
uniform float uTempFalloff;
uniform float uOrbitSpeed;
uniform float uSpiral;
uniform float uCoronaGain;
uniform float uRingGain;
uniform float uStarGain;
uniform float uSkyBand;
uniform float uVortexGain;
uniform float uSheetGain;
// Spectacle Edition volumetric energy
uniform float uJetGain;        // 0 = none; ~1.2 = event blaze; ~0.7 = afterimage pillars
uniform float uJetHeat;
uniform float uJetLowerLen;    // world-space -Y beam length (truncated in afterimage for title safety)
uniform float uJetUpperLen;
uniform float uFlareGain;      // accretion hot knots / prominence loops / blue inner torus
uniform float uShockGain;      // expanding lensed shock shell at event
uniform float uShockR;

const float PI  = 3.141592653589793;
const float TAU = 6.283185307179586;
const float BC  = 2.598076211353316;
const float ESCAPE_R = 42.0;
const float R_ESC = 42.0;
#define MAX_STEPS 240

// =============================================================================
// Hashes / noises
// =============================================================================
float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash13(vec3 p3){ p3 = fract(p3*0.1031); p3 += dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3,p3.yxz+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 hash32(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yzz)*p3.zyx); }
float hash31(vec3 p3){ p3 = fract(p3*0.1031); p3 += dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }

float noise2(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float a=hash12(i), b=hash12(i+vec2(1,0)), c=hash12(i+vec2(0,1)), d=hash12(i+vec2(1,1));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
}
float fbm2(vec2 p){
  float s=0.0, a=0.5;
  for(int i=0;i<4;i++){ s+=a*noise2(p); p=p*2.03+vec2(17.1,9.3); a*=0.5; }
  return s/0.9375;
}

float cylNoise(vec2 p, float per){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float y0=mod(i.y,per), y1=mod(i.y+1.0,per);
  float a=hash21(vec2(i.x,y0)), b=hash21(vec2(i.x+1.0,y0));
  float c=hash21(vec2(i.x,y1)), d=hash21(vec2(i.x+1.0,y1));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
}
float fbmC(vec2 p, float per, int oct){
  float s=0.0, amp=0.5, norm=0.0;
  for(int i=0;i<oct;i++){
    s += amp*cylNoise(p,per); norm += amp;
    p = vec2(p.x*2.0+17.31, p.y*2.0); per*=2.0; amp*=0.5;
  }
  return s/norm;
}
float ridgedC(vec2 p, float per, int oct){
  float s=0.0, amp=0.5, norm=0.0;
  for(int i=0;i<oct;i++){
    float v=cylNoise(p,per); v=1.0-abs(2.0*v-1.0);
    s += amp*v*v; norm += amp;
    p = vec2(p.x*2.0+9.71, p.y*2.0); per*=2.0; amp*=0.5;
  }
  return s/norm;
}
float vnoise3(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float n000=hash31(i), n100=hash31(i+vec3(1,0,0)), n010=hash31(i+vec3(0,1,0)), n110=hash31(i+vec3(1,1,0));
  float n001=hash31(i+vec3(0,0,1)), n101=hash31(i+vec3(1,0,1)), n011=hash31(i+vec3(0,1,1)), n111=hash31(i+vec3(1,1,1));
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y), mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y), f.z);
}
float fbm3(vec3 p, int oct){
  float s=0.0, amp=0.5, norm=0.0;
  for(int i=0;i<oct;i++){ s+=amp*vnoise3(p); norm+=amp; p=p*2.02+vec3(11.7,5.3,8.9); amp*=0.5; }
  return s/norm;
}

// =============================================================================
// Art-directed heat ramp: deep ember -> molten amber -> gold -> white hot -> blue-white
// T ~ 0.25..1.9
// =============================================================================
float stretch(float n, float k){ return 0.5 + (n - 0.5) * k; }
float ridgeLine(float n, float pw){ return pow(max(0.0, 1.0 - abs(2.0 * n - 1.0)), pw); }

// Art-directed heat ramp: deep ember -> molten amber -> gold -> white hot -> blue-white
// T ~ 0.25..1.9
vec3 heatRamp(float T){
  vec3 c = vec3(0.30, 0.020, 0.002);
  c = mix(c, vec3(0.86, 0.100, 0.008), smoothstep(0.16, 0.36, T));
  c = mix(c, vec3(1.00, 0.255, 0.028), smoothstep(0.36, 0.54, T));
  c = mix(c, vec3(1.00, 0.455, 0.085), smoothstep(0.54, 0.72, T));
  c = mix(c, vec3(1.00, 0.680, 0.245), smoothstep(0.72, 0.90, T));
  c = mix(c, vec3(1.00, 0.920, 0.760), smoothstep(0.90, 1.00, T));
  c = mix(c, vec3(0.78, 0.880, 1.000), smoothstep(1.00, 1.10, T));
  c = mix(c, vec3(0.48, 0.740, 1.000), smoothstep(1.10, 1.30, T));
  c = mix(c, vec3(0.34, 0.600, 1.000), smoothstep(1.30, 1.62, T));
  c = mix(c, vec3(0.26, 0.480, 0.980), smoothstep(1.62, 2.00, T));
  return c;
}

// =============================================================================
// Sky: lensed procedural starfield + indigo galactic band. No stock sky.
// =============================================================================
vec2 cubeUV(vec3 d, out float face){
  vec3 a=abs(d);
  if(a.x>=a.y && a.x>=a.z){ face=d.x>0.0?0.0:1.0; return vec2(d.z,d.y)/a.x; }
  else if(a.y>=a.z){ face=d.y>0.0?2.0:3.0; return vec2(d.x,d.z)/a.y; }
  else { face=d.z>0.0?4.0:5.0; return vec2(d.x,d.y)/a.z; }
}
vec3 starLayer(vec3 dir, float scale, float seedOff, float density, float sigBase, float gain, float spikeAmt, float pxAng){
  float face; vec2 uv=cubeUV(dir,face);
  vec2 sp=uv*scale+0.5; vec2 cell=floor(sp);
  vec3 rnd=hash32(cell+vec2(seedOff*37.0, face*53.0+seedOff*7.0));
  if(rnd.x>density) return vec3(0.0);
  vec2 jit=hash22(cell*1.37+vec2(seedOff*11.0+5.0, face*7.3));
  vec2 starPos=cell+0.5+(jit-0.5)*0.60;
  vec2 dpx=sp-starPos; vec2 da=dpx/scale; float ang=length(da);
  float sig=max(sigBase*(0.70+0.75*rnd.y), pxAng*0.62);
  float core=exp(-0.5*(ang*ang)/(sig*sig));
  float halo=0.030*exp(-ang/(sig*3.0));
  float m=fract(rnd.x*13.71+rnd.y*7.37+rnd.z*3.13);
  float spikes=0.0;
  if(spikeAmt>0.0){
    float sm=smoothstep(0.66,0.94,m);
    float sx=exp(-abs(da.x)/(sig*0.50))*exp(-abs(da.y)/(sig*5.0));
    float sy=exp(-abs(da.y)/(sig*0.50))*exp(-abs(da.x)/(sig*5.0));
    spikes=spikeAmt*sm*(sx+sy);
  }
  float bright=gain*(0.055+0.945*pow(m,6.0));
  float tintMix=fract(rnd.z*5.37+rnd.y*2.17);
  vec3 tint=mix(vec3(0.68,0.80,1.00), vec3(1.00,0.87,0.70), smoothstep(0.28,0.80,tintMix));
  tint=mix(tint, vec3(1.0), 0.30*smoothstep(0.55,0.95,m));
  return tint*bright*(core+halo+spikes);
}
vec3 skyColor(vec3 dir){
  // dust-laced indigo galactic band, crossing the top-left negative space at hero
  vec3 bn=normalize(vec3(0.16,-0.94,-0.26));
  float lat=dot(dir,bn);
  float band=exp(-0.5*(lat*lat)/(0.215*0.215));
  float cl=fbm3(dir*3.1+vec3(2.7,8.1,4.4),4);
  float cl2=fbm3(dir*7.4+vec3(9.1,1.3,3.3),3);
  float dust=smoothstep(0.48,0.70,fbm3(dir*5.3+vec3(3.1,7.7,1.2),3));
  float clouds=smoothstep(0.28,0.80,cl*0.72+cl2*0.28);
  float dens=band*(0.18+0.95*clouds)*(1.0-0.78*dust);
  vec3 indigo=vec3(0.036,0.054,0.108), teal=vec3(0.018,0.052,0.068), warm=vec3(0.080,0.050,0.032);
  vec3 bandCol=mix(indigo,teal,smoothstep(0.25,0.8,cl2));
  bandCol=mix(bandCol,warm,0.35*smoothstep(0.45,0.9,cl)*smoothstep(0.3,0.7,band));
  vec3 col=bandCol*dens*uSkyBand*0.80;
  col+=vec3(0.005,0.008,0.014)*(0.4+0.6*fbm3(dir*1.6+3.0,2));
  float ext=1.0-0.60*dust*band;
  vec3 st=vec3(0.0);
  st+=starLayer(dir, 5.2, 1.0, 0.13, 0.0016, 21.0, 0.26, uPixelAngle);
  st+=starLayer(dir, 11.5, 2.0, 0.17, 0.00095, 5.6, 0.09, uPixelAngle);
  st+=starLayer(dir, 27.0, 3.0, 0.085, 0.00062, 1.5, 0.0, uPixelAngle);
  st+=starLayer(dir, 56.0, 4.0, 0.030, 0.00045, 0.46, 0.0, uPixelAngle);
  col+=st*uStarGain*ext;
  return col*uSkyGain;
}

// =============================================================================
// Accretion disk — called at each y = 0 plane crossing.
// Turbulent ridged filaments, Keplerian shear, Doppler beaming, gravitational redshift.
// =============================================================================
void addDisk(vec3 p, vec3 vp, float rCam, inout vec3 col, inout float trans){
  float rr=length(p.xz);
  float rIn=uDiskInner, rOut=uDiskOuter;
  if(rr<rIn || rr>rOut) return;

  float inner=smoothstep(rIn, rIn+0.14, rr);
  float outer=1.0-smoothstep(rOut-3.0, rOut, rr);
  float lr=log(rr);
  float turn=atan(p.z,p.x)/TAU;
  float om=sqrt(0.5/(rr*rr*rr));
  float ws=turn + om*uTime*uOrbitSpeed/TAU + uSpiral*lr/TAU;

  // sheared polar turbulence (periodic in azimuth; all v-scales integer)
  float u=lr*12.6;
  float v6=ws*6.0, v10=ws*10.0, v14=ws*14.0, v21=ws*21.0, v28=ws*28.0, v42=ws*42.0;

  // low-frequency domain warps bend the filaments into flame tongues
  float w1=fbmC(vec2(u*0.22+3.1, v6+0.7), 6.0, 3)-0.5;
  float w2=fbmC(vec2(u*0.42+7.7, v14+2.5+w1*8.0), 14.0, 3)-0.5;

  float nBody=fbmC(vec2(u*0.34+1.3+w1*5.0, v10+w2*10.0), 10.0, 4);
  float n2=fbmC(vec2(u*0.72+4.2+w1*4.0+w2*3.0, v28+w1*22.0), 28.0, 4);
  float n3=fbmC(vec2(u*1.30+8.8+w1*5.0, v42+w2*28.0), 42.0, 3);
  float n4=fbmC(vec2(u*0.32+5.1+w1*3.0, v42+w1*22.0+w2*18.0), 42.0, 3);
  float lanes=fbmC(vec2(u*0.50+9.0, v6+1.1+w2*8.0), 6.0, 3);
  float nCloud=fbmC(vec2(u*0.82+4.7+w1*5.0+w2*4.0, v21+w2*16.0), 21.0, 4);

  float sBody=stretch(nBody,2.2), s2=stretch(n2,2.5), s3=stretch(n3,2.6), s4=stretch(n4,2.0);
  float sLanes=stretch(lanes,2.2), sCloud=stretch(nCloud,2.2);

  float tA=ridgeLine(s2,3.0), tB=ridgeLine(s3,2.6), tC=ridgeLine(s4,3.0);
  float web=tA*(0.22+0.78*tB);
  float arcs=tC*(0.30+0.70*tA);
  float sparks=smoothstep(0.72,0.96,0.6*s3+0.4*s2)*(0.4+0.6*tA);
  float body=smoothstep(0.34,0.76,sBody);
  float fil=clamp(0.62*web+0.55*arcs+0.25*sparks,0.0,1.0);

  float flareN=stretch(fbmC(vec2(u*0.30+21.0, v6+8.0+w2*8.0), 6.0, 3),2.0);
  float flare=smoothstep(0.38,0.80,flareN);
  float hs=exp(-pow((u-18.2)/1.7,2.0)-pow((v6-11.3)/1.10,2.0));
  hs+=0.60*exp(-pow((u-14.2)/1.05,2.0)-pow((v6-11.9)/0.80,2.0));
  hs+=0.50*exp(-pow((u-23.0)/1.9,2.0)-pow((v6-4.8)/1.30,2.0));
  hs=clamp(hs,0.0,1.0);
  flare=clamp(0.72*flare+0.70*hs,0.0,1.35);

  float sheet=smoothstep(0.32,0.72,sBody);
  float cloud=smoothstep(0.30,0.74,sCloud);
  float smoke=sheet*(0.30+0.70*cloud)*(0.55+0.45*tA);
  float hot=1.15*web+0.95*arcs+0.35*sparks+0.20*tB*tC;

  float gap=smoothstep(0.30,0.56,sLanes);
  float radialBand=0.62+0.38*smoothstep(0.25,0.82,fbmC(vec2(u*0.30+12.0, v6+4.0+w1*4.0), 6.0, 2));
  float clump=smoothstep(0.34,0.82,sBody*0.55+s2*0.45);

  float rim=exp(-pow((rr-rIn-0.14)/0.30,2.0));
  float rim2=exp(-pow((rr-rIn-1.10)/0.80,2.0));

  vec3 ephi=normalize(cross(vec3(0.0,1.0,0.0), vec3(p.x,0.0,p.z)+vec3(1e-6,0.0,0.0)));
  float beta=min(sqrt(0.5/rr)/sqrt(max(1.0-1.0/rr,0.02)),0.90);
  float nphi=dot(-normalize(vp), ephi);
  float gam=inversesqrt(1.0-beta*beta);
  float delta=1.0/(gam*(1.0-beta*nphi));
  float grav=sqrt(max(1.0-1.0/rr,0.01))/sqrt(max(1.0-1.0/rCam,0.01));
  float g=mix(1.0, delta*grav, uDoppler);

  float Tb=pow(rIn/rr, uTempFalloff)*1.06*(1.0+0.30*rim+0.10*rim2)*(1.0+0.14*fil);
  float Tobs=Tb*pow(g,1.25)*(0.80+0.26*cloud+0.10*fil+0.12*flare);
  vec3 c=heatRamp(Tobs);

  float emiss=(0.78*smoke+(0.14+0.46*flare)*hot+0.10*flare*(0.5+0.5*tA))*mix(0.18,1.0,gap)*radialBand*(0.50+0.50*clump);
  float env=pow(rIn/rr,1.30)*(1.0+0.80*rim+0.22*rim2)*inner*outer;
  float lum=uDiskBright*2.05*env*emiss*(pow(max(g,0.05),uBeamExp)+0.085);

  vec3 radiance=c*lum;
  float alpha=clamp((0.12+0.70*body*(0.35+0.65*tA)+0.80*fil+0.26*smoke)*(0.65+0.55*flare)*mix(0.12,1.0,gap)*inner*outer*uDiskOpacity,0.0,0.975);

  // tiny warm ember accent + cool-white inner lip accent (keeps the fire from going monochrome)
  radiance += vec3(1.0,0.30,0.06)*lum*0.07;
  radiance += vec3(0.58,0.78,1.0)*lum*smoothstep(1.18,1.55,g)*(0.30+0.70*rim)*0.25;

  // ---- SPECTACLE flares: azimuthal hot knots + blue-white inner rim (lensed with the disk) ----
  if(uFlareGain>0.001){
    float ang=turn*TAU;
    float phiF=2.35+0.38*uTime;
    float dphi0=atan(sin(ang-phiF),cos(ang-phiF));
    float kA=exp(-pow(dphi0/0.50,2.0))*exp(-pow((rr-3.45)/0.50,2.0));
    float dphi1=atan(sin(ang-phiF-2.094),cos(ang-phiF-2.094));
    float kB=exp(-pow(dphi1/0.42,2.0))*exp(-pow((rr-5.10)/0.95,2.0));
    float dphi2=atan(sin(ang-phiF-4.189),cos(ang-phiF-4.189));
    float kC=exp(-pow(dphi2/0.40,2.0))*exp(-pow((rr-7.60)/1.40,2.0));
    float knot=kA*1.30+kB*0.95+kC*0.62;
    vec3 hotCol=mix(vec3(1.0,0.80,0.52),vec3(0.70,0.86,1.0),smoothstep(0.30,0.95,kA*1.1+kB*0.6));
    radiance += hotCol*knot*uFlareGain*env*(0.55+0.65*flare)*(0.40+1.05*pow(max(g,0.04),1.55))*1.9;
    radiance += vec3(0.66,0.84,1.0)*env*(rim+0.45*rim2)*uFlareGain*(0.30+0.70*flare)*(0.45+0.80*pow(max(g,0.05),1.4))*0.42;
  }

  col += trans*radiance;
  trans *= (1.0-alpha);
}

// =============================================================================
// Volumetric corona / disk atmosphere (never fills the shadow; removed for captured rays).
// =============================================================================
vec3 coronaAt(vec3 m, vec3 vm, float rCam){
  float rc=length(m);
  if(rc>26.0) return vec3(0.0);
  float rr=length(m.xz);
  float rrc=max(rr,1.8);
  float H=0.14+0.050*rr;
  float hz=exp(-(m.y*m.y)/(H*H));
  float radial=smoothstep(uDiskInner*0.55, uDiskInner+0.2, rr)
             * pow(uDiskInner/max(rr,uDiskInner),1.65)
             * (1.0-smoothstep(uDiskOuter-3.0, uDiskOuter+2.0, rr));
  float turn=atan(m.z,m.x)/TAU;
  float om=sqrt(0.5/(rrc*rrc*rrc));
  float ws=turn + om*uTime*uOrbitSpeed/TAU + uSpiral*log(rrc)/TAU;
  float n=fbmC(vec2(log(rrc)*3.0+4.0, ws*4.0),4.0,2);
  float dens=hz*radial*(0.30+0.95*n);
  vec3 ephi=normalize(cross(vec3(0.0,1.0,0.0), vec3(m.x,0.0,m.z)+vec3(1e-6,0.0,0.0)));
  float beta=min(sqrt(0.5/rrc)/sqrt(max(1.0-1.0/rrc,0.03)),0.85);
  float nphi=dot(-normalize(vm),ephi);
  float gam=inversesqrt(1.0-beta*beta);
  float delta=1.0/(gam*(1.0-beta*nphi));
  float grav=sqrt(max(1.0-1.0/rrc,0.02))/sqrt(max(1.0-1.0/rCam,0.01));
  float g=mix(1.0,delta*grav,uDoppler);
  // thin hot shell hugging the photon sphere; discarded for captured rays in the loop
  float sph=exp(-pow((rc-1.68)/0.34,2.0));
  float sphAz=0.55+0.45*cos(atan(m.z,m.x)*2.0+uTime*0.5+0.8);
  vec3 cAtm=heatRamp(clamp(0.58*g+0.14,0.0,1.5));
  vec3 cSph=heatRamp(clamp(1.02+0.18*g,0.0,1.5));
  vec3 e=cAtm*dens*0.21*pow(max(g,0.1),2.0);
  e+=cSph*sph*sphAz*0.115;
  // SPECTACLE: blue-white inner torus flash (flare energy, never fills the shadow)
  float tor=exp(-pow((rc-3.05)/0.85,2.0))*exp(-pow(m.y/0.62,2.0));
  e+=vec3(0.46,0.74,1.0)*tor*(0.75+0.25*cos(atan(m.z,m.x)*3.0-uTime*1.8))*0.22*uFlareGain;
  return e;
}

// =============================================================================
// The Codex — a living gilded membrane z = H(x,y,t).
// =============================================================================
float sheetXMin(float y){
  // boundary sweeps up-right, hugging the shadow at disk height and clearing the top-left sky
  // below the disk plane the page recedes right, uncovering the lower-left starfield and keeping
  // the accretion fire unobstructed.
  return 0.92 + 6.3*smoothstep(0.2,5.4,y) + 3.5*smoothstep(5.4,8.6,y)
       + 4.4*smoothstep(-0.4,-7.2,y) + 0.09*sin(y*1.1+0.7);
}
float sheetH(vec2 p, float t){
  float x=p.x, y=p.y;
  float z=0.30*x + 0.19*y - 0.80;
  z += 0.64*sin(0.38*x+0.17*y-0.20*t) + 0.27*sin(0.77*y-0.30*x+0.14*t);
  z += 0.16*sin(1.45*x+0.85*y+0.30*t)*smoothstep(0.0,6.0,x);
  z += 1.55*smoothstep(5.0,10.5,y)*(0.62+0.38*sin(0.30*x+0.25*t+1.0));
  z += 0.55*smoothstep(8.0,16.0,x)*(0.6+0.4*sin(0.5*y-0.2*t));
  float rr=length(vec2(x-1.35,y-0.40));
  z -= 2.25*exp(-rr*rr/12.0)*(0.85+0.15*sin(rr*1.2-0.8*t));
  float ang=atan(y-0.5,x-1.2);
  z += 0.30*sin(3.0*ang-0.85*log(max(rr,0.4))+0.35*t)*smoothstep(10.0,2.0,rr);
  z += uCollapse*0.65*sin(2.1*ang-1.2*log(max(rr,0.3))+0.8*t)*exp(-rr*0.14);
  return z;
}
vec3 sheetNormal(vec2 p, float t){
  float e=0.035;
  float hx=(sheetH(p+vec2(e,0.0),t)-sheetH(p-vec2(e,0.0),t))/(2.0*e);
  float hy=(sheetH(p+vec2(0.0,e),t)-sheetH(p-vec2(0.0,e),t))/(2.0*e);
  return normalize(vec3(-hx,-hy,1.0));
}
vec2 sheetUV(vec3 p, float t, out float edge){
  float x=p.x, y=p.y;
  float dx=x-sheetXMin(y);
  edge=dx;
  float flow=(0.020+0.011*uCollapse)*t;
  float acc=exp(-max(dx,0.0)*0.30);
  flow += 0.070*acc*smoothstep(3.0,11.5,t);
  // 1.22 atlas zoom: ~78 rows across the page, close to the reference's manuscript density
  vec2 base=vec2((x+2.6)/22.0, (y+10.5)/22.0);
  base=(base-0.5)*1.22+0.5;
  base.x-=flow;
  float u=base.x;
  float v=base.y;
  u += 0.0035*sin(y*1.3+t*0.7) + 0.0018*sin(x*2.1-t*0.4);
  v += 0.0035*sin(x*0.9+0.3*t);
  return vec2(u,v);
}
float sheetMask(vec3 p, float t, out float edge){
  float x=p.x, y=p.y;
  float xmin=sheetXMin(y);
  edge=x-xmin;
  if(edge<0.0 || y>11.4 || y<-10.5 || x>18.7) return 0.0;
  float e1=smoothstep(0.0,0.55,edge);
  float e2=smoothstep(0.0,0.8,11.4-y);
  float e3=smoothstep(0.0,0.8,y+10.5);
  float er=1.0-smoothstep(17.9,18.7,x);
  float r=length(p);
  float rm=smoothstep(1.85,3.35,r);
  float tearN=fbm2(vec2(x*0.78+5.0, y*0.54-t*0.24));
  float tearN2=fbm2(vec2(x*2.15-t*0.55, y*1.65+2.0));
  float prox=exp(-max(edge,0.0)*0.26);
  // ragged, ink-like fingers eating in from the left boundary
  float rag=fbm2(vec2(y*2.3+t*0.12, 7.3+0.4*t));
  float edgeCut=0.55*rag-0.12 + 0.35*prox*tearN;
  e1=smoothstep(0.0,0.55,edge+edgeCut*0.62);
  float tg=mix(0.26,0.62,uCollapse)*(0.32+0.68*prox);
  float hole=smoothstep(tg,tg+0.17,tearN*0.68+tearN2*0.32);
  float tearAmt=mix(0.10,0.93,uCollapse)+0.30*prox;
  float mask=e1*e2*e3*er*rm*mix(1.0,hole,clamp(tearAmt,0.0,1.0));
  return mask;
}
vec4 sheetShade(vec3 p, vec3 ray, float t, float mask, float edge){
  vec2 uv=sheetUV(p,t,edge);
  vec2 at=texture(uAtlas,uv).rg;
  vec2 soft=textureLod(uAtlas,uv,3.2).rg;
  float fine=at.r, hero=at.g;
  if(uAtlasMode==0){ fine=at.r; hero=at.r*0.25; }
  vec3 N=sheetNormal(p.xy,t);
  vec3 V=normalize(uCamPos-p);
  float side=dot(N,V);
  if(side<0.0){ N=-N; side=-side; }
  float ndv=clamp(side,0.0,1.0);
  vec3 Lw=normalize(vec3(0.6,0.25,0.0)-p);
  float rw=length(vec3(0.6,0.25,0.0)-p);
  float aw=26.0/(4.0+rw*rw);
  vec3 Lc=normalize(vec3(-4.0,9.0,9.0)-p);
  float dw=clamp(dot(N,Lw)*0.78+0.22,0.0,1.0)*aw;
  float dc=clamp(dot(N,Lc),0.0,1.0);
  vec3 warm=vec3(1.0,0.46,0.15);
  vec3 cool=vec3(0.28,0.56,1.0);
  vec3 Hw=normalize(Lw+V);
  float spec=pow(clamp(dot(N,Hw),0.0,1.0), 38.0);
  float sheen=pow(clamp(dot(N,Hw),0.0,1.0), 7.0);
  float fres=pow(1.0-ndv,3.5);
  float boundary=exp(-max(edge,0.0)*1.7);
  // moving cold key-light sweep across the page during reveal/descent
  float sweepPos=mix(17.0, 2.0, smoothstep(2.1, 7.4, t));
  float sweep=exp(-pow((p.x - sweepPos + 0.35*p.y)/2.4, 2.0));
  float lit=0.22+1.0*dw+0.22*dc+0.28*sweep;
  // Spectacle Edition: the codex is alive — energy pulses run down the rows, gold veins
  // breathe with a wave radiating from the hole, and fissures glow during collapse.
  float alive=smoothstep(4.8,8.4,t);
  float pulsePhase=p.y*1.25 + p.x*0.55 - t*2.6 + 1.7*sin(p.x*0.35+p.y*0.45+0.4*t);
  float pulse=0.5+0.5*sin(pulsePhase);
  float pulseHot=pow(pulse,8.0);
  float ripple=pow(0.5+0.5*sin(length(p.xy)*1.35 - t*3.4),16.0);
  float veinN=fbm2(vec2(p.x*1.05+2.3, p.y*1.05-t*0.16));
  float vein=pow(max(0.0,1.0-abs(2.0*veinN-1.0)),9.0);
  float crackN=fbm2(vec2(p.x*0.82-t*0.20, p.y*1.15+5.0));
  float crack=pow(max(0.0,1.0-abs(2.0*crackN-1.0)),14.0);
  vec3 emit=vec3(0.0);
  vec3 inkFine=fine*vec3(1.0,0.54,0.16)*(0.30+2.3*dw+spec*3.0)*1.55
             + fine*vec3(1.0,0.80,0.44)*spec*1.6
             + fine*cool*sweep*0.48;
  vec3 inkHero=hero*vec3(1.0,0.80,0.50)*(0.65+2.3*dw+spec*4.0)*2.8
             + hero*cool*sweep*0.7;
  float veinAmt=smoothstep(7.4,9.6,t)*(0.32+0.80*uCollapse);
  emit += inkFine*(1.0+(0.36*pulseHot+0.24*ripple)*alive+0.42*uCollapse);
  emit += inkHero*(1.0+(0.22*pulseHot+0.18*ripple)*alive+0.25*uCollapse);
  emit += vec3(1.0,0.68,0.32)*vein*veinAmt*(0.52+0.48*pulse)*0.72;
  emit += mix(vec3(1.0,0.58,0.24),vec3(0.58,0.80,1.0),smoothstep(0.32,0.78,crack)*0.65)*crack*(0.08*alive+0.80*uCollapse)*0.85;
  emit += soft.r*vec3(1.0,0.40,0.11)*0.28 + soft.g*vec3(1.0,0.62,0.26)*0.42;
  vec3 base=vec3(0.010,0.007,0.006);
  emit += base*lit*(0.7+0.9*sheen);
  vec3 rimCol=mix(vec3(1.0,0.42,0.13), vec3(0.30,0.62,1.0), clamp(0.32+0.68*N.y,0.0,1.0));
  emit += rimCol*(fres*0.52+boundary*(0.40+0.65*fres)*0.72)*(0.55+0.45*smoothstep(-0.2,0.8,N.y));
  vec3 edgeCol=mix(vec3(1.0,0.40,0.10), vec3(0.36,0.68,1.0), smoothstep(1.0,7.0,p.y+0.35*p.x));
  emit += edgeCol*boundary*exp(-max(edge,0.0)*0.26)*(0.62+0.25*alive+0.9*uCollapse)*(0.85+0.20*sin(t*8.0+p.y*2.4));
  // fine golden sparks on high-curvature ridges
  emit += vec3(1.0,0.66,0.28)*pow(spec,2.0)*smoothstep(0.25,0.9,sin(p.x*4.7+p.y*2.3+t*0.9)*0.5+0.5)*0.9;
  float alpha=clamp(0.972+0.028*max(fine,hero)+0.01*fres,0.0,1.0);
  return vec4(emit,alpha);
}

// =============================================================================
// Equatorial law vortex — spiral arms of gilded equations orbiting the black sun.
// =============================================================================
vec4 lawVortex(vec3 p, float t){
  float r=length(p.xz);
  float vOuter=uDiskOuter+1.8;
  if(r<6.0 || r>vOuter) return vec4(0.0);
  float phi=atan(p.z,p.x);
  float s=phi + 2.20*log(r/6.5) + 0.085*t;
  float armW=TAU/3.0;
  float k=floor(s/armW);
  float a=s-k*armW-armW*0.5;
  float wAng=2.70/r + 0.060;
  float an=a/wAng;
  if(abs(an)>1.16) return vec4(0.0);
  float rf=smoothstep(6.2,7.8,r)*(1.0-smoothstep(vOuter-2.8,vOuter,r));
  float band=smoothstep(1.16,0.72,abs(an));
  float tear=fbm2(vec2(s*2.2-0.55*t, r*0.78+2.0));
  band*=smoothstep(0.22,0.46, tear*0.50+(1.0-abs(an))*0.64+0.10);
  float u=0.115*t + 0.42*k + 0.52*phi/TAU*3.0 + 2.05*log(r/6.5) + 0.22*an;
  float v=0.012 + 0.345*(0.5+0.5*an) + 0.315*mod(k,3.0);
  vec2 at=texture(uAtlas,vec2(u,v)).rg;
  vec2 soft=textureLod(uAtlas,vec2(u,v),3.4).rg;
  vec3 c=at.r*vec3(1.0,0.62,0.24)*3.2 + at.g*vec3(1.0,0.85,0.60)*4.2 + soft.r*vec3(1.0,0.42,0.13)*0.45 + soft.g*vec3(1.0,0.62,0.27)*0.50;
  c += vec3(1.0,0.55,0.20)*pow(max(1.0-abs(an),0.0),10.0)*0.12;
  c += vec3(0.42,0.72,1.0)*pow(max(1.0-abs(an),0.0),22.0)*0.40;
  float a2=clamp(band*rf*0.96,0.0,0.96);
  return vec4(c,a2);
}

// =============================================================================
// SPECTACLE EDITION — volumetric bipolar relativistic jets
// axis = ±Y; helical steel-blue sheath, thin white-hot spine, shock knots, white-hot launch.
// Relativistic beaming along the beam axis makes the +Y beam blaze at the god's-eye camera.
// Accumulated into volAccum so captured rays / the codex never get a washed-out shadow.
// =============================================================================
vec3 jetAt(vec3 m, vec3 vm, float rCam){
  float ay=abs(m.y);
  if(ay<1.30 || ay>30.0) return vec3(0.0);
  float rho=length(m.xz);
  float Rj=0.30+0.050*ay+0.62*smoothstep(5.0,16.0,ay);
  if(rho>Rj*2.8+1.4) return vec3(0.0);
  float sgn=m.y>=0.0?1.0:-1.0;
  float phi=atan(m.z,m.x);
  float turn=phi/TAU;
  float lenMask=(sgn>0.0)
    ?(1.0-smoothstep(uJetUpperLen-2.0,uJetUpperLen,ay))
    :(1.0-smoothstep(uJetLowerLen-2.0,uJetLowerLen,ay));

  float wS=0.15+0.032*ay;
  float tw=1.05*ay-0.80*uTime;
  float spin=0.5+0.5*cos(2.0*(phi-tw)+0.7);
  float strand=pow(spin,2.2);
  float strand2=pow(0.5+0.5*cos(3.0*(phi+0.55*ay)+1.15*uTime+2.1),3.0);
  Rj*=1.0+0.16*cos(2.0*(phi-tw)+0.7);

  float ayT=ay*0.86-uTime*1.9;
  float n1=fbmC(vec2(ayT,turn*6.0+ay*0.14),6.0,3);
  float n2=fbmC(vec2(ayT*2.15+3.0,turn*12.0-ay*0.32+1.0),12.0,2);
  float ns=stretch(n1*0.68+n2*0.32,2.0);
  float knots=pow(0.5+0.5*cos(ay*0.82-uTime*2.7+1.3*n1),7.0);
  float knots2=pow(0.5+0.5*cos(ay*1.75-uTime*4.4+0.5),12.0);
  float spine=exp(-pow(rho/(0.12+0.022*ay),2.0));
  float sheath=exp(-pow((rho-Rj)/wS,2.0));
  float halo=exp(-pow(rho/(Rj*1.9+0.4),2.0));
  float launch=exp(-max(ay-1.55,0.0)*0.80);
  float pillar=0.20+0.80*exp(-ay*0.115);
  float env=smoothstep(1.30,2.05,ay)*lenMask*(0.52+0.88*launch)*pillar;

  float cosT=dot(vec3(0.0,sgn,0.0),-normalize(vm));
  float delta=1.0/(1.197*(1.0-0.58*cosT));
  float beam=pow(max(delta,0.05),1.9);

  float dens=spine*(1.15+0.85*knots+0.45*knots2)
           +sheath*(0.10+0.92*strand)*(0.42+0.60*ns+0.75*knots)
           +halo*(0.035+0.05*ns)*(0.5+0.5*strand2);
  float heat=clamp(0.06+0.62*spine+0.62*launch+0.30*(delta-1.0)+0.22*knots*sheath+0.30*uJetHeat,0.0,1.35);
  vec3 c=mix(vec3(0.26,0.42,0.74),vec3(0.58,0.74,0.96),smoothstep(0.10,0.46,heat));
  c=mix(c,vec3(0.86,0.93,1.0),smoothstep(0.46,0.86,heat));
  c=mix(c,vec3(1.0,0.92,0.80),smoothstep(0.92,1.30,heat)*0.50);
  return c*dens*env*beam*uJetGain*2.9;
}

// =============================================================================
// SPECTACLE — magnetic prominence loops anchored on the inner disk.
// =============================================================================
vec3 prominenceAt(vec3 m, vec3 vm, float rCam){
  float rr=length(m.xz);
  if(m.y<0.08 || m.y>5.2 || rr<2.0 || rr>9.5) return vec3(0.0);
  float phi=atan(m.z,m.x);
  vec3 acc=vec3(0.0);
  for(int k=0;k<3;k++){
    float fk=float(k);
    float phiK=2.05+0.11*uTime+fk*2.10;
    float Rarc=3.9+0.80*fk;
    float A=1.05+0.22*fk;
    float Hh=2.0+0.55*fk;
    float dphi=atan(sin(phi-phiK),cos(phi-phiK));
    float ex=(rr-Rarc)/A;
    float ey=m.y/Hh;
    float d=(sqrt(ex*ex+ey*ey)-1.0)*A;
    if(abs(d)>1.4) continue;
    float tube=exp(-pow(d/(0.36+0.10*fk),2.0));
    float aw=exp(-pow(dphi*Rarc/(0.78+0.20*fk),2.0));
    float theta=atan(ey,ex);
    float n=fbmC(vec2(theta*2.1+fk*4.0+uTime*0.5,dphi*5.0-uTime*0.8+1.0),5.0,2);
    float tt=0.40+1.0*smoothstep(0.30,0.80,stretch(n,2.0));
    float hgt=clamp(m.y/Hh,0.0,1.0);
    vec3 c=mix(vec3(1.0,0.40,0.11),vec3(0.62,0.80,1.0),smoothstep(0.10,0.85,hgt));
    c=mix(c,vec3(1.0,0.92,0.80),smoothstep(0.70,1.0,hgt)*0.5);
    acc+=c*tube*aw*tt*(0.35+0.90*hgt);
  }
  return acc*uFlareGain*1.9;
}

// =============================================================================
// SPECTACLE — expanding lensed shock shell around the event.
// =============================================================================
vec3 shockAt(vec3 m, vec3 vm, float rCam){
  float rc=length(m);
  if(rc>16.0) return vec3(0.0);
  float d=(rc-uShockR)/0.40;
  float shell=exp(-d*d);
  if(shell<0.004) return vec3(0.0);
  float phi=atan(m.z,m.x);
  float n=0.55+0.75*fbmC(vec2(m.y*1.9+uShockR*1.7,(phi/TAU)*6.0+2.0),6.0,2);
  vec3 c=mix(vec3(0.32,0.62,1.0),vec3(1.0,0.93,0.82),0.40+0.35*sin(phi*2.0+m.y*1.2+1.0));
  return c*shell*n*uShockGain*0.85;
}

// =============================================================================
// Geodesic integration
// =============================================================================
vec3 accel(vec3 p, float h2){ float r2=dot(p,p); float r=sqrt(r2); return -1.5*h2*p/(r2*r2*r); }

void main(){
  vec2 frag=gl_FragCoord.xy + uJitter;
  vec2 p2=(frag*2.0-uRes)/uRes.y;
  vec3 dir=normalize(uCamFwd+p2.x*uTanHalf*uCamRight+p2.y*uTanHalf*uCamUp);
  vec3 pos=uCamPos, vel=dir;
  float rCam=length(pos);
  float h2=dot(cross(pos,vel),cross(pos,vel));
  vec3 col=vec3(0.0), volAccum=vec3(0.0), diskAccum=vec3(0.0);
  float trans=1.0;
  bool captured=false, escaped=false;
  float sheetHit=0.0;
  float prevF=1e9; bool prevFok=false;
  vec3 prevPos=pos;

  for(int i=0;i<MAX_STEPS;i++){
    float r=length(pos);
    if(r<1.005){ captured=true; break; }
    if(r>R_ESC && dot(pos,vel)>0.0){ escaped=true; break; }
    float dt=clamp(0.055*(r-0.52), 0.022, 0.47);
    if(r<3.5) dt*=0.86;
    if(abs(pos.y)<0.6 && r<20.0) dt=min(dt,0.22);

    // RK4 for the null geodesic
    vec3 k1x=vel, k1v=accel(pos,h2);
    vec3 k2x=vel+0.5*dt*k1v, k2v=accel(pos+0.5*dt*k1x,h2);
    vec3 k3x=vel+0.5*dt*k2v, k3v=accel(pos+0.5*dt*k2x,h2);
    vec3 k4x=vel+dt*k3v, k4v=accel(pos+dt*k3x,h2);
    vec3 npos=pos+dt*(k1x+2.0*k2x+2.0*k3x+k4x)/6.0;
    vec3 nvel=vel+dt*(k1v+2.0*k2v+2.0*k3v+k4v)/6.0;

    // volumetric corona (kept separate so it can be removed for captured rays / over the codex)
    vec3 mp=0.5*(pos+npos);
    if(length(mp.xz) < uDiskOuter + 2.0 && abs(mp.y) < 2.4){
      vec3 em=coronaAt(mp, 0.5*(vel+nvel), rCam);
      float dts=dt*uCoronaGain;
      col += trans*em*dts;
      volAccum += trans*em*dts;
    }

    // ---- SPECTACLE EDITION: volumetric bipolar jets + prominence loops + event shock shell ----
    if(uJetGain>0.0005 || uFlareGain>0.0005 || uShockGain>0.0005){
      vec3 vmS=0.5*(vel+nvel);
      vec3 emS=jetAt(mp,vmS,rCam);
      if(uFlareGain>0.0005) emS+=prominenceAt(mp,vmS,rCam);
      if(uShockGain>0.0005) emS+=shockAt(mp,vmS,rCam);
      col += trans*emS*dt;
      volAccum += trans*emS*dt;
    }

    // disk plane crossing
    if(pos.y*npos.y<0.0){
      float f=pos.y/(pos.y-npos.y);
      vec3 ip=mix(pos,npos,f);
      vec3 iv=normalize(mix(vel,nvel,f));
      vec3 colBeforeDisk=col;
      addDisk(ip, iv, rCam, col, trans);
      diskAccum += col-colBeforeDisk;
      if(trans>0.01 && uVortex>0.0){
        vec4 vc=lawVortex(ip,uTime);
        col += trans*vc.rgb*vc.a*uVortex*uVortexGain;
        trans *= 1.0-vc.a*uVortex*0.62;
      }
    }

    // codex membrane crossing (heightfield sign test along the bent photon path)
    if(trans>0.008 && npos.z<12.5 && npos.z>-10.0 && npos.y<13.0 && npos.y>-11.5 && npos.x>-4.5 && npos.x<19.5){
      float f1=npos.z-sheetH(npos.xy,uTime);
      if(prevFok && prevF*f1<0.0){
        float lo=0.0, hi=1.0;
        float flo=prevF;
        for(int k=0;k<6;k++){
          float mid=0.5*(lo+hi);
          vec3 pp=mix(prevPos,npos,mid);
          float fm=pp.z-sheetH(pp.xy,uTime);
          if(flo*fm<=0.0) hi=mid; else { lo=mid; flo=fm; }
        }
        vec3 ip=mix(prevPos,npos,0.5*(lo+hi));
        float ed; float sm=sheetMask(ip,uTime,ed);
        if(sm>0.002){
          vec4 sc=sheetShade(ip,vel,uTime,sm,ed);
          float amt=sm*uSheetAmount;
          col += trans*sc.rgb*amt*uSheetGain;
          trans *= 1.0-clamp(sc.a*amt,0.0,0.985);
          sheetHit=max(sheetHit,amt);
        }
      }
      prevF=f1; prevFok=true;
    } else { prevFok=false; }

    prevPos=npos; pos=npos; vel=nvel;
    if(sheetHit > 0.35 && trans < 0.07) break;
    if(trans<0.006){ break; }
  }

  if(!captured){
    vec3 d=normalize(vel);
    if(escaped || length(pos)>8.0) col += trans*skyColor(d);
  }
  // Keep the shadow black: corona and faint atmosphere are only integrated for escaping photons.
  // The codex is treated as the nearest 'solid' object alongside the fire: anything that lay in
  // front of a fully covered page pixel (foreground disk smoke, corona) is removed again, so the
  // vellum reads as crisp gold-on-black rather than an overlay on a glowing fog.
  float cover=smoothstep(0.02,0.50,sheetHit);
  if(captured) col-=volAccum;
  if(cover>0.0){ col-=volAccum*cover*(captured?0.0:1.0) + diskAccum*cover; }
  col=max(col,0.0);

  // Crisp photon ring around the critical impact parameter (with a warm halo).
  float bimp=sqrt(h2);
  float ring=exp(-pow((bimp-BC)/0.023,2.0));
  float ring2=exp(-pow((bimp-BC-0.024)/0.016,2.0));
  float halo=exp(-pow((bimp-BC)/0.090,2.0));
  float ringAsym=0.72+0.28*cos(atan(vel.z,vel.x)-0.8);
  col += trans*uRingGain*(ring*vec3(1.0,0.80,0.54)*4.6*ringAsym + ring2*vec3(1.0,0.48,0.20)*0.9 + halo*vec3(1.0,0.40,0.14)*0.22);

  outColor=vec4(max(col,0.0)*uWeight, uWeight);
}
