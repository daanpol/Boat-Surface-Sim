import {paintIslands,decodeIsland} from './atoll.js';
import {DataTexture,DataUtils,RepeatWrapping,ClampToEdgeWrapping,LinearMipmapLinearFilter,LinearFilter,MathUtils,
  RGFormat,RGBAFormat,HalfFloatType} from 'three';

// Bank relief and the island shelf occupy separate channels of the same
// tile. Rendering, contact and wave propagation sample identical data.
const size=512, span=512, relief=13, mask=size-1;
let field;
function terrain(){
  if(field)return field;
  const h=new Float32Array(size*size),rgba=new Uint8ClampedArray(h.length*4);
  const index=(x,z)=>(z&mask)*size+(x&mask);
  const {sin,cos,PI}=Math,{smoothstep,clamp}=MathUtils;
  // Warp a family of sand spits along the tidal stream. Broader meanders
  // cut through the spits, forming deep reaches and isolated shoals.
  for(let j=0,k=0;j<size;j++)for(let i=0;i<size;i++,k++){
    const u=i*2*PI/size,v=j*2*PI/size;
    const a=5*u+4*v,b=3*u-4*v;
    const bend=.89*sin(b)+.46*sin(2*b+a)+.18*sin(4*b-2*a);
    const across=a+bend+.30*sin(2*u+v)-.72;
    const swash=1.-cos(across);
    const inlet=.5+.5*cos(3*u-3*v+.7*sin(2*u+4*v)+1.85);
    const pocket=.5+.5*sin(2*a+.65*sin(4*u-8*v)+1.42*sin(b)+2.23);
    const bar=.5+.5*sin(5*across+2.03*sin(b)+.74*sin(3*b)+.4);
    const main=smoothstep(swash+.69*inlet-.18+.32*(pocket-.5),.02,2.1);
    const fine=.51*cos(9*across+b)+.32*sin(13*a-5*b+3*bend)+.17*cos(21*a+3*b);
    const d=.77*main+.105*pocket+.074*bar+(.10*inlet-.082)+.016*fine;
    h[k]=relief*clamp(d,0,1);
  }
  // Limit channel slopes so that a normally refracted ray has a single
  // crossing. Sweeping in both directions also carries the limit over
  // the periodic seam. Preserve the shoal tops and smooth the flanks.
  for(const sign of [1,-1,1,-1]){
    for(let j=0;j<size;j++)for(let i=0;i<size;i++){
      const x=i*sign,z=j*sign,k=index(x,z);
      h[k]=Math.min(h[k],
        .54+Math.min(h[index(x-sign,z)],h[index(x,z-sign)]),
        .76+Math.min(h[index(x-sign,z-sign)],h[index(x+sign,z-sign)]));
    }
  }
  const blurred=h.slice();
  for(let j=0,k=0;j<size;j++)for(let i=0;i<size;i++,k++){
    h[k]=.5*blurred[k]+.125*(blurred[index(i+1,j)]+blurred[index(i-1,j)]
                              +blurred[index(i,j+1)]+blurred[index(i,j-1)]);
  }
  for(let j=0,k=0;j<size;j++)for(let i=0;i<size;i++,k++){
    rgba[k*4]=Math.round(255*h[k]/relief);
    rgba[k*4+1]=128+64*(h[index(i+1,j)]-h[index(i-1,j)]);
    rgba[k*4+2]=128+64*(h[index(i,j+1)]-h[index(i,j-1)]);
  }
  paintIslands(rgba,size);
  return field=new Uint8Array(rgba.buffer);
}
export function bankTexture(){
  const map=new DataTexture(terrain(),size,size);
  map.wrapS=map.wrapT=RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=LinearMipmapLinearFilter;
  map.magFilter=LinearFilter;
  map.needsUpdate=true;
  return map;
}

// Sample the same texel centres and bilinear depth as the GPU to keep
// a free-moving camera above the bank, including across a tile boundary.
function bilinear(x,z,channel){
  const map=terrain(),i=Math.floor(x),j=Math.floor(z);
  const a=(i&mask)*4,b=((i+1)&mask)*4;
  const c=(j&mask)*size*4+channel,d=((j+1)&mask)*size*4+channel;
  const tx=x-i,tz=z-j;
  return (1-tz)*((1-tx)*map[a+c]+tx*map[b+c])+tz*((1-tx)*map[a+d]+tx*map[b+d]);
}
export function islandHeight(x,z){
  return decodeIsland(bilinear(x,z,3));
}
export function bankElevation(x,z,depth,islands=false){
  const sand=-depth-relief/255*bilinear(x,z,0);
  return islands?Math.max(sand,islandHeight(x,z)):sand;
}

// A surveyed bed for one square of the world, plain data so that the wake worker
// can hold a copy: {size, span, x, z, heights, shelter}. Heights are metres above
// mean water level on texel centres, x east, z south. shelter is the share of
// the incoming sea that reaches a place, 255 for all of it. Outside the square
// the edge values continue.
function readBed(field,{size:n,span:side,x,z},px,pz){
  const u=MathUtils.clamp(((px-x)/side+.5)*n-.5,0,n-1),v=MathUtils.clamp(((pz-z)/side+.5)*n-.5,0,n-1);
  const i=Math.min(n-2,Math.floor(u)),j=Math.min(n-2,Math.floor(v)),k=j*n+i,a=u-i,b=v-j;
  return (1-b)*((1-a)*field[k]+a*field[k+1])+b*((1-a)*field[k+n]+a*field[k+n+1]);
}
export const bedElevation=(bed,x,z)=>readBed(bed.heights,bed,x,z);
export const bedShelter=(bed,x,z)=>bed.shelter?readBed(bed.shelter,bed,x,z)/255:1;
// Mean water depth over a few hundred metres, as a small bed of its own. Long
// waves feel the region, not each hole they pass. Dry ground does not count.
export function regionalDepth(bed,reach=350){
  const {size:n,span:side,x,z,heights}=bed,size=Math.max(2,Math.min(n,Math.round(2*side/reach)));
  const sum=new Float64Array(size*size),count=new Float64Array(size*size);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const h=heights[j*n+i];
    if(h>-.5)continue;
    const k=Math.floor(j*size/n)*size+Math.floor(i*size/n);
    sum[k]-=h;count[k]++;
  }
  const depth=new Float32Array(size*size),clip=v=>Math.max(0,Math.min(size-1,v));
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    let s=0,c=0;
    for(let b=-1;b<=1;b++)for(let a=-1;a<=1;a++){const k=clip(j+b)*size+clip(i+a);s+=sum[k];c+=count[k]}
    depth[j*size+i]=c?s/c:1;
  }
  return {size,span:side,x,z,heights:depth};
}
// Pale marl of the Florida flats. A place can bring its own, black muck for one.
export const mudColour=[.33,.29,.20];
export function bedTexture(bed){
  const {size:n,span:side,x,z,heights,shelter,weed}=bed;
  if(!Number.isInteger(n)||n<2||heights?.length!==n*n||!(side>0)||![x,z].every(Number.isFinite)||
     (shelter&&shelter.length!==n*n)||(weed&&weed.length!==n*n))throw Error('Invalid sea bed.');
  // Height, share of the open sea, and for a swamp the skin of floating weed.
  const parts=weed?4:2,data=new Uint16Array(parts*n*n),half=DataUtils.toHalfFloat;
  for(let i=0;i<n*n;i++){
    data[parts*i]=half(MathUtils.clamp(heights[i],-500,500));
    data[parts*i+1]=half(shelter?shelter[i]/255:1);
    if(weed)data[parts*i+2]=half(weed[i]/255);
  }
  const map=new DataTexture(data,n,n,weed?RGBAFormat:RGFormat,HalfFloatType);
  map.name='Sea bed';
  map.wrapS=map.wrapT=ClampToEdgeWrapping;
  map.minFilter=LinearMipmapLinearFilter;map.magFilter=LinearFilter;map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

// One sampler serves both beds. bedRect.z is zero for the repeating islands.
export const bedGLSL=/* glsl */`
uniform sampler2D bedMap;
uniform vec4 bedRect;
uniform float shallows,bankDepth;
uniform bool islandsOn;
vec4 bedTexel(vec2 p,float lod){
  return textureLod(bedMap,bedRect.z>0.?(p-bedRect.xy)*bedRect.z+.5:(p+.5)/${span}.,lod);
}
float islandY(float a){
  float b=a*255.;
  return b<80.?b*.25-24.:(b-80.)*.0625-4.;
}
float bedLevel(vec4 t){
  if(bedRect.z>0.)return t.r;
  float y=-bankDepth-${relief}.*t.r;
  return islandsOn?max(y,islandY(t.a)):y;
}
float bedY(vec2 p){return bedLevel(bedTexel(p,0.));}
// Mean level under a patch of the given width.
float bedAt(vec2 p,float width){
  float cell=bedRect.z>0.?1./(bedRect.z*bedRect.w):1.;
  return bedLevel(bedTexel(p,max(0.,log2(width/cell))));
}
float seaShare(vec2 p){return shallows>0.&&bedRect.z>0.?bedTexel(p,0.).g:1.;}
// The demo islands end at 560 m. Ease into open water beyond, or their
// repeated bed would flatten waves where nobody can see a shore.
float seaDepth(vec2 p,float range){
  if(shallows==0.)return 1.e6;
  return -bedY(p)+(bedRect.z>0.?0.:60.*smoothstep(560.,820.,range));
}
`;

export const bankGLSL=/* glsl */`
uniform sampler2D hullMask,bedKind;
uniform vec4 hullRect;
uniform float lensActivity,causticGain;
uniform vec3 bedMud;
uniform vec3 seaAbsorb,seaScatter,seaBody,inshoreAbsorb,inshoreScatter,inshoreBody;
${bedGLSL}
// The water at the place in hand. pickWater() has to run before the rest.
vec3 dimming,upward;
void pickWater(vec2 p){
  float open=seaShare(p);
  dimming=mix(inshoreAbsorb+inshoreScatter,seaAbsorb+seaScatter,open);
  upward=mix(inshoreBody,seaBody,open);
}
vec3 bedNormal(vec2 p,float width){
  float h=bedRect.z>0.?max(1.,.5*width):max(.5,.5*width);
  if(width>2.5)return vec3(0.,1.,0.);
  return normalize(vec3(bedY(p-vec2(h,0.))-bedY(p+vec2(h,0.)),2.*h,bedY(p-vec2(0.,h))-bedY(p+vec2(0.,h))));
}
vec3 sunInWater(){
  return -refract(-keyDir,vec3(0.,1.,0.),1./waterIOR);
}
// Follow a ray to the bed. From above, a few corrections of the straight
// distance are enough, the bed is flat compared with the ray. An oblique view
// from under the surface can cross a channel wall first, so march there.
float traceBed(vec3 start,vec3 ray,float limit,float width){
  // From far away one pixel holds more bed than any detour of the ray.
  if(width>2.5)return clamp((start.y-bedAt(start.xz,width))/max(.05,-ray.y),0.,limit);
  if(ray.y<-.30){
    float d=clamp((start.y-bedY(start.xz))/-ray.y,0.,limit);
    for(int i=0;i<3;i++)d=clamp(mix(d,(start.y-bedY(start.xz+ray.xz*d))/-ray.y,.85),0.,limit);
    return d;
  }
  float d=0.,gap=start.y-bedY(start.xz);
  for(int j=0;j<26;j++){
    float prev=d;
    // Bound the change in clearance by the vertical descent plus the
    // maximum slope along the horizontal projection of this ray.
    d=min(limit,d+max(.18,gap/max(.01,.66*length(ray.xz)-ray.y)));
    vec3 loc=start+ray*d;
    gap=loc.y-bedY(loc.xz);
    if(gap<=0.){
      for(int k=0;k<6;k++){
        float mid=.5*(prev+d);
        vec3 at=start+ray*mid;
        if(at.y<bedY(at.xz))d=mid;else prev=mid;
      }
      return .5*(prev+d);
    }
    if(d>=limit)break;
  }
  return limit;
}

// Waves are lenses. Follow the refracted sun back to the place where it entered
// and take the curvature of the real ripples there: a crest gathers the light at
// some depth, a trough spreads it. Deeper down the wide sun and the haze of the
// water blur the net of lines until nothing is left.
vec2 lensSlope(vec2 p,vec2 lod){
  mat2 a=turnAway(bandTurn.y),b=turnAway(bandTurn.z);
  return bandGain.y*textureLod(seaWaves,vec3(a*p*bandSpan.y+bandOrigin[1],1.),lod.x).xy*a
        +bandGain.z*textureLod(seaWaves,vec3(b*p*bandSpan.z+bandOrigin[2],2.),lod.y).xy*b;
}
float focusedLight(vec2 entry,float path,float footprint){
  float gain=causticGain*(1.-smoothstep(.05,.22,footprint))*exp(-.05*path)*smoothstep(.02,.4,path);
  if(gain<.01)return 1.;
  vec2 target=toWind(entry-anchor),q=target;
  float blur=max(footprint,.03*path)+.010,bend=.25*path;
  vec2 lod=max(vec2(0.),log2(blur*float(textureSize(seaWaves,0).x)*bandSpan.yz));
  // The ray that ends here came in where its own bend leads to this spot.
  for(int i=0;i<2;i++)q=mix(q,target+bend*lensSlope(q,lod),.8);
  vec2 s=lensSlope(q,lod);
  float h=1.3*blur;
  vec2 x=vec2(1.,0.)-bend*(lensSlope(q+vec2(h,0.),lod)-s)/h;
  vec2 y=vec2(0.,1.)-bend*(lensSlope(q+vec2(0.,h),lod)-s)/h;
  return mix(1.,min(5.,1./(abs(x.x*y.y-x.y*y.x)+.09)),min(1.,.8*gain));
}
// Project the current waterline silhouette onto the banks along the
// refracted sun. Widen the penumbra as the sand falls away.
float hullSun(vec2 entry,float path){
  vec2 uv=(entry-hullRect.xy)*hullRect.z+.5;
  if(hullRect.z<=0.||max(abs(uv.x-.5),abs(uv.y-.5))>.56)return 1.;
  vec2 r=vec2(min(.05,(.035+.048*path)*hullRect.z),0.);
  float cover=textureLod(hullMask,uv,0.).x*2.;
  cover+=textureLod(hullMask,uv+r,0.).x+textureLod(hullMask,uv-r,0.).x;
  cover+=textureLod(hullMask,uv+r.yx,0.).x+textureLod(hullMask,uv-r.yx,0.).x;
  return 1.-cover*.16;
}
// Share of sand, seagrass, rock and mud at a place. The survey knows them. The
// demo islands grow a reef where the noise says so.
vec4 bedCover(vec2 p,float footprint,vec4 bed,float depth){
  if(bedRect.z>0.){
    vec2 uv=(p-bedRect.xy)*bedRect.z+.5;
    float lod=log2(max(1e-4,footprint*bedRect.z*float(textureSize(bedKind,0).x)));
    vec4 k=textureLod(bedKind,uv,max(0.,lod));
    // The survey saw every patch through waves and haze, which mixes
    // neighbours. Favour the stronger kind to undo a part of that.
    k*=sqrt(k);
    return k/max(.01,dot(k,vec4(1.)));
  }
  float level=max(0.,log2(footprint*14.));
  vec2 silt=textureLod(foamMap,mat2(.76,.65,-.65,.76)*p*.014,level).rb;
  float mottle=textureLod(foamMap,p*.052+.036*silt,level+1.).r;
  float habitat=dot(vec4(textureLod(foamMap,p*.0064,level).b,silt,mottle),vec4(.48,.22,.13,.17));
  float reef=smoothstep(.49,.65,habitat+.055*bed.r)*smoothstep(.013,.29,bed.r)*smoothstep(.7,3.8,depth);
  return vec4(1.-reef,.45*reef,.55*reef,0.);
}
// Radiance that leaves the bed, for an irradiance of the sun and of the sky just
// under the surface. Detail finer than a pixel fades into its mean.
vec3 bedRadiance(vec3 hit,float footprint,vec3 sunIn,vec3 skyIn){
  vec2 p=hit.xz;
  vec4 bed=bedTexel(p,0.);
  float depth=max(0.,-hit.y),level=max(0.,log2(footprint*14.));
  vec4 cover=bedCover(p,footprint,bed,depth);
  vec4 coarse=textureLod(foamMap,mat2(.76,.65,-.65,.76)*p*.021,level-1.);
  // From the air the short repeats would show as a grid. Go to their mean.
  float high=9.*smoothstep(.05,.30,footprint);
  vec4 fine=textureLod(foamMap,mat2(.39,.92,-.92,.39)*p*.19+.05*coarse.rb,level+2.2+high);
  vec4 grain=textureLod(foamMap,p.yx*1.31+.07*fine.rb,level+5.+high);
  // Sand ripples run across the stream, about a hand apart. Longer ones
  // cross the open flats.
  float bend=2.6*coarse.r+3.4*coarse.b;
  float phase=dot(p,vec2(31.,-19.))+7.*bend+1.1*fine.r,swell=dot(p,vec2(2.2,-3.7))+3.*bend;
  float sharp=1.-smoothstep(.02,.09,footprint),wide=1.-smoothstep(.25,1.1,footprint);
  float ripple=sharp*(sin(phase)+.3*sin(2.*phase))*.5*smoothstep(.35,.6,coarse.b)+.5*wide*sin(swell);
  vec3 sand=vec3(.60,.53,.39)*(1.+.10*ripple+.22*(coarse.r-.5)+.16*(fine.b-.5)+.20*(grain.r-.5));
  // Grass stands in clumps with bright sand holes between them.
  float clump=.55*fine.r+.45*grain.b,hole=smoothstep(.60,.72,fine.b+.3*(coarse.b-.5));
  vec3 grass=mix(vec3(.035,.055,.022)*(.35+1.3*clump),vec3(.46,.41,.30),.5*hole*sharp);
  vec3 rock=vec3(.20,.165,.10)*(.30+.9*fine.r+.5*grain.r)*(1.-.45*smoothstep(.58,.75,grain.b));
  vec3 mud=bedMud*(.80+.40*coarse.r);
  // Real borders are ragged, not blended.
  vec4 edge=cover*(.6+.8*vec4(1.-clump,clump,fine.b,.5));
  edge=mix(cover,edge*edge/max(1e-4,dot(edge*edge,vec4(1.))),1.-smoothstep(.3,2.,footprint));
  vec3 albedo=edge.x*sand+edge.y*grass+edge.z*rock+edge.w*mud;
  vec3 L=sunInWater(),n=bedNormal(p,footprint);
  n=normalize(n+sharp*edge.x*.10*cos(phase)*vec3(31.,0.,-19.)/36.4);
  float sunPath=depth/max(.2,L.y),mu=max(0.,dot(n,L))/max(.2,L.y);
  vec2 lens=p+L.xz*sunPath;
  vec3 light=skyIn*exp(-1.2*dimming*depth);
  float direct=hullSun(lens,sunPath)*mu;
  if(direct>.001)light+=sunIn*exp(-dimming*sunPath)*direct*focusedLight(lens,sunPath,footprint/max(.35,mu));
  return albedo*light*.31831;
}
`;
