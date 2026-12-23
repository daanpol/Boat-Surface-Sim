// How foam on the water looks. OWNER: the foam builder. The sea decides where
// foam is (whitecaps.js, wake.js, shore and hull contact) and lights it, this
// file decides what a given amount of it looks like.
//
// Contract with water-light.js:
//   foamLook          uniforms, one object per page, merged into the sea's own
//   loadFoamLook()    fetches the pictures once, called by the sea
//   placeFoamLook()   once per drawn frame, see below
//   foamLookGLSL      declares the uniforms and Foam foamSurface(FoamPatch p)
// At most two samplers, better one sampler2DArray: the water stands at the limit
// of sixteen. All positions are metres in the wind frame, x downwind. They are
// relative to a corner near the eye that jumps by whole steps while the eye
// moves, so a pattern must add its own origin (foamOrigin here), or it jumps.
import {Vector2,Vector3} from 'three';
import {hasAsset,assetTexture} from './assets.js';

const U=value=>({value});
export const foamLook={
  foamLace:U(null),foamBubbles:U(null),
  foamOrigin:U(Array.from({length:3},()=>new Vector2())),
  // Crest foam settings of the user: amount, drift, breakup.
  trailFoam:U(new Vector3(1,1,1))
};
let loading;
export function loadFoamLook(){
  if(!hasAsset('water/lace.webp'))return Promise.resolve();
  return loading??=Promise.all(['lace','bubbles'].map(n=>assetTexture('water/'+n+'.webp',{anisotropy:16})))
    .then(([lace,bubbles])=>{foamLook.foamLace.value=lace;foamLook.foamBubbles.value=bubbles})
    .catch(error=>console.error('Foam textures',error));
}

// Repeats per metre and turn (cosine, sine) of the pictures.
const scales=[[.3125,1,0],[.1127,.829,.559],[2.5,1,0]];
// (u, v) is where the shader's corner lies in the wind frame, in metres, after
// the foam has drifted. Give back what is left after whole repeats.
export function placeFoamLook(u,v){
  const part=n=>n-Math.floor(n);
  scales.forEach(([s,c,d],i)=>foamLook.foamOrigin.value[i].set(part(s*(c*u-d*v)),part(s*(d*u+c*v))));
}

export const foamLookGLSL=/* glsl */`
uniform sampler2D foamLace,foamBubbles;
uniform vec2 foamOrigin[3];
uniform vec3 trailFoam;
struct FoamPatch{
  float density;  // 0 none, .1 threads, .5 lace, 1 closed, above 1 piled up
  float bubbles;  // cloud of bubbles below the surface, 0..1
  float age;      // seconds since it was made, weighted by density
  float slick;    // 0..1 glassy propeller wash and eddies
  vec2 flow;      // metres per second relative to the water, wind frame
  vec2 at,dx,dy;  // position and its change per pixel, metres, wind frame
  float pixel;    // width of a pixel on the water, metres
};
struct Foam{
  float cover;    // share of the pixel that foam hides, 0..1
  float depth;    // thickness, 0 one layer of bubbles, 1 a raft that hides all
  vec3 albedo;    // linear reflectance of the foam alone
  vec2 slope;     // relief of the foam, added to the slope of the water
  float glow;     // 0..1 light of the bubble cloud under and between the foam
};
// The sum of two evenly spread numbers with weights 1-b and b, evened out.
float evenly(float x,float b){
  float a=1.-b;
  return x<b?x*x/(2.*a*b):x>a?1.-(1.-x)*(1.-x)/(2.*a*b):(x-.5*b)/a;
}
// A film breaks up into froth, lace and threads. Threshold pictures at two
// scales decide where it is still whole. Far away only the covered share is
// left, which must equal the density.
Foam foamSurface(FoamPatch p){
  float old=smoothstep(1.5,7.,p.age);
  vec2 q=p.at;
  const mat2 turn=mat2(.829,.559,-.559,.829);
  vec4 a=textureGrad(foamLace,q*.3125+foamOrigin[0],p.dx*.3125,p.dy*.3125);
  vec4 b=textureGrad(foamLace,turn*q*.1127+foamOrigin[1],turn*p.dx*.1127,turn*p.dy*.1127);
  float hold=evenly(mix(mix(a.r,a.g,old),mix(b.r,b.g,old),.36),.36);
  // The user can smear the pattern (0) or tear it harder (2).
  hold=clamp(.5+(hold-.5)*trailFoam.z,0.,1.);
  float blur=smoothstep(-7.,-1.6,log2(p.pixel)),over=p.density-hold;
  // The raft is a hand thick in the middle and one bubble at the rim. The rim
  // lets the water through, that is what keeps real foam from looking cut out.
  float width=mix(.16,.5,blur);
  Foam f;
  f.cover=clamp(over/(2.*width)+.5,0.,1.);
  f.cover=mix(f.cover*f.cover*(1.6-.6*f.cover),f.cover,blur);
  float lumps=mix(.5,.62*a.b+.38*b.b,1.-blur),shine=.5;
  f.depth=clamp(.10+.95*max(0.,over)+.75*(lumps-.5)+.25*p.density,0.,1.);
  f.slope=vec2(0.);
  if(p.pixel<.06&&f.cover>0.){
    // Shade the lumps of the raft by their own slope.
    float k=1.-smoothstep(.008,.06,p.pixel),h=max(.012,p.pixel);
    float x=textureGrad(foamLace,(q+vec2(h,0.))*.3125+foamOrigin[0],p.dx*.3125,p.dy*.3125).b;
    float y=textureGrad(foamLace,(q+vec2(0.,h))*.3125+foamOrigin[0],p.dx*.3125,p.dy*.3125).b;
    f.slope=k*clamp(vec2(x,y)-a.b,-.5,.5)*(.022/h);
  }
  float close=1.-smoothstep(.0012,.0075,p.pixel);
  if(close>0.&&f.cover>0.){
    vec4 c=textureGrad(foamBubbles,q*2.5+foamOrigin[2],p.dx*2.5,p.dy*2.5);
    // Thin foam is a single layer of bubbles with water between them.
    f.cover=mix(f.cover,clamp((f.cover*1.15-c.r)*4.+.5,0.,1.),close*(1.-smoothstep(.45,.95,f.cover)));
    f.slope+=close*(c.gb*2.-1.);
    shine=mix(.5,c.a,close);
  }
  f.albedo=mix(vec3(.30,.35,.36),vec3(.80,.82,.82),f.depth)*(.82+.36*shine);
  f.glow=clamp(1.-(1.-p.bubbles)*(1.-.55*min(1.,p.density)*exp(-.5*p.age)),0.,1.);
  return f;
}
`;
