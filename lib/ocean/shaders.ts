import { FLEET, MIRRORED } from "./float";
import { HORIZON } from "./scene";

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
`;

export const QUAD_VERT = `${HEAD}
in vec2 a; out vec2 uv;
void main(){ uv = a*.5+.5; gl_Position = vec4(a,0.,1.); }`;

export const WAVES = 40;

/**
 * One tile of open sea: a sum of waves with whole-number frequencies, so it repeats without a seam.
 * Writes the surface offset, and its slope together with the squared slope. Mipmaps of the latter tell
 * the lighting how rough the water is below the size of a pixel.
 */
export const WAVES_FRAG = `${HEAD}
in vec2 uv;
uniform vec4 uWaves[${WAVES}]; // direction (whole numbers), amplitude, phase
uniform float uSize, uT, uPower;
layout(location=0) out vec4 offset;
layout(location=1) out vec4 slope;
void main(){
  vec3 o = vec3(0.); vec2 s = vec2(0.);
  for(int i=0;i<${WAVES};i++){
    vec4 w = uWaves[i];
    float n = length(w.xy), k = 6.2831853*n/uSize;
    float a = 6.2831853*dot(w.xy,uv) - sqrt(9.81*k)*uT + w.w;
    float c = cos(a)*w.z, si = sin(a)*w.z;
    vec2 d = w.xy/n;
    o += vec3(-d.x*si, c, -d.y*si);
    s -= d*k*si;
  }
  o *= uPower; s *= uPower;
  offset = vec4(o,1.);
  slope = vec4(s, dot(s,s), 1.);
}`;

/** Water pushed around by the cursor: a height field that obeys the wave equation. */
export const WAKE_FRAG = `${HEAD}
in vec2 uv; out vec4 o;
uniform sampler2D uWake;
uniform vec4 uStroke; // from, to (in patch coordinates)
uniform vec2 uPush;   // radius, strength
void main(){
  vec2 e = 1./vec2(textureSize(uWake,0));
  vec2 c = texture(uWake,uv).xy;
  float near = texture(uWake,uv+vec2(e.x,0.)).x + texture(uWake,uv-vec2(e.x,0.)).x + texture(uWake,uv+vec2(0.,e.y)).x + texture(uWake,uv-vec2(0.,e.y)).x;
  float diag = texture(uWake,uv+e).x + texture(uWake,uv-e).x + texture(uWake,uv+vec2(e.x,-e.y)).x + texture(uWake,uv+vec2(-e.x,e.y)).x;
  float v = (c.y + (near*.2 + diag*.05 - c.x)*.42)*.988;
  // The hull presses water down and out to its sides, so no volume is added.
  vec2 ab = uStroke.zw-uStroke.xy, ap = uv-uStroke.xy;
  float t = clamp(dot(ap,ab)/max(dot(ab,ab),1e-9),0.,1.);
  float q = dot(ap-ab*t,ap-ab*t)/(uPush.x*uPush.x);
  v -= uPush.y*(1.-q)*exp(-q);
  float h = (c.x+v)*.9985;
  vec2 b = smoothstep(vec2(0.),vec2(.06),uv)*smoothstep(vec2(0.),vec2(.06),1.-uv);
  o = vec4(vec2(h,v)*mix(.9,1.,b.x*b.y),texture(uWake,uv).z*.994,1.); // z: foam, which dissolves
}`;

/** Something moving in the water: presses it down and out, or pulls it up, and whips up foam. Added to the wake. */
export const STIR_VERT = `${HEAD}
in vec2 a; out vec2 q; uniform vec3 uSpot; // centre and radius, in patch coordinates
void main(){ q = a*3.; gl_Position = vec4((uSpot.xy+a*uSpot.z*3.)*2.-1.,0.,1.); }`;
export const STIR_FRAG = `${HEAD}
in vec2 q; out vec4 o; uniform vec2 uStir; // push, foam
void main(){ float r = dot(q,q); o = vec4(0.,-uStir.x*(1.-r)*exp(-r),uStir.y*exp(-r*.8),0.); }`;
/** Reads the ripples back, one pixel for each spot: height and slope over the width of a duck. */
export const PROBE_FRAG = `${HEAD}
uniform sampler2D uWake; uniform vec2 uSpots[${FLEET}]; uniform float uReach, uSize; out vec4 o;
void main(){
  vec2 p = uSpots[int(gl_FragCoord.x)], e = vec2(uReach,0.);
  float l = texture(uWake,p-e.xy).x, r = texture(uWake,p+e.xy).x, b = texture(uWake,p-e.yx).x, f = texture(uWake,p+e.yx).x;
  o = vec4((l+r+b+f+texture(uWake,p).x)/5.,(r-l)/(2.*uReach*uSize),(f-b)/(2.*uReach*uSize),1.);
}`;

/**
 * Sunlight scattered by a clear atmosphere, for every direction of view at once: around from the light
 * and up from the horizon. Left half for the sun, right half for the moon. Air and haze are kept apart
 * because they scatter with a different pattern, which is applied when the sky is drawn.
 */
export const ATMOSPHERE_FRAG = `${HEAD}
in vec2 uv; uniform vec2 uAltitude;
layout(location=0) out vec4 air; layout(location=1) out vec4 haze;
const float G = 6360., T = 6420.;
const vec3 AIR = vec3(.0058,.0135,.0331), OZONE = vec3(.00065,.00188,.000085);
const float HAZE = .0040;
vec3 thickness(float h){ h = max(h,0.); return vec3(exp(-h/8.),exp(-h/1.2),max(0.,1.-abs(h-25.)/15.)); }
float leave(vec3 p, vec3 d){ float h = length(p)-G, b = dot(p,d); return -b+sqrt(max(b*b+(T-G-h)*(T+G+h),0.)); }
vec3 fade(vec3 depth){ return exp(-(AIR*depth.x+HAZE*1.1*depth.y+OZONE*depth.z)); }
void main(){
  float side = step(.5,uv.x), around = fract(uv.x*2.)*3.14159265, up = uv.y*uv.y*1.5707963;
  float a = side<.5 ? uAltitude.x : uAltitude.y;
  vec3 L = vec3(cos(a),sin(a),0.), d = vec3(cos(up)*cos(around),sin(up),cos(up)*sin(around));
  vec3 p0 = vec3(0.,G+.01,0.), depth = vec3(0.), sumA = vec3(0.), sumH = vec3(0.);
  float len = leave(p0,d);
  for(int i=0;i<24;i++){
    float t = (float(i)+.5)/24., dt = len*(2.*float(i)+1.)/576.;
    vec3 p = p0+d*len*t*t; float r = length(p);
    vec3 rho = thickness(r-G)*dt;
    depth += rho*.5;
    float c = dot(p,L)/r, low = c<0. ? r*sqrt(1.-c*c) : r;
    float open = smoothstep(G-4.,G+2.,low); // Shadow of the Earth
    if(open>0.){
      vec3 toSun = vec3(0.); float reach = leave(p,L);
      for(int j=0;j<8;j++){ float q = (float(j)+.5)/8.; toSun += thickness(length(p+L*reach*q*q)-G)*reach*(2.*float(j)+1.)/64.; }
      vec3 light = fade(depth+toSun)*open;
      sumA += light*rho.x; sumH += light*rho.y;
    }
    depth += rho*.5;
  }
  air = vec4(sumA*AIR,1.); haze = vec4(sumH*HAZE,1.);
}`;

/* Everything both the sky and the water need: the same sky is seen directly and in reflections. */
const SCENE = `
uniform vec2 uRes; uniform float uT;
uniform vec3 uSun, uMoon;          // Place in the picture, and radius
uniform vec3 uSunDir, uMoonDir;
uniform vec3 uSky;                 // Strength of sunlight, moonlight and the glow of the night sky
uniform vec3 uSunLow, uSunHigh, uMoonLow, uSunDisc, uMoonDisc;
uniform vec4 uCloud;               // Low cloud, high cloud, rain, snow
uniform float uFog, uNight, uVisible; // Fog, night, visibility in km
uniform vec2 uGlint;
uniform vec2 uDrift, uFlash;       // Lightning: strength, position
uniform sampler2D uAir, uHaze;
const float H = ${HORIZON.toFixed(3)};
const float K = .92; // Lens: screen height per unit of distance
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p,int n){ float a=.5,v=0.; for(int i=0;i<n;i++){ v+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.1; a*=.5; } return v; }
float aspect(){ return uRes.x/uRes.y; }

vec3 scatter(vec3 d, vec3 L, float side, float strength){
  float around = acos(clamp(dot(normalize(d.xz+1e-5),normalize(L.xz+1e-5)),-1.,1.))/3.14159265;
  vec2 q = vec2(clamp(around,.006,.994)*.5+side*.5, sqrt(asin(clamp(d.y,0.,1.))/1.5707963));
  float mu = dot(d,L), g = .70;
  return strength*(texture(uAir,q).rgb*(.0597*(1.+mu*mu)+.014)+texture(uHaze,q).rgb*(.0796*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)+.01));
}
/* Light arriving from the whole sky */
vec3 ambient(){
  return (scatter(vec3(.0,.77,.64),uSunDir,0.,uSky.x)+scatter(vec3(.0,.77,.64),uMoonDir,1.,uSky.y))*1.5+uSky.z*vec3(.62,.80,1.1)*(1.+2.*uCloud.x);
}

vec3 clean(vec3 d){
  vec3 c = scatter(d,uSunDir,0.,uSky.x)+scatter(d,uMoonDir,1.,uSky.y)+uSky.z*vec3(.62,.80,1.1)*(1.+1.6*exp(-max(d.y,0.)*7.));
  // Light bounces many times on its long way along the horizon, which bleaches it by day.
  float pale = exp(-max(d.y,0.)*7.)*smoothstep(.12,.05,uSun.z)*(1.-uNight)*.85;
  return mix(c,dot(c,vec3(.3,.5,.2))*vec3(.90,.99,1.12),pale);
}
/* The colour everything far away dissolves into: the sky right above the horizon, without any single cloud. */
vec3 remote(vec3 d){
  vec3 c = clean(normalize(vec3(d.x,.012*length(d.xz),d.z)));
  float lid = smoothstep(.25,.95,uCloud.x);
  vec3 grey = ambient()+uSunHigh*.028+uMoonLow*.03; grey = dot(grey,vec3(.3,.5,.2))*vec3(.95,1.,1.06)*(1.-.35*max(uCloud.z,uCloud.w*.35));
  c = mix(c,grey,max(lid*.92,uFog));
  return c*(1.+.4*uFog*pow(max(dot(normalize(d),uSunDir),0.),16.));
}
/* The sky in direction d. clear is what remains visible of anything behind the clouds. blur softens it, as rough water does. */
vec3 heavens(vec3 d, int detail, float blur, out float clear){
  float up = max(d.y,0.);
  vec3 amb = ambient();
  vec3 c = clean(d), far = remote(d);
  float ms = max(dot(d,uSunDir),0.), mm = max(dot(d,uMoonDir),0.);
  float edgeS = pow(ms,24.), edgeM = pow(mm,40.);
  clear = 1.;
  // Clouds lie on shells around the Earth, so they crowd together and fade towards the horizon.
  vec2 ahead = normalize(d.xz+1e-5);
  float slant = up*6360.;
  float near = sqrt(slant*slant+2.*6360.*1.7)-slant, high = sqrt(slant*slant+2.*6360.*8.)-slant; // Kilometres to each layer
  float reach = clamp(uVisible*1.5,1.,48.);
  vec2 q = ahead*high/11.;

  // High, thin ice cloud, drawn out by the wind
  if(uCloud.y>.02){
    float g = fbm(vec2(q.x*.42+q.y*.25,q.y*1.35-q.x*.2)*1.1+uDrift*.35+fbm(q*.5,2)*.7,detail);
    float k = smoothstep(.74-.46*uCloud.y-blur*.5,1.02-.32*uCloud.y+blur*.5,g)*.62*smoothstep(.0,.10,up+.02);
    k = mix(k,.35*uCloud.y,smoothstep(40.,160.,high));
    c = mix(c, mix(far,amb*.75+uSunHigh*(.050+.12*edgeS)+uMoonLow*(.05+.25*edgeM),exp(-high/130.)), k); clear *= 1.-k*.75;
  }
  // Low cloud: broken heaps up to a closed deck
  if(uCloud.x>.02){
    float cov = uCloud.x;
    vec2 w = ahead*near/3.6+uDrift; w += .55*vec2(fbm(w*.8+5.,2),fbm(w*.8+11.,2));
    // The threshold follows the spread of the noise, so the share of covered sky is the reported one.
    float c0 = clamp(cov,.02,.998), wide = mix(.13,.24,cov)+blur;
    float f = fbm(w,detail+1), t = .47-.078*log(c0/(1.-c0))-wide*.5;
    float k = max(smoothstep(t,t+wide,f),smoothstep(.86,.95,cov));
    k = mix(k,cov,smoothstep(18.,75.,near*(1.+blur*3.))); f = mix(f,.47,smoothstep(14.,60.,near)); // Too far to tell one from the next
    float shade = exp(-4.5*max(fbm(w+normalize(uSunDir.xz+1e-5)*.22,detail-1)-t,0.));
    float grey = smoothstep(.35,.95,cov);
    vec3 sun = uSunHigh*mix(.030+.085*shade,.030+.05*(f-.4),grey)+uSunHigh*edgeS*(1.-k)*.35*(1.-grey);
    vec3 moon = uMoonLow*(.03+.10*shade+.7*edgeM*(1.-k));
    vec3 body = amb*(1.05-.45*k*f)+sun+moon;
    body = mix(body,vec3(dot(body,vec3(.3,.5,.2)))*vec3(.95,1.,1.06),grey*.8);
    body += uSky.z*vec3(.5,.6,.75)*1.6;
    body *= mix(1., .92+1.3*(f-.47), grey)*(1.-.40*max(uCloud.z,uCloud.w*.35));
    body += uFlash.x*vec3(.62,.70,1.)*k*exp(-abs(d.x/max(-d.z,.2)/K-uFlash.y)*3.)*(.4+f);
    body = mix(far,body,exp(-near/reach)); // Air in between
    c = mix(c,body,k); clear *= (1.-k*.99)*(1.-.97*grey);
  }
  if(uFog>.01){
    float k = uFog*exp(-up*mix(5.,.5,uFog));
    vec3 bank = far;
    c = mix(c,bank,k); clear *= pow(1.-k,3.);
  }
  return c;
}`;

export const SKY_FRAG = `${HEAD}
in vec2 uv; out vec4 o;
${SCENE}
uniform sampler2D uFace; uniform vec3 uFaceLight; uniform float uLean;
void main(){
  vec2 p = vec2((uv.x-.5)*aspect(), uv.y-H);
  float clear; vec3 c = heavens(normalize(vec3(p*K,-1.)),5,0.,clear);
  float sink = smoothstep(.001,.035,p.y); // Discs dissolve into the haze on the horizon

  // Stars, each with its own size and rhythm
  float inMoon = smoothstep(1.02,.98,length(p-uMoon.xy)/uMoon.z);
  vec2 g = gl_FragCoord.xy/uRes.y*170., id = floor(g);
  float pick = hash(id);
  vec2 at = vec2(hash(id+3.1),hash(id+8.7))*.7+.15;
  float star = step(.955,pick)*smoothstep(.13*fract(pick*91.)+.05,0.,length(fract(g)-at));
  c += (1.-inMoon)*star*smoothstep(.45,1.,uNight)*smoothstep(.03,.3,p.y)*(.10+.9*pow(fract(pick*517.),3.))*(.8+.2*sin(uT*(1.+2.*fract(pick*37.))+pick*90.))*clear*clear;

  // Moon: NASA's map and relief, lit from where the sun really is
  vec2 q = (p-uMoon.xy)/uMoon.z; float r = length(q), px = 1.2/uRes.y/uMoon.z;
  if(r<1.+px){
    float co = cos(uLean), si = sin(uLean);
    mat2 turn = mat2(co,si,-si,co);
    vec2 m = clamp(turn*q,-1.,1.)*.499+.5;
    vec2 bump = (vec2(texture(uFace,vec2(m.x,(m.y+1.)/3.)).r,texture(uFace,vec2(m.x,m.y/3.)).r)-.5)*1.25;
    float dust = texture(uFace,vec2(m.x,(m.y+2.)/3.)).r;
    vec3 n = normalize(vec3(q,sqrt(max(1.-r*r,0.)))+vec3(bump*turn,0.));
    float in0 = max(dot(n,uFaceLight),0.)*clamp(dot(vec3(q,sqrt(max(1.-r*r,0.))),uFaceLight)*12.+.5,0.,1.);
    // Dust scatters light straight back, so the rim barely darkens. The dark side is as bright as the sky in front of it.
    c += smoothstep(1.+px,1.-px,r)*sink*clear*uMoonDisc*pow(dust,1.35)*2.*in0/(in0+max(n.z,.06));
  }

  // Sun
  q = (p-uSun.xy)/uSun.z; px = 1.2/uRes.y/uSun.z;
  float low = exp(-max(p.y,0.)*22.);
  q.y *= 1.+.05*low;                                       // Thick air flattens it
  q.x += (noise(vec2(p.y*150.,uT*1.3))-.5)*.022*low;       // and makes its edge shimmer
  r = length(q);
  float small = smoothstep(.12,.05,uSun.z);
  if(r<1.+px){
    float side = smoothstep(-1.25,.85,dot(q,vec2(.90,.42)));
    float disc = (.5+.5*pow(sqrt(max(1.-r*r,0.)),.6))*mix(.13+1.50*pow(side,1.75),1.2,small);
    disc *= .95+.10*fbm(q*5.+uT*.03,4);
    disc *= mix(mix(.50,1.,smoothstep(-.03,.20,p.y)),1.,small);
    c += disc*uSunDisc*smoothstep(1.+px,1.-px,r)*sink*mix(clear*clear,clear,.3);
  }
  float beyond = max(r-1.,0.)*uSun.z;
  c += uSunDisc*(.055*exp(-beyond*14.)+.016*exp(-beyond*4.))*clear*smoothstep(-uSun.z*1.3,uSun.z*.3,uSun.y);
  o = vec4(min(c,vec3(40.)),0.); // Alpha holds 1 / distance in metres
}`;

const SEA = `
uniform vec3 uCam;
uniform sampler2D uOffA, uOffB, uWake;
const float LA = 74., LB = 15.3, LC = 3.1;
const mat2 RB = mat2(.825,.565,-.565,.825);
const mat2 RC = mat2(.36,-.933,.933,.36);
const vec3 PATCH = vec3(0.,-20.,36.); // centre and size of the interactive area
vec2 patchUv(vec2 w){ return (w-PATCH.xy)/PATCH.z+.5; }`;

export const SEA_VERT = `${HEAD}
in vec2 a; // x: -1..1 across, y: 0 at the horizon to 1 at the camera
uniform vec2 uRes, uGrid;
out vec2 rest; out vec3 pos; out float crest;
const float H = ${HORIZON.toFixed(3)}; const float K = .92;
${SEA}
void main(){
  float asp = uRes.x/uRes.y;
  // The last rows run on below and behind the camera, so that no wave can uncover the edge.
  float d = mix(uCam.y/(K*mix(.00045,.9,pow(min(a.y/.9,1.),1.7))),-4.,smoothstep(.9,1.,a.y));
  rest = vec2(a.x*(asp*.58*K*max(d,0.)+3.5), -d) + uCam.xz; // A margin, because waves also pull the edge sideways
  float gap = max(asp*1.16*K*d/uGrid.x, .05);
  gap = max(gap, d*d*K/uCam.y*1.36*pow(a.y,.7)/uGrid.y*.4);
  vec3 off = textureLod(uOffA, rest/LA, max(0.,log2(gap*256./LA))).xyz;
  vec3 b = textureLod(uOffB, RB*rest/LB, max(0.,log2(gap*256./LB))).xyz;
  b.xz = transpose(RB)*b.xz;
  off += b;
  crest = off.y;
  off.y += texture(uWake, patchUv(rest)).x;
  pos = vec3(rest.x,0.,rest.y)+off;
  vec3 v = pos-uCam;
  float w = max(-v.z,.05);
  gl_Position = vec4(2.*v.x/(K*asp), 2.*v.y/K+(2.*H-1.)*w, w-.09, w);
}`;

export const SEA_FRAG = `${HEAD}
in vec2 rest; in vec3 pos; in float crest; out vec4 o;
${SCENE}
${SEA}
uniform sampler2D uSlopeA, uSlopeB, uSlopeC;
uniform vec4 uGust; // where, radius, strength
uniform float uWind;

/* Raindrops: rings that open and fade, one per cell. */
vec2 rings(vec2 w){
  vec2 s = vec2(0.);
  for(int i=0;i<3;i++){
    vec2 g = w*(1.5+.8*float(i))+float(i)*7.3, id = floor(g), f = fract(g)-.5;
    float beat = uT*(.9+.4*hash(id+4.))+hash(id)*9., age = fract(beat);
    vec2 at = (vec2(hash(id+floor(beat)),hash(id+floor(beat)+5.))-.5)*.5, d = f-at;
    float r = length(d), x = (r-age*.32)*34.;
    s += d/max(r,.001)*sin(x)*exp(-x*x*.10)*(1.-age)*smoothstep(.5,.3,max(abs(f.x),abs(f.y)));
  }
  return s;
}
/* A light source mirrored in the sea. It is a wide disc, so even smooth water spreads it. */
vec3 glint(vec3 V, vec2 s, float var, vec3 at, vec3 color){
  if(abs(at.x)>9.) return vec3(0.);
  vec3 h = normalize(normalize(vec3(at.x*K,max(at.y,at.z*.35)*K,-1.))+V);
  vec2 miss = -h.xz/h.y-s;
  float spread = var+at.z*at.z*.075;
  return color*exp(-dot(miss,miss)/(2.*spread))/(spread*pow(h.y,4.))*smoothstep(-at.z,at.z*.2,at.y);
}

/* Ducks as the water sees them: body, head and beak as ellipsoids. a is how much of the ray they block. The further the
   rays of neighbouring pixels part (fan), the softer the outline, or it would crumble. */
uniform int uDucks; uniform vec3 uDuckAt[${MIRRORED}]; uniform mat3 uDuckTurn[${MIRRORED}]; uniform vec4 uDuckTone[${MIRRORED}]; // Colour, and 1 for a crate
uniform vec4 uGiant; uniform mat3 uGiantTurn; // The boss: where, how large (0: not here)
vec4 ducks(vec3 from, vec3 dir, float soft, float fan, out float reach){
  vec4 seen = vec4(0.); reach = 1e3;
  int count = uDucks+(uGiant.w>0. ? 1 : 0);
  for(int i=0;i<count;i++){
    bool giant = i==uDucks; float grow = giant ? uGiant.w : 1.;
    mat3 turn = giant ? uGiantTurn : uDuckTurn[min(i,${MIRRORED - 1})];
    vec3 o = (from-(giant ? uGiant.xyz : uDuckAt[min(i,${MIRRORED - 1})]))/grow; float b = dot(o,dir), c = dot(o,o);
    if(c-b*b>1.1 || (b>0. && c>1.1)) continue;
    o = o*turn; vec3 r = dir*turn; vec4 paint = giant ? vec4(.95,.66,.024,0.) : uDuckTone[min(i,${MIRRORED - 1})];
    for(int j=0;j<(paint.w>.5 ? 1 : 3);j++){
      vec3 at = j==0 ? vec3(-.04,.01,0.) : j==1 ? vec3(.23,.49,0.) : vec3(.48,.44,0.);
      vec3 size = j==0 ? vec3(.49,.29,.37) : j==1 ? vec3(.235,.232,.225) : vec3(.15,.045,.12);
      vec3 q = (o-at)/size, w = r/size; float ww = dot(w,w), t = -dot(q,w)/ww;
      if(t<0.) continue;
      float m = length(q+w*t), fray = min(soft+fan*t*2.8,.9), cover = smoothstep(1.+fray,1.-fray,m);
      t -= sqrt(max(1.-m*m,0.)/ww);
      if(cover<=seen.a && t*grow>reach) continue;
      reach = min(reach,max(t*grow,0.));
      vec3 n = normalize(turn*((q+w*t)/size));
      vec3 tone = j==2 ? vec3(.90,.27,.014) : paint.rgb;
      vec3 lit = ambient()*(1.1+.8*n.y)+(uSunLow*max(dot(n,uSunDir)*.8+.2,0.)+uMoonLow*max(dot(n,uMoonDir)*.8+.2,0.))*.10;
      seen = vec4(mix(seen.rgb,tone*max(lit,0.),cover),max(seen.a,cover));
    }
  }
  return seen;
}

/** Around everything that floats the water sees less of the sky. */
float contact(vec3 from){
  float open = 1.; int count = uDucks+(uGiant.w>0. ? 1 : 0);
  for(int i=0;i<count;i++){
    bool giant = i==uDucks; vec3 o = (from-(giant ? uGiant.xyz : uDuckAt[min(i,${MIRRORED - 1})]))/(giant ? uGiant.w : 1.);
    if(dot(o.xz,o.xz)>2.6) continue;
    vec3 q = o*(giant ? uGiantTurn : uDuckTurn[min(i,${MIRRORED - 1})]);
    float rim = max(length(q.xz/vec2(.50,.37))-1.,0.), gap = max(-o.y-.22,0.); // Leaping ducks leave the water their shadow only close by.
    open *= 1.-(.62*exp(-rim*7.)+.26*exp(-rim*2.2))*exp(-gap*4.);
  }
  return open;
}

void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec2 p = vec2((uv.x-.5)*aspect(), uv.y-H);
  vec3 V = uCam-pos; float d = length(V); V /= d;

  float gust = uGust.w*exp(-dot(rest-uGust.xy,rest-uGust.xy)/(uGust.z*uGust.z));
  // Metres of sea behind one pixel. Waves shorter than that stop being shapes and become roughness.
  float foot = d*d*K/(uCam.y*uRes.y);
  vec3 keep = 1./(1.+pow(foot/vec3(9.,1.5,.30),vec3(2.)));
  vec3 A = texture(uSlopeA,rest/LA).xyz;
  vec3 A2 = texture(uSlopeA,transpose(RB)*rest/(LA*.37)).xyz*vec3(.5,.5,.25);
  vec3 B = texture(uSlopeB,RB*rest/LB).xyz;
  vec3 C = texture(uSlopeC,RC*rest/LC).xyz;
  vec3 C2 = texture(uSlopeC,RB*rest/(LC*.31)).xyz*vec3(.55,.55,.3);
  vec3 whole = vec3(textureLod(uSlopeA,vec2(.5),8.).z,textureLod(uSlopeB,vec2(.5),8.).z,textureLod(uSlopeC,vec2(.5),8.).z);
  // Breezes roughen the surface in long patches, which keeps the distance alive.
  float patchy = fbm(rest*vec2(.012,.020)+uT*.01,3)*.65+fbm(rest*vec2(.0021,.0034),3)*.6;
  float breeze = mix(1.,.55+1.5*smoothstep(.30,.85,patchy),smoothstep(12.,90.,d));
  float gb = (1.+gust*.55), gc = (1.+gust*1.5)*breeze;
  vec2 s = (A.xy + RB*A2.xy)*keep.x + transpose(RB)*B.xy*gb*keep.y + (transpose(RC)*C.xy + transpose(RB)*C2.xy)*gc*keep.z;
  vec3 gone = 1.-keep*keep;
  float var = max(A.z-dot(A.xy,A.xy)+A2.z-dot(A2.xy,A2.xy),whole.x*1.25*gone.x)
            + max(B.z-dot(B.xy,B.xy),whole.y*gone.y)*gb*gb*mix(1.,breeze,.6)
            + max(C.z-dot(C.xy,C.xy)+C2.z-dot(C2.xy,C2.xy),whole.z*1.3*gone.z)*gc*gc;
  var = max(var*.5,0.)+.0012+.004*uCloud.z;
  if(uCloud.z>.01) s += rings(rest)*uCloud.z*.30*exp(-d*.07);

  vec2 w = patchUv(rest); vec2 e = 1./vec2(textureSize(uWake,0));
  vec2 pull = vec2(texture(uWake,w+vec2(e.x,0.)).x-texture(uWake,w-vec2(e.x,0.)).x, texture(uWake,w+vec2(0.,e.y)).x-texture(uWake,w-vec2(0.,e.y)).x);
  pull /= 2.*e*PATCH.z;
  s += pull/(1.+1.6*length(pull));

  vec3 N = normalize(vec3(-s.x,1.,-s.y));
  float c = max(dot(N,V),.012), rough = sqrt(var);
  float F = .02+.98*pow(1.-c,5.*exp(-2.69*rough))/(1.+22.7*pow(rough,1.5));

  // The sky, mirrored
  float seen; vec3 amb = ambient();
  vec3 r = reflect(-V,N);
  float fan = length(fwidth(r))*.8+rough*.12;
  float reach; vec4 mirrored = vec4(0.), sunken = vec4(0.);
  if(uDucks>0 || uGiant.w>0.){
    mirrored = ducks(pos,normalize(vec3(r.x,abs(r.y)+.01,r.z)),.10,fan,reach);
    sunken = ducks(pos,refract(-V,N,.75),.05,fan*.25,reach);
    sunken.a *= exp(-reach*2.6);
  }
  // Far away only the slopes that face us are visible, and those mirror a higher part of the sky.
  float lift = rough*mix(.30,1.15,gone.y);
  r.y = sqrt(r.y*r.y+lift*lift)+lift*.25;
  vec3 v = heavens(normalize(r),3,clamp(rough*2.6,.12,.75),seen)*F;

  // Sun and moon, mirrored. On tall screens the headline crosses the reflection, so it dims there.
  float calm = mix(mix(.08,1.,smoothstep(-.06,-.005,p.y)),1.,smoothstep(.8,1.2,aspect()));
  v = mix(v,mirrored.rgb*F,mirrored.a);
  calm *= 1.-mirrored.a;
  v += (glint(V,s,var,uSun,uSunDisc*uGlint.x)+glint(V,s,var,uMoon,uMoonDisc*uGlint.y))*F*.0115*calm;

  // Light that sinks in and comes back from the deep, and light that leaves through a thin crest
  vec3 deep = vec3(.010,.034,.044);
  float thin = clamp(crest*.8+.35,0.,1.);
  float back = pow(max(dot(-V,normalize(uSunDir+N*.25)),0.),4.);
  v += (1.-F)*sunken.rgb*vec3(.45,.72,.60)*sunken.a;
  v += (1.-F)*(1.-sunken.a)*(deep*(amb*1.5+uSunLow*.05+uMoonLow*.06)+vec3(.030,.095,.085)*thin*thin*(back*uSunLow*.16+amb*.35));

  if(uDucks>0 || uGiant.w>0.) v *= contact(pos);

  // Whitecaps, from a fresh breeze upwards
  float blow = smoothstep(7.5,19.,uWind);
  if(blow>0.){
    float lace = fbm(rest*vec2(1.7,3.1)+vec2(uT*.15,uT*.4),5);
    float foam = smoothstep(.60,.80,lace+.10*min(crest,1.2)-.06+.06*blow)*smoothstep(.12,.7,crest)*blow*keep.x;
    v = mix(v,amb*.85+uSunLow*.055+uMoonLow*.06,foam*.8);
  }

  // Froth where something hit the water
  float froth = texture(uWake,w).z;
  if(froth>.01){
    float lace = fbm(rest*vec2(5.,7.)+vec2(uT*.2,-uT*.15),4);
    v = mix(v,amb*.85+uSunLow*.055+uMoonLow*.06,smoothstep(.72,.95,lace+min(froth,1.)*.55)*.75*min(froth*3.,1.));
  }

  // Air between here and there, as thick as the reported visibility
  float mist = 1.-exp(-d*(3.9/(uVisible*1000.)+.00012));
  v = mix(v, remote(vec3(p.x*K,0.,-1.)), mist);
  o = vec4(min(v,vec3(40.)),1./d);
}`;

const PROJECT = `
uniform vec2 uRes; uniform vec3 uCam;
const float H = ${HORIZON.toFixed(3)}; const float K = .92;
vec4 project(vec3 p){ vec3 v = p-uCam; float w = max(-v.z,.05); return vec4(2.*v.x/(K*uRes.x/uRes.y), 2.*v.y/K+(2.*H-1.)*w, w-.09, w); }`;

export const DUCK_VERT = `${HEAD}
layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in float c;
uniform vec3 uAt; uniform mat3 uTurn; uniform float uGrow;
centroid out vec3 body, world, normal; centroid out float open;
${PROJECT}
void main(){ body = a; world = uTurn*a*uGrow+uAt; normal = uTurn*b; open = c; gl_Position = project(world); }`;

/* Soft vinyl: thin enough to glow when the light is behind it, glossy enough to mirror the sky. */
const VINYL = `
// Centroid: on the rim of a triangle the values must not run past it.
centroid in vec3 body, world, normal; centroid in float open; out vec4 o;
uniform float uTag; // 1: a target, which hyperfocus picks out. 2: held in the hand, always in focus. 3: the boss
${SCENE}
uniform vec3 uCam; uniform mat3 uTurn;
uniform vec3 uWater; // Surface at the duck: height, slope across and along
uniform vec2 uAt2;
float metal = 0.; // How much it is a mirror of its own colour instead of vinyl
float lit1 = 1.; // How much of the sun gets past the rest of the body
/** Light that is caught in a corner bounces on and takes the colour of the walls with it. */
vec3 bounce(float open, vec3 tone){ return max(vec3(open),((open*(2.0404*tone-.3324)+(-4.7951*tone+.6417))*open+(2.7552*tone+.6903))*open); }
float gloss; // Sharpness of the highlight. Edges finer than a pixel get a softer one, or it would sparkle.
vec3 lamp(vec3 N, vec3 V, vec3 L, vec3 color, vec3 tone){
  float front = max(dot(N,L),0.), through = max(dot(-N,L),0.)*.65+pow(max(dot(-V,L),0.),3.)*(1.-abs(dot(N,V)))*.9;
  vec3 h = normalize(L+V); float nh = max(dot(N,h),0.), f = .04+.96*pow(1.-max(dot(V,h),0.),5.);
  return color*(tone*front*.12+tone*tone*through*.11+f*pow(nh,gloss)*gloss*.00615*step(0.,dot(N,L)));
}
vec4 vinyl(vec3 tone, vec3 N, float shine){
  vec3 V = uCam-world; float d = length(V); V /= d;
  vec3 nx = dFdx(N), ny = dFdy(N); gloss = 1./(1./260.+min(dot(nx,nx)+dot(ny,ny),.4)*.5);
  // Wet below the waterline and a little above it
  float dry = world.y-uWater.x-dot(world.xz-uAt2,uWater.yz);
  float wet = smoothstep(.10,.02,dry);
  tone *= 1.-.22*wet;

  // Grey light would turn yellow into olive. Eyes correct for that, so the duck gets a warmer and brighter share of it.
  vec3 amb = ambient(), sea = vec3(.010,.034,.044)*amb*2.;
  float dull = max(smoothstep(.4,.95,uCloud.x),uFog);
  amb = mix(amb,dot(amb,vec3(.3,.5,.2))*vec3(1.75,1.45,1.),dull*(1.-uNight));
  // Close to the water the sea takes away half of the sky.
  amb = mix(amb,dot(amb,vec3(.3,.5,.2))*vec3(1.35,1.12,.9),.45*(1.-uNight)*(1.-dull)); // Also under a blue sky
  float up = N.y*.5+.5, shut = open*open*(3.-2.*open)*mix(1.,.46,smoothstep(.20,-.04,dry)*(1.-.5*up)); vec3 shade = bounce(shut,clamp(tone,0.,1.));
  vec3 behind = remote(vec3(N.x*.6,0.,-1.))*(.25+max(-N.z,0.))*.75; // The bright horizon wraps around the rim
  vec3 c = tone*(mix(sea+amb*.55,amb*2.1,up)+behind)*shade;
  c += (lamp(N,V,uSunDir,uSunLow,tone)*lit1+lamp(N,V,uMoonDir,uMoonLow*1.8,tone))*mix(shut,1.,.45);

  c += tone*uNight*(.17+.26*max(dot(N,V),0.)); // By night a little light of its own, or nobody would find it

  vec3 R = reflect(-V,N);
  float F = (.04+.96*pow(1.-max(dot(N,V),0.),5.))*mix(shine,1.,wet);
  // The mirrored sky without its single clouds, which vinyl would blur anyway. It also spares the graphics card a long compile.
  vec3 high = normalize(vec3(R.x,abs(R.y)+.02,R.z)), far = remote(high);
  vec3 mirror = mix(clean(high),far,max(uCloud.x*uCloud.x,.4*uCloud.y));
  mirror = mix(mirror*.10+sea,mirror,smoothstep(-.12,.10,R.y));
  c = mix(c,mirror,F*shut);
  c = mix(c,c*.30+(mirror*1.9+amb*.30)*tone*shut,metal);

  float mist = 1.-exp(-d*(3.9/(uVisible*1000.)+.00012));
  vec2 p = vec2((gl_FragCoord.x/uRes.x-.5)*aspect(),0.);
  c = mix(c,remote(vec3(p.x*K,0.,-1.)),mist);
  return vec4(min(c,vec3(40.)),uTag>2.5 ? -.011 : uTag>1.5 ? 2. : (uTag>.5 ? -1. : 1.)/d);
}`;
export const DUCK_FRAG = `${HEAD}
${VINYL}
/** The shadow of the head on the back. The further away, the softer. */
float shadow(vec3 at, vec3 L){
  vec3 size = vec3(.235,.232,.225), q = (at-vec3(.23,.49,0.))/size, w = L/size;
  float ww = dot(w,w), t = -dot(q,w)/ww, soft = .10+max(t,0.)*.34;
  return 1.-.9*smoothstep(1.+soft,1.-soft,length(q+w*t))*smoothstep(0.,.12,t)*smoothstep(1.2,1.9,dot(q,q)); // The head itself turns away from the light anyway.
}
uniform vec3 uRage; // 1 for the boss, how much the last hit still hurts, and how angry it is
uniform vec2 uKind; // 1 gold, 2 steel, 3 to be spared, 4 hurled by the boss. How many darts it still takes
void main(){
  vec3 N = normalize(normal), side = vec3(body.xy,abs(body.z));
  float px = fwidth(body.x)+fwidth(body.y)+fwidth(body.z);
  vec3 tone = vec3(.95,.66,.024);
  float curl = side.y-pow(max(side.x-.46,0.),2.)*1.6;
  float beak = length((vec3(side.x,curl,side.z)-vec3(.46,.43,0.))/vec3(.185,.072,.132));
  beak = smoothstep(1.+px*4.,1.-px*4.,beak)*smoothstep(.405,.42+px,side.x);
  vec3 bill = vec3(.90,.27,.014);
  if(uKind.x>3.5){ tone = vec3(.52,.018,.008); bill = vec3(.06,.01,.008); }
  else if(uKind.x>2.5){
    // Like a lifebuoy: white, with red segments all around, a red cap and a red beak
    float part = fract(atan(body.z,body.x)/6.2832*8.+.25), soft = min(px*3.,.3);
    float belt = smoothstep(px,-px,abs(body.y-.10)-.105)*smoothstep(.40+px,.40-px,body.y);
    tone = mix(vec3(.90,.88,.84),vec3(.72,.012,.02),max(belt*smoothstep(.5+soft,.5,part)*smoothstep(0.,soft,part),smoothstep(-px,px,body.y-.635)));
    bill = vec3(.72,.012,.02);
  }
  else if(uKind.x>1.5){
    // Steel in two pieces: the helmet goes with the first dart, the hull with the second.
    float helmet = smoothstep(-px,px,max(side.y-.600,min(.330-side.x,side.y-.395)))*step(2.5,uKind.y);
    float hull = smoothstep(px,-px,side.y-.330)*step(1.5,uKind.y)*(1.-smoothstep(-px,px,side.x-.44));
    float plate = max(helmet,hull*(1.-helmet));
    vec2 seam = abs(fract(vec2(side.x*4.2+.35,side.y*5.5+.1))-.5);
    float fine = smoothstep(.034,.008,px), groove = fine*smoothstep(.022+px*4.,.022-px*2.,min(seam.x,seam.y)), rivet = fine*smoothstep(.055+px*4.,.055,length(seam-vec2(.13)));
    tone = mix(tone,mix(vec3(.78,.76,.72),vec3(.07,.07,.075),max(groove,rivet*.8)),plate);
    beak *= 1.-helmet; metal = plate*(1.-.7*groove);
  }
  else if(uKind.x>.5){ tone = vec3(1.,.66,.16); bill = vec3(1.,.42,.05); metal = 1.; }
  tone = mix(tone,bill,beak);
  tone *= 1.-.55*beak*smoothstep(.010+px,.0,abs(curl-.428)); // The line between the two halves
  float eye = length((side-vec3(.392,.545,.142))/vec3(.040,.051,.040));
  eye = smoothstep(1.+px*10.,1.-px*10.,eye);
  tone = mix(tone,vec3(.006),eye); metal *= 1.-eye;
  float glare = 0.;
  if(uRage.x>.5){
    // Heavy lids, slanting towards the beak, and dark brows above them
    float lid = side.y-.548-(side.z-.142)*.75, near = step(.20,side.x)*step(.40,side.y);
    tone = mix(tone,vec3(.70,.40,.012),eye*smoothstep(-px,px,lid));
    float brow = near*smoothstep(.021+px,.021,abs(lid-.026))*smoothstep(.100+px,.092,abs(side.z-.135));
    tone = mix(tone,vec3(.012,.006,.004),brow);
    eye *= 1.-smoothstep(-px,px,lid);
    glare = eye*smoothstep(1.+px*10.,1.-px*10.,length((side-vec3(.415,.532,.142))/vec3(.040,.022,.020)));
    tone = mix(tone,vec3(.9,.10,.02),min(uRage.y*.55+uRage.z*.17*(1.-step(3.5,uKind.x)),.8)*(1.-eye));
  }

  lit1 = shadow(body,uSunDir*uTurn);
  o = vinyl(tone,N,mix(.62,1.,eye));
  if(uKind.x>.5 && uKind.x<1.5){
    // A gleam runs across the gold.
    float run = fract(uT*.55)*2.6-.8-(body.x+body.y*.8), rim = pow(1.-abs(dot(N,normalize(uCam-world))),2.);
    o.rgb += (exp(-run*run*170.)*2.+rim*.30+.05)*vec3(1.6,1.05,.30)*mix(1.,.4,uNight);
  }
  o.rgb += glare*vec3(6.,.9,.06)*(1.+uRage.z*.8);
}`;

/** Blaster, darts and gulls: coloured corner by corner */
export const TOY_VERT = `${HEAD}
layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in float c; layout(location=3) in vec3 d;
uniform vec3 uAt; uniform mat3 uTurn; uniform float uSize; uniform vec2 uWings;
centroid out vec3 body, world, normal, tint; centroid out float open;
${PROJECT}
void main(){
  vec3 p = a, n = b; float side = sign(p.z), z = abs(p.z);
  // Wings turn at the shoulder and again halfway out.
  if(uWings.x!=0.){
    float in1 = clamp(z-.05,0.,.36), in2 = max(z-.41,0.), a2 = uWings.x+uWings.y;
    p.y += sin(uWings.x)*in1+sin(a2)*in2; p.z = side*(min(z,.05)+cos(uWings.x)*in1+cos(a2)*in2);
    float t = z>.41 ? a2 : z>.05 ? uWings.x : 0.;
    n.yz = vec2(n.y*cos(t)+n.z*side*sin(t),n.z*cos(t)-n.y*side*sin(t));
  }
  body = a; world = uTurn*(p*uSize)+uAt; normal = uTurn*n; open = c; tint = d; gl_Position = project(world);
}`;
export const TOY_FRAG = `${HEAD}
${VINYL}
centroid in vec3 tint; uniform float uShine;
void main(){ o = vinyl(tint,normalize(normal),uShine); }`;

/** Spray */
export const DROP_VERT = `${HEAD}
layout(location=0) in vec4 a; // position, size in metres
out float far;
${PROJECT}
void main(){ gl_Position = project(a.xyz); far = gl_Position.w; float s = a.w*uRes.y/(K*far); gl_PointSize = clamp(s,1.5,40.); }`;
export const DROP_FRAG = `${HEAD}
in float far; out vec4 o;
${SCENE}
void main(){
  vec2 q = gl_PointCoord*2.-1.; float r = dot(q,q); if(r>1.) discard;
  vec3 light = ambient()*(.55-.35*q.y)+(uSunLow+uMoonLow)*(.05+.5*exp(-dot(q-vec2(.2,-.4),q-vec2(.2,-.4))*9.));
  o = vec4(min(light,vec3(20.)),(1.-r*r)*.62);
}`;

/** Halves an image. Repeated, it spreads bright spots wide at little cost. */
export const DOWN_FRAG = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uImage; uniform float uFirst;
vec3 get(vec2 p){ vec3 v = texture(uImage,p).rgb; float l = max(v.r,max(v.g,v.b)); return uFirst>.5 ? v*min(1.,9./max(l,.001))*mix(.30,1.,smoothstep(.30,1.3,l)) : v; }
void main(){
  vec2 e = 1./vec2(textureSize(uImage,0));
  o = vec4((get(uv)*4.+get(uv+e)+get(uv-e)+get(uv+vec2(e.x,-e.y))+get(uv+vec2(-e.x,e.y)))/8.,1.);
}`;
export const UP_FRAG = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uImage;
void main(){
  vec2 e = .5/vec2(textureSize(uImage,0)); vec3 v = vec3(0.);
  v += texture(uImage,uv+vec2(-e.x*2.,0.)).rgb+texture(uImage,uv+vec2(e.x*2.,0.)).rgb+texture(uImage,uv+vec2(0.,e.y*2.)).rgb+texture(uImage,uv+vec2(0.,-e.y*2.)).rgb;
  v += 2.*(texture(uImage,uv+e).rgb+texture(uImage,uv-e).rgb+texture(uImage,uv+vec2(e.x,-e.y)).rgb+texture(uImage,uv+vec2(-e.x,e.y)).rgb);
  o = vec4(v/12.,1.);
}`;

/**
 * The lens. Every pixel knows its distance, and spreads into a disc the further it lies from the focal plane.
 * uLens: aperture (disc radius in screen heights per unit of 1 / metre), and 1 / focal distance.
 */
const LENS_BLUR = `
uniform vec2 uLens; uniform float uBlear; // Drunken eyes blur everything, however near.
float disc(float nearness){ return max(uBlear,nearness>.9 ? 0. : min(abs(abs(nearness)-uLens.y)*uLens.x,.020)); } // Targets carry a minus sign, the blaster a 2`;
export const FOCUS_FRAG = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uImage;
${LENS_BLUR}
void main(){
  vec2 size = vec2(textureSize(uImage,0)); float ratio = size.y/size.x, px = 1./size.y;
  vec4 mid = texture(uImage,uv);
  float r = max(disc(mid.a),px); vec3 sum = mid.rgb; float n = 1.;
  for(int i=0;i<60;i++){
    float t = sqrt((float(i)+.5)/60.)*r, a = float(i)*2.3999632;
    vec4 s = texture(uImage,uv+vec2(cos(a)*ratio,sin(a))*t);
    float w = smoothstep(-px*2.,px*2.,disc(s.a)-t+px); // Sharp things don't leak into blurred ones
    sum += s.rgb*w; n += w;
  }
  o = vec4(sum/n,1.);
}`;

/** Film: rain and snow in front of the lens, then light becomes colour. */
export const GRADE_FRAG = `${HEAD}
in vec2 uv; out vec4 o;
${SCENE}
${LENS_BLUR}
uniform sampler2D uImage, uBloom, uSoft; uniform float uReveal, uEmber, uSlant;
uniform vec3 uRush; // Hyperfocus, glitch, heartbeat
uniform float uJump; // Changes several times a second
uniform vec4 uThreat[3]; // What comes flying at the player: where, how large, how close (0: nothing)
uniform vec4 uReel; uniform vec3 uDrunk; // How the view staggers: shift, turn, zoom. How drunk, how far apart the eyes look, how far the lids have closed
vec3 ember(float t){
  vec3 c = mix(vec3(.040,.004,.004),vec3(.275,.020,.004),smoothstep(0.,.20,t));
  c = mix(c,vec3(.640,.095,.004),smoothstep(.16,.40,t));
  c = mix(c,vec3(.945,.300,.004),smoothstep(.36,.60,t));
  c = mix(c,vec3(1.,.560,.010),smoothstep(.56,.78,t));
  c = mix(c,vec3(1.,.830,.040),smoothstep(.74,.93,t));
  return mix(c,vec3(1.,.950,.420),smoothstep(.93,1.,t));
}
vec3 silver(float t){
  vec3 c = mix(vec3(.018,.022,.029),vec3(.105,.125,.150),smoothstep(0.,.26,t));
  c = mix(c,vec3(.400,.440,.480),smoothstep(.20,.60,t));
  return mix(c,vec3(.965,.965,.945),smoothstep(.55,.97,t));
}
float streaks(vec2 p){
  float v = 0.;
  for(int i=0;i<4;i++){
    float k = 1.+.75*float(i);
    vec2 q = vec2((p.x+p.y*uSlant)*46.*k,p.y*1.7*k+uT*(3.4+.5*float(i)));
    q.y += hash(vec2(floor(q.x),float(i)))*17.;
    vec2 id = floor(q), f = fract(q);
    float on = step(1.-.55*uCloud.z,hash(id+float(i)*3.7));
    v += on*smoothstep(.5,.1,abs(f.x-.5))*smoothstep(0.,.06,f.y)*smoothstep(.34,.06,f.y)/(1.+.5*float(i));
  }
  return v;
}
float flakes(vec2 p){
  float v = 0.;
  for(int i=0;i<6;i++){
    float k = 6.+5.5*float(i);
    vec2 q = p*k+vec2(uT*uSlant*2.2+sin(uT*.6+float(i)*2.)*.5,uT*(1.5+.12*float(i)));
    vec2 id = floor(q), f = fract(q)-.5;
    float a = hash(id+float(i)*11.);
    vec2 at = (vec2(hash(id+3.),hash(id+7.))-.5)*.62;
    v += step(1.-.8*uCloud.w,a)*smoothstep(.075+.06*fract(a*31.),.015,length(f-at))*(1.-.11*float(i));
  }
  return v;
}
float grey(vec3 v){ return dot(v,vec3(.32,.50,.18)); }
vec3 film(vec3 v){ vec3 c = 1.-exp(-v*1.45); return pow(mix(c,c*c*(3.-2.*c),.55),vec3(.86)); }
/** Hyperfocus: a cold world without colour, glowing targets, and glass that splits every outline into its colours. */
vec3 hyper(vec2 uv, vec2 here, vec2 out0, vec3 extra, float dim){
  float far = dot(out0,out0), mad = uRush.y, mid = texture(uImage,uv).a;
  vec2 split = (vec2(.0045,.0006)+out0*.014)*(1.+mad*4.+uRush.z*.5);
  if(mid>.9) split *= .45; // The blasters are close, they only shimmer at the rims.
  vec3 blur = vec3(0.), near = vec3(grey(texture(uImage,uv+split*.55).rgb),grey(texture(uImage,uv).rgb),grey(texture(uImage,uv-split*.55).rgb));
  for(int i=0;i<7;i++){
    vec2 q = uv-out0*far*(float(i)+.5)*.045;
    blur += vec3(grey(texture(uSoft,q+split*.8).rgb),grey(texture(uSoft,q).rgb),grey(texture(uSoft,q-split*.8).rgb));
  }
  vec3 world = film((mix(near,blur/7.,smoothstep(.02,.20,far))+extra)*dim)*vec3(.64,.73,.86);
  vec3 sum = vec3(0.), all = vec3(0.);
  for(int i=0;i<9;i++){
    float t = float(i)/4.-1.;
    vec3 w = max(1.-abs(vec3(t+.75,t,t-.75))*1.7,0.); // Red bends one way, blue the other
    vec4 s = texture(uImage,uv+split*t*1.9);
    sum += w*(s.a>.9 ? film(vec3(grey(s.rgb)*dim*1.25))*vec3(.74,.82,.94) : world); all += w;
  }
  vec3 c = sum/all;
  // Targets stay where they are, whatever the rest does: a solid glow with only a thin rim of red and blue.
  vec2 rim = vec2(.0016+.0012*mad,0.);
  vec4 l = texture(uImage,here+rim), m = texture(uImage,here), r = texture(uImage,here-rim);
  if(l.a<-.004) c = mix(c,vec3(1.,.02,.08),.9);
  if(r.a<-.004) c = mix(c,vec3(.02,.45,1.),.9);
  if(m.a<-.004){
    float t = 1.-exp(-grey(m.rgb)*dim*1.7);
    c = ember(clamp(m.a>-.0125 ? .10+t*1.05 : .40+t*.60,0.,1.))*1.1; // The boss is large enough to show all its shades.
  }
  return c;
}
void main(){
  vec2 screen = uv;
  vec2 q0 = (screen-.5)*vec2(aspect(),1.); float cr = cos(uReel.z), sr = sin(uReel.z);
  vec2 uv = vec2(cr*q0.x-sr*q0.y,sr*q0.x+cr*q0.y)*uReel.w/vec2(aspect(),1.)+.5+uReel.xy;
  uv += uDrunk.x*.0035*vec2(sin(uv.y*9.+uT*1.7),sin(uv.x*7.+uT*1.3));
  uv = clamp(uv,.001,.999); vec2 here = uv;
  if(uRush.x>.01) uv = .5+(uv-.5)*(1.-.014*uRush.z*uRush.x);
  vec2 p = vec2((uv.x-.5)*aspect(), uv.y-H);
  vec4 shot = texture(uImage,uv);
  vec2 out0 = uv-.5; vec3 before;
  vec3 v = mix(shot.rgb,texture(uSoft,uv).rgb,smoothstep(.5,1.8,disc(shot.a)*uRes.y))*.84;
  // Like a mist filter in front of the lens: light seeps out of everything bright, a little redder than it was, and the
  // shadows next to it fill up. All sizes together weigh 3.75.
  vec3 haze = texture(uBloom,uv).rgb/3.75;
  v += haze*mix(vec3(.98,.90,.86),vec3(.55,.60,.70),uNight);
  v = mix(v,max(v,haze*1.25),.42); // Dreamy: nothing is much darker than its surroundings.
  if(uDrunk.x>.01){
    // Each eye sees its own picture.
    vec2 e = vec2(uDrunk.y,uDrunk.y*.16);
    vec3 two = texture(uSoft,clamp(uv+e,.001,.999)).rgb*.52+texture(uSoft,clamp(uv-e,.001,.999)).rgb*.48;
    v = mix(v,two+texture(uBloom,uv).rgb*.16,uDrunk.x);
  }
  before = v;
  if(uCloud.z>.01){ float k = streaks(p); v += k*(v*.30+.035)*(.5+.5*uCloud.z); }
  if(uCloud.w>.01) v += flakes(p)*(dot(ambient(),vec3(.33))*1.6+.12)*vec3(.97,1.,1.03);
  v += uFlash.x*vec3(.05,.06,.09);

  vec3 extra = v-before;

  // On tall screens the headline lies on the water, so it is held back a little.
  v *= 1.-.30*smoothstep(.004,-.05,p.y)*(1.-smoothstep(.8,1.2,aspect()));
  vec2 q = uv-.5; v *= (1.-dot(q,q)*.75)*uReveal*uReveal;

  float grain = hash(gl_FragCoord.xy+fract(uT*7.)*vec2(311.,173.))+hash(gl_FragCoord.yx+fract(uT*5.)*vec2(97.,241.))-1.;
  float l = dot(v,vec3(.32,.50,.18)), t = 1.-exp(-max(l,v.r*.72)*1.7);
  t = clamp(t+grain*(.012+.060*t*(1.-t)),0.,1.);
  vec3 c = 1.-exp(-v*1.45);
  c = mix(c,c*c*(3.-2.*c),.45);
  c = max(mix(vec3(dot(c,vec3(.3,.55,.15))),c,.92)+grain*.022,0.);
  c = pow(c,vec3(.86));
  float n = 1.-exp(-l*1.7);
  c = mix(c,silver(clamp(n+grain*(.012+.05*n*(1.-n)),0.,1.)),uNight*.72);
  c = mix(c,ember(t),uEmber);
  if(uRush.x>.01){
    vec3 h = hyper(uv,here,out0,extra,1.-dot(out0,out0)*.75);
    h *= 1.-.10*step(.5,fract(gl_FragCoord.y/3.))*(.35+uRush.y); // The lines of a tube
    h += grain*(.035+.05*uRush.y);
    h *= 1.-(.46+.18*uRush.z)*smoothstep(.10,.52,dot(out0,out0));
    c = mix(c,h,uRush.x);
  }
  if(uDrunk.x>.01){
    vec2 lid = screen-.5;
    c *= 1.-uDrunk.x*.55*smoothstep(.06,.5,dot(lid,lid)*1.3);
    c *= 1.-uDrunk.z*smoothstep(.62-.52*uDrunk.z,.72-.30*uDrunk.z,abs(lid.y)+.12*lid.x*lid.x); // Heavy eyelids
  }
  for(int i=0;i<3;i++){
    vec4 t = uThreat[i]; if(t.w<=0.) continue;
    vec2 d = (screen-t.xy)*vec2(aspect(),1.); d.x -= d.y*.25; d = abs(d);
    float size = t.z*(1.+.9*exp(-t.w*14.)), thick = max(.0028,size*.055), px = 1.5/uRes.y;
    float line = smoothstep(thick+px,thick,abs(max(d.x,d.y)-size))*step(size*.52,min(d.x,d.y));
    c = mix(c,vec3(1.,.12,.27),line*(t.w>.55 ? step(1.,mod(uJump,3.)) : 1.));
  }
  // Alpha tells the broken picture what has to stay where it is, because someone aims at it.
  float still = max(uRush.x*step(texture(uImage,here).a,-.004)*(texture(uImage,here).a>-.0125 ? .55 : 1.),0.);
  o = vec4(c+(hash(gl_FragCoord.xy+17.)-.5)/255.,still);
}`;

/**
 * The broken picture, like a video with missing data: strips slip aside, blocks keep showing what was there a moment ago
 * and drag it along, colours come loose from their shapes. Every fault is see-through to some degree.
 */
export const GLITCH_FRAG = `${HEAD}
in vec2 uv; out vec4 o;
uniform sampler2D uClean, uPast; uniform vec2 uRes; uniform float uJump, uMad;
uniform vec4 uZone[3]; uniform vec3 uZonePower; // Middle and half the size of what breaks on its own, and how badly
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ return vec2(hash(p),hash(p+71.7)); }
const vec3 GREY = vec3(.3,.59,.11);
vec3 pic(vec2 p){ return texture(uClean,clamp(p,.001,.999)).rgb; }
vec3 past(vec2 p){ return texture(uPast,clamp(p,.001,.999)).rgb; }
void main(){
  vec2 a = vec2(uRes.x/uRes.y,1.); vec4 clean = texture(uClean,uv);
  float mad = uMad, slow = floor(uJump/3.);
  for(int i=0;i<3;i++){
    if(uZonePower[i]<=0.) continue;
    vec2 d = abs(uv-uZone[i].xy)/uZone[i].zw;
    d.x += (hash(vec2(floor(uv.y*70.),uJump))-.3)*.55; // Frayed at the sides
    mad = max(mad,uZonePower[i]*step(d.x,1.)*step(d.y,1.));
  }
  if(mad<.02){ o = vec4(clean.rgb,1.); return; }

  // Strips of three heights
  float shift = 0., seed = 0.;
  for(int i=0;i<3;i++){
    float k = float(i), n = i==0 ? 9. : i==1 ? 31. : 120.;
    float id = floor(uv.y*n+hash(vec2(k,slow))*n), h = hash(vec2(id,uJump+k*13.));
    float on = step(1.-(i==2 ? .22 : .38)*mad,h);
    shift += on*(hash(vec2(id+5.,uJump))-.5)*(i==0 ? .26 : i==1 ? .20 : .10)*(.5+mad);
    seed += on*(h+k);
  }
  float slipped = step(.0005,abs(shift));
  vec2 at = uv+vec2(shift+(mod(floor(gl_FragCoord.y*.5),2.)-.5)*.006*mad*mad,0.);
  vec2 split = vec2(.0015+.010*mad*mad+abs(shift)*.16,0.);
  vec3 c = vec3(pic(at+split).r,pic(at).g,pic(at-split).b);
  c = mix(clean.rgb,c,mix(1.,mix(.40,.95,hash(vec2(seed,uJump))),slipped)); // The whole picture shimmers through.

  // Blocks come in clusters, like the parts of a video that got lost.
  for(int i=0;i<3;i++){
    float k = float(i), size = i==0 ? 9. : i==1 ? 22. : 54.;
    vec2 id = floor(uv*a*vec2(size*.6,size)), nest = floor(uv*a*3.5+hash2(vec2(slow,k)));
    float lost = step(1.-.55*mad,hash(nest+slow*1.7+k*9.)), on = lost*step(1.-(i==2 ? .70 : .55)*mad,hash(id+slow+k*3.));
    if(on<.5) continue;
    vec2 pull = (hash2(nest+slow)-.5)*vec2(.09,.035); float kind = hash(id+slow+9.), thin = mix(.30,.92,hash(id+uJump));
    vec3 b;
    if(kind<.45) b = past(uv-pull*.35); // Stuck in the past, and dragged along a bit further with every frame
    else if(kind<.72){ // The colours of another place on the shapes of this one
      vec3 from = pic(uv+pull*4.); b = vec3(dot(c,GREY))+(from-dot(from,GREY))*2.6+vec3(.10,-.05,.12)*(hash(nest)-.3)*mad;
    } else if(kind<.88){ // Too few bits
      vec3 v = pic(uv+pull); float dots = mod(floor(gl_FragCoord.x*.5)+floor(gl_FragCoord.y*.5),2.)*.5; b = floor(v*5.+dots+.25)/5.;
    } else b = c+abs(pic(uv+pull*3.)-c)*vec3(.9,.35,1.1); // Two places at once
    c = mix(c,b,thin*(kind<.45 ? 1. : .75));
  }

  // The scan line gets stuck: one pixel fills the rest of its row and fades.
  float row = floor(uv.y*uRes.y/3.), from = hash(vec2(floor(row/3.),uJump+3.)), run = uv.x-from;
  float stuck = step(1.-.09*mad,hash(vec2(row,uJump)))*step(0.,run)*exp(-run*7.);
  c = mix(c,max(c,pic(vec2(from,uv.y))*vec3(1.25,1.1,1.35)),stuck*.85);

  // What was there a moment ago hangs over it, red to one side and blue to the other.
  vec2 off = vec2(.010+.018*hash(vec2(uJump,1.)),0.)*mad;
  c = max(c,vec3(past(uv+off).r,0.,past(uv-off).b)*.80*mad);

  c *= 1.-.16*mad*step(.5,fract(gl_FragCoord.y/4.));
  o = vec4(mix(c,clean.rgb,clean.a*.88),1.);
}`;
