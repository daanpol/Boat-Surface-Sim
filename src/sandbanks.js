import {paintIslands,decodeIsland} from './atoll.js';
import {DataTexture,RepeatWrapping,LinearMipmapLinearFilter,LinearFilter,MathUtils} from 'three';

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

export const bedGLSL=/* glsl */`
vec2 bedUV(vec2 p){return (p+.5)/${span}.;}
float islandY(float a){
  float b=a*255.;
  return b<80.?b*.25-24.:(b-80.)*.0625-4.;
}
float fieldY(vec4 t){
  float y=-bankDepth-${relief}.*t.r;
  return islandsOn?max(y,islandY(t.a)):y;
}
float bedY(vec2 p){return fieldY(textureLod(bankMap,bedUV(p),0.));}
`;
export const bankGLSL=/* glsl */`
uniform sampler2D bankMap,hullMask;
uniform vec4 hullRect;
uniform float lensActivity,causticGain;
uniform float waterIOR,bankDepth,shallows;
uniform bool islandsOn;
uniform vec3 extinction;
${bedGLSL}
vec2 depthGradient(vec2 p,vec4 bed){
  if(islandsOn && islandY(bed.a)>-bankDepth-${relief}.*bed.r){
    vec2 h=vec2(.5,0.);
    return vec2(bedY(p-h)-bedY(p+h),bedY(p-h.yx)-bedY(p+h.yx));
  }
  return (bed.gb*255.-128.)/128.;
}
// Dielectric Fresnel reflectance for unpolarised light. eta is the
// incident index divided by the destination index, in either direction.
float waterReflectance(float mu,float eta){
  mu=clamp(mu,0.,1.);
  float t2=1.-eta*eta*(1.-mu*mu);
  if(t2<=0.)return 1.;
  float t=sqrt(t2);
  float s=(eta*mu-t)/(eta*mu+t);
  float p=(mu-eta*t)/(mu+eta*t);
  return .5*(s*s+p*p);
}
vec3 sunInWater(){
  return -refract(-keyDir,vec3(0.,1.,0.),1./waterIOR);
}
// Fast Newton intersection on steep downward rays from the air. Oblique
// views under the surface can cross a channel wall before reaching the
// nominal bottom. Search for the first crossing and refine the bracket.
float traceBank(vec3 start,vec3 ray,float limit){
  if(!islandsOn && start.y+bankDepth>0. && ray.y>=-.0001)return limit;
  if(ray.y<-.54){
    float d=max(.0,(start.y-bedY(start.xz))/-ray.y);
    for(int i=0;i<4;i++){
      vec3 p=start+ray*d;
      vec4 b=textureLod(bankMap,bedUV(p.xz),0.);
      float gap=p.y-fieldY(b);
      vec2 grad=depthGradient(p.xz,b);
      d=clamp(d+gap/max(.31,-ray.y-dot(grad,ray.xz)),0.,limit);
    }
    return min(d,limit);
  }
  float d=0.;
  float gap=start.y-bedY(start.xz);
  for(int j=0;j<26;j++){
    float prev=d;
    // Bound the change in clearance by the vertical descent plus the
    // maximum slope along the horizontal projection of this ray.
    float closing=max(.01,.66*length(ray.xz)-ray.y);
    d=min(limit,d+max(.18,gap/closing));
    vec3 loc=start+ray*d;
    if(!islandsOn && loc.y>-bankDepth && ray.y>=0.)break;
    gap=loc.y-bedY(loc.xz);
    if(gap<=0.){
      for(int k=0;k<6;k++){
        float mid=.5*(prev+d);
        vec3 sampleAt=start+ray*mid;
        if(sampleAt.y<bedY(sampleAt.xz))d=mid;else prev=mid;
      }
      return .5*(prev+d);
    }
    if(d>=limit)break;
  }
  return limit;
}

// Follow the refracted sun to the entry point on the mean free surface.
// The world-space projection automatically bends over banks and shelves.
// Two differently oriented moving copies of the ray-density bake distort
// independently. Coarse mip levels approach unit irradiance without shimmer.
float focusedLight(vec2 entry,float sunPath,float footprint){
  float gain=causticGain*lensActivity*smoothstep(.06,1.18,sunPath)*exp(-.11*sunPath)
            *(1.-smoothstep(.09,.32,footprint));
  if(gain<.001)return 1.;
  vec2 q=mat2(.8,.6,-.6,.8)*entry;
  float level=max(0.,log2(max(.001,footprint)*28.44));
  vec2 flow=textureLod(foamMap,q*.039+vec2(-.008,.007)*time,level).rb-.53;
  vec2 drift=textureLod(foamMap,q.yx*.067+vec2(.019,-.012)*time,level+.25).br-.53;
  vec2 uv=q/9.+flow*.063+drift*.025+time*vec2(-.021,.009);
  vec2 uv2=mat2(.932,-.362,.362,.932)*q*.173+drift*.056-flow.yx*.068-time*vec2(.007,.027);
  // The lens tile occupies half the width of the shared foam map.
  float a=textureLod(foamMap,.5*uv,level).a;
  float b=textureLod(foamMap,.5*uv2,level+.64).a;
  float density=(255./32.)*mix(a,b,.38);
  // Only redistribute the direct beam. Both peaks and troughs are
  // attenuated by depth, cloud cover, hull shadow and the local normal.
  return max(.10,1.+.78*gain*(density-1.));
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
vec3 sandRadiance(vec3 hit,float footprint,float sunlit){
  vec2 p=hit.xz;
  vec4 bed=textureLod(bankMap,bedUV(p),max(.0,log2(footprint)));
  float level=max(0.,log2(footprint*14.));
  vec2 silt=textureLod(foamMap,mat2(.76,.65,-.65,.76)*p*.014,level).rb;
  vec4 mottle=textureLod(foamMap,p*.052+.036*silt,level+1.).rgba;
  vec2 detail=textureLod(foamMap,p*.217+mottle.rb*.058,level+2.8).rb;
  float habitat=dot(vec4(textureLod(foamMap,p*.0064,level).b,silt,mottle.r),vec4(.48,.22,.13,.17));
  float reef=smoothstep(.49,.65,habitat+.23*(detail.y-.5)+.055*bed.r);
  reef*=smoothstep(.013,.29,bed.r+.23*(mottle.b-.46))*smoothstep(.7,3.8,-hit.y);
  // Centimetre-scale sand ripples run across the tidal stream. Remove
  // them when their projected period would alias.
  vec2 grad=depthGradient(p,bed);
  vec3 normal=normalize(vec3(grad.x,1.,grad.y));
  float phase=dot(p,vec2(17.,-11.))+3.5*mottle.r+8.*silt.r+.72*detail.x;
  float ridge=(sin(phase)+.32*sin(2.*phase))*(1.-smoothstep(.028,.15,footprint));
  vec3 shell=vec3(1.,.876,.634)*(.86+.24*silt.r+.17*(mottle.b-.45)+.072*ridge);
  vec3 coral=vec3(.118,.17,.126)*(.28+1.27*detail.x+.36*mottle.r);
  vec3 sand=mix(shell,coral,reef);
  vec3 L=sunInWater();
  float sunPath=max(0.,-hit.y)/max(.2,L.y);
  vec2 lens=p+L.xz*sunPath;
  float direct=day*smoothstep(.01,.45,sun.y)*sunlit*hullSun(lens,sunPath);
  float mu=max(0.,dot(normal,L));
  float beam=mu*(1.-waterReflectance(keyDir.y,1./waterIOR));
  vec3 incident=vec3(.006,.011,.023)+day*vec3(.19,.254,.32)+flash*vec3(.44,.55,.72);
  if(direct*beam>.0001){
    float focus=focusedLight(lens,sunPath,footprint/max(.35,mu));
    incident+=direct*keyRGB*beam*focus;
  }
  return sand*incident*exp(-extinction*sunPath);
}
`;
