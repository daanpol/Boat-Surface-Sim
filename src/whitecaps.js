import * as T from 'three';
import {hasAsset,assetTexture} from './assets.js';
import {screenMaterial} from './gpu-water.js';
import {swellFieldGLSL} from './swell-field.js';
import {windFrameGLSL} from './water-surface.js';
import {bedGLSL} from './sandbanks.js';

// Share of the sea that is white. Monahan and O'Muircheartaigh 1980.
export const whiteShare=wind=>Math.min(.5,3.84e-6*Math.max(0,wind)**3.41);
// How many standard deviations a normal variable exceeds with probability p.
// Abramowitz and Stegun 26.2.23.
export function tailPoint(p){
  if(p>.5)return -tailPoint(1-p);
  const t=Math.sqrt(-2*Math.log(Math.max(p,1e-12)));
  return t-(2.515517+.802853*t+.010328*t*t)/(1+1.432788*t+.189269*t*t+.001308*t*t*t);
}
// Water breaks where the waves squeeze it hardest. The limit follows from the
// known spread of the squeeze, so that the right share of the sea breaks: a
// crest stays white for a while, about one part in six is breaking right now.
export function breakingLimit({wind,spread,strength=1,threshold=1}){
  const share=whiteShare(wind)*strength/2.2;
  return share>1e-9?spread*Math.max(.8,tailPoint(share)+.8*(threshold-1)):1e3;
}

// Foam that lies on the water. Nested squares around the eye hold its density
// and its age. They drift with the wind but keep whole texels, so a thread of
// foam never blurs. New foam appears where a crest breaks and stays behind it.
export const foamLayers=2;
// Repeats per metre and turn of the three pictures that draw the foam.
const laceScales=[[.3125,1,0],[.1127,.829,.559],[2.5,1,0]];
const side0=192,step=4;
const fragment=/* glsl */`
in vec2 uv0;
out highp vec4 foam;
uniform highp sampler2DArray previous;
uniform int layer;
uniform vec2 centre,moved;
uniform float side,texel,elapsed,life,limit,spread,foamHeight;
uniform vec2 anchor;
${swellFieldGLSL}
${windFrameGLSL}
${bedGLSL}
void main(){
  ivec2 from=ivec2(gl_FragCoord.xy)+ivec2(moved),size=textureSize(previous,0).xy;
  vec2 old=vec2(0.);
  if(elapsed>=0.){
    if(all(greaterThanEqual(from,ivec2(0)))&&all(lessThan(from,size)))old=texelFetch(previous,ivec3(from,layer),0).rg;
    else if(layer<${foamLayers-1}){
      // Water that just came into view was in the next square all along.
      vec2 uv=(vec2(from)+.5)/vec2(size);
      old=textureLod(previous,vec3((uv-.5)*${(1/step).toFixed(3)}+.5,float(layer+1)),0.).rg;
    }
  }
  vec2 p=centre+(uv0-.5)*side,q=toWind(p),dx=vec2(texel,0.),dy=vec2(0.,texel);
  vec4 w=swellAt(p,dx,dy);
  float share=seaShare(p+anchor);
  float squeeze=share*w.z,lift=share*w.w;
  for(int i=0;i<2;i++){
    vec4 t=waveTile(i,q,dx,dy,bandTurn[i],bandOrigin[i]);
    if(crossRipples>0.){
      float k=.8*crossRipples;
      t=(t+k*waveTile(i,q,dx,dy,bandTurn[i]+crossTurn,bandOrigin[i+4]))*inversesqrt(1.+k*k);
    }
    squeeze+=bandGain[i]*t.w;lift+=bandGain[i]*t.b;
  }
  float gate=foamHeight<=0.?1.:smoothstep(foamHeight,foamHeight+clamp(.17*foamHeight,.045,.3),lift);
  float fresh=gate*smoothstep(0.,.35*spread,squeeze-limit);
  // Thick foam collapses fast, the last threads hang on.
  float pace=mix(2.2,.55,smoothstep(.12,.75,old.x));
  float kept=elapsed>0.?old.x*exp(-elapsed/(life*pace)):old.x;
  float density=max(kept,fresh);
  float age=fresh>kept?0.:old.y+max(0.,elapsed);
  if(density<.004){density=0.;age=0.;}
  foam=vec4(density,min(age,60.),0.,1.);
}`;

export class FoamField{
  constructor(shared,size=1024){
    this.size=size;this.last=undefined;
    const target=()=>new T.WebGLArrayRenderTarget(size,size,foamLayers,{type:T.HalfFloatType,format:T.RGFormat,
      minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:true,depthBuffer:false,anisotropy:8});
    this.read=target();this.write=target();
    const U=value=>({value}),pairs=()=>Array.from({length:foamLayers},()=>new T.Vector2());
    this.centres=pairs();this.drift=new T.Vector2();
    this.uniforms={foamField:U(this.read.texture),foamCentre:U(pairs()),foamReady:U(0),
      foamOrigin:U(Array.from({length:3},()=>new T.Vector2())),
      breakLimit:U(1e3),breakSpread:U(1),foamLace:U(null),foamBubbles:U(null)};
    const own={previous:U(null),layer:U(0),centre:U(new T.Vector2()),moved:U(new T.Vector2()),side:U(1),texel:U(1),
      elapsed:U(0),life:U(1),limit:U(1),spread:U(1),foamHeight:shared.foamHeight};
    // Every other uniform already belongs to the sea.
    this.material=screenMaterial('Whitecap foam',fragment,{...shared,...own});
    this.load();
  }
  async load(){
    if(!hasAsset('water/lace.webp'))return;
    try{
      const [lace,bubbles]=await Promise.all(['lace','bubbles'].map(n=>assetTexture('water/'+n+'.webp',{anisotropy:16})));
      this.uniforms.foamLace.value=lace;this.uniforms.foamBubbles.value=bubbles;
    }catch(error){console.error('Foam textures',error)}
  }
  reset(){this.last=undefined;this.drift.set(0,0)}

  // One step. Runs when the waves have moved or the eye has left its texel.
  update(passes,sea,eye,time){
    const s=sea.conditions,u=this.material.uniforms,field=this.uniforms;
    const dt=this.last===undefined?-1:time-this.last,jump=!(dt>=0&&dt<2);
    if(jump)this.drift.set(0,0);
    else this.drift.addScaledVector(sea.uniforms.windDir.value,dt*s.wind*.016*s.crestDrift);
    const next=[];
    let moved=jump||dt>0;
    for(let i=0,side=side0;i<foamLayers;i++,side*=step){
      const t=side/this.size,x=Math.round((eye.x-this.drift.x)/t)*t,z=Math.round((eye.z-this.drift.y)/t)*t;
      next.push([side,t,x,z]);
      moved||=Math.hypot(x-this.centres[i].x,z-this.centres[i].y)>.06*side;
    }
    if(!moved)return;
    const a=sea.uniforms.anchor.value;
    u.life.value=s.crestLife;
    passes.batch(()=>{
      next.forEach(([side,t,x,z],i)=>{
        const c=this.centres[i];
        u.previous.value=this.read.texture;u.layer.value=i;u.side.value=side;u.texel.value=t;
        u.moved.value.set(Math.round((x-c.x)/t),Math.round((z-c.y)/t));
        c.set(x,z);
        u.centre.value.set(x+this.drift.x-a.x,z+this.drift.y-a.y);
        u.elapsed.value=jump?-1:dt;
        // A coarse square sees less of the squeeze. Lower the bar by the same
        // share, then as much of the sea breaks there.
        const seen=sea.squeezeSeen(t);
        u.limit.value=field.breakLimit.value*seen;u.spread.value=field.breakSpread.value*seen;
        this.write.texture.generateMipmaps=i===foamLayers-1||!this.allocated;
        passes.draw(this.material,this.write,i);
      });
      this.write.texture.generateMipmaps=true;
    });
    [this.read,this.write]=[this.write,this.read];
    field.foamField.value=this.read.texture;field.foamReady.value=1;
    this.last=time;
  }
  // The shader reads the squares and the lace relative to its own corner near
  // the eye. Both drift with the foam.
  place(anchor,wind){
    this.centres.forEach((c,i)=>this.uniforms.foamCentre.value[i].set(c.x+this.drift.x-anchor.x,c.y+this.drift.y-anchor.y));
    const x=anchor.x-this.drift.x,z=anchor.y-this.drift.y,u=x*wind.x+z*wind.y,v=wind.x*z-wind.y*x;
    const part=n=>n-Math.floor(n);
    laceScales.forEach(([scale,cos,sin],i)=>this.uniforms.foamOrigin.value[i]
      .set(part(scale*(cos*u-sin*v)),part(scale*(sin*u+cos*v))));
  }
  dispose(){
    this.read.dispose();this.write.dispose();this.material.dispose();
    this.uniforms.foamLace.value?.dispose();this.uniforms.foamBubbles.value?.dispose();
  }
}

export const foamGLSL=/* glsl */`
uniform highp sampler2DArray foamField;
uniform vec2 foamCentre[${foamLayers}],foamOrigin[3];
uniform float foamReady,breakLimit,breakSpread;
uniform vec3 trailFoam;
uniform sampler2D foamLace,foamBubbles;
// Density and age of the whitecap foam at a place. 'inside' tells how far the
// stored squares are to be trusted.
vec3 foamAt(vec2 p,vec2 dx,vec2 dy){
  if(foamReady==0.)return vec3(0.);
  vec2 d=abs(p-foamCentre[0]);
  float level=.5*log2(max(.001,max(d.x,d.y)/${(.44*side0).toFixed(1)}));
  int i=int(clamp(ceil(level),0.,${foamLayers-1}.));
  float k=1./(${side0}.*exp2(2.*float(i)));
  vec2 f=textureGrad(foamField,vec3((p-foamCentre[i])*k+.5,float(i)),dx*k,dy*k).rg;
  float edge=i==${foamLayers-1}?0.:smoothstep(.75,1.,level-float(i)+1.);
  if(edge>0.){
    k*=.25;
    f=mix(f,textureGrad(foamField,vec3((p-foamCentre[i+1])*k+.5,float(i+1)),dx*k,dy*k).rg,edge);
  }
  return vec3(f,1.-smoothstep(.62,.98,level-${foamLayers-1}.+1.));
}
// The sum of two evenly spread numbers with weights 1-b and b, evened out.
float evenly(float x,float b){
  float a=1.-b;
  return x<b?x*x/(2.*a*b):x>a?1.-(1.-x)*(1.-x)/(2.*a*b):(x-.5*b)/a;
}
struct Foam{float cover,depth,shine;vec2 slope;};
// A film of the given density breaks up into froth, lace and threads. Threshold
// pictures at two scales decide where it is still whole. q is in metres, x
// downwind, 'pixel' its footprint. Far away only the covered share is left.
Foam foamFilm(float density,float age,vec2 q,vec2 dx,vec2 dy,float pixel){
  float old=smoothstep(1.5,7.,age);
  vec4 a=textureGrad(foamLace,q*.3125+foamOrigin[0],dx*.3125,dy*.3125);
  const mat2 turn=mat2(.829,.559,-.559,.829);
  vec2 q2=turn*q*.1127+foamOrigin[1];
  vec4 b=textureGrad(foamLace,q2,turn*dx*.1127,turn*dy*.1127);
  float hold=evenly(mix(mix(a.r,a.g,old),mix(b.r,b.g,old),.36),.36);
  // The user can smear the pattern (0) or tear it harder (2).
  hold=clamp(.5+(hold-.5)*trailFoam.z,0.,1.);
  float blur=smoothstep(-7.,-1.6,log2(pixel)),width=max(.045,.5*blur);
  float over=density-hold;
  Foam f;
  f.cover=clamp(over/(2.*width)+.5,0.,1.);
  f.depth=clamp(.30+1.3*over+.35*(a.b-.5)*(1.-blur),0.,1.);
  f.shine=.5;f.slope=vec2(0.);
  float close=1.-smoothstep(.0012,.0075,pixel);
  if(close>0.&&f.cover>0.){
    vec4 c=textureGrad(foamBubbles,q*2.5+foamOrigin[2],dx*2.5,dy*2.5);
    // Thin foam is a single layer of bubbles with water between them.
    f.cover=mix(f.cover,clamp((f.cover*1.15-c.r)*6.+.5,0.,1.),close*(1.-smoothstep(.45,.95,f.cover)));
    f.slope=close*(c.gb*2.-1.);
    f.shine=mix(.5,c.a,close);
  }
  return f;
}
`;
