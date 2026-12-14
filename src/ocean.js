import {Weather,weatherSky} from './weather.js';
import {SkyRadiance,skyGLSL,solarTransmission} from './atmosphere.js';
import {SunMask,sunVisibility} from './sun-mask.js';
import {cloudLight} from './cloud-light.js';
import {colourTarget} from './cinema.js';
import * as THREE from 'three';
import {SpectralDetail} from './spectral.js';
import {foamTexture,CrestHistory} from './foam.js';
import {HullWaves} from './interaction.js';
import {WaterCutout} from './cutout.js';
import {waterFragment} from './water-light.js';
import {WaterColumn} from './submerged.js';

const TAU = Math.PI * 2;
const G = 9.80665;

// Linear interpolation of a periodic sine table keeps the inverse query
// inexpensive on dense imported hulls (max interpolation error < 8e-8).
const SINE = Float64Array.from({length:8193},(_,i)=>Math.sin(TAU*i/8192));
const { clamp, smoothstep, lerp } = THREE.MathUtils;

// Frequencies sample the peak and tail of the swell separately. Phase and
// directional offsets are held fixed when the user adjusts the sea state.
const BINS = [
  // frequency / peak, directional offset (deg), phase (turns), amplitude weight
  [0.755,  -8, .755, .20], [0.844,  18, .314, .40],
  [0.922, -17, .086, .68], [0.982,   5, .502, 1.0],
  [1.029, -10, .412, .86], [1.100,  31, .220, .66],
  [1.193,   9, .773, .54], [1.272, -31, .687, .46],
  [1.391,  41, .385, .35], [1.592, -11, .562, .30],
  [1.810, -46, .960, .23], [2.019,  22, .010, .19],
  [2.228, -21, .849, .15], [2.552,  52, .296, .12],
  [2.931, -54, .595, .09], [3.375,   6, .128, .06]
];

// A close grid samples the hull cut at 16 cm. Gradually widen the pitch
// into the distance. The vertex shader filters each wavelength as its
// projected grid spacing grows, removing spikes on the sea horizon.
const gridStep=.16;
function oceanPatch() {
  const N=288,half=N/2;
  const coords=new Float32Array(half+2);
  const pos=new Float32Array((N+1)*(N+1)*3);
  const idx=new Uint32Array(N*N*6);
  for(let i=1;i<coords.length;i++){
    const step=gridStep*Math.pow(1.072,clamp(i-65,0,50))*Math.pow(1.21,Math.max(0,i-115));
    coords[i]=coords[i-1]+step;
  }
  for(let z=0,j=0;z<=N;z++)for(let x=0;x<=N;x++){
    const a=z*(N+1)+x, b=a+N+1;
    const ix=Math.abs(x-half),iz=Math.abs(z-half),m=Math.max(ix,iz);
    pos[a*3]=Math.sign(x-half)*coords[ix];
    pos[a*3+1]=coords[m+1]-coords[m];
    pos[a*3+2]=Math.sign(z-half)*coords[iz];
    if(z<N&&x<N){
      idx[j++]=a;idx[j++]=b;idx[j++]=a+1;
      idx[j++]=a+1;idx[j++]=b;idx[j++]=b+1;
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  geo.setIndex(new THREE.BufferAttribute(idx,1));
  return geo;
}

// Periodic, band-limited normal detail. These are short capillary ripples
// for shading only. Store both slope channels and a noise channel in one tile.
function surfaceTexture() {
  const n=256, count=n*n, data=new Uint8Array(count*4);
  const c=new Float32Array(n), sx=new Float32Array(count), sz=new Float32Array(count);
  for(let i=0; i<n; i++) c[i]=Math.cos(TAU*i/n);
  let seed=710139;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0; i<128; i++) {
    const a=(rand()-.5)*2.65;
    const k=3.5*Math.exp(rand()*2.9);
    const dx=Math.round(k*Math.cos(a)), dz=Math.round(k*Math.sin(a));
    const offset=Math.floor(rand()*n);
    const ax=dx/k, az=dz/k;
    for(let z=0,j=0; z<n; z++) {
      let phase=offset+dz*z;
      for(let x=0; x<n; x++,j++,phase+=dx) {
        const h=c[phase&255];
        sx[j]+=ax*h; sz[j]+=az*h;
      }
    }
  }
  for(let i=0; i<count; i++) {
    data[i*4]=clamp(128+sx[i]*6.4,0,255);
    data[i*4+1]=clamp(128+sz[i]*6.4,0,255);
    data[i*4+2]=rand()*256;
    data[i*4+3]=255;
  }
  const t=new THREE.DataTexture(data,n,n,THREE.RGBAFormat);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipmapLinearFilter; t.magFilter=THREE.LinearFilter;
  t.needsUpdate=true;
  return t;
}

// A lightweight equirectangular lighting probe, prefiltered by Three.js.
function horizonProbe() {
  const w=256, h=128, data=new Uint16Array(w*h*4);
  const toHalf=THREE.DataUtils.toHalfFloat;
  for(let y=0,j=0; y<h; y++) {
    const el=Math.sin(((y+.5)/h-.5)*Math.PI);
    for(let x=0; x<w; x++) {
      const t=TAU*(x+.5)/w;
      const glint=22*Math.exp(-210*((el-.55)**2+1-Math.cos(t-.4)));
      const a=Math.exp(-Math.abs(el)*3.1), b=Math.exp(-Math.abs(el)*22);
      const rgb=el<0?[.025+.08*a,.095+.13*a,.13+.14*a]:[.16+.63*a,.36+.51*a,.65+.34*a];
      for(let k=0;k<3;k++) data[j++]=toHalf(rgb[k]+.3*b+glint);
      data[j++]=toHalf(1);
    }
  }
  const t=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.HalfFloatType);
  t.mapping=THREE.EquirectangularReflectionMapping;
  t.needsUpdate=true;
  return t;
}

const atmosphere = /* glsl */`
uniform vec3 sun, keyDir, keyRGB;
uniform float time, day, dusk, wind, night;
uniform vec2 windDir;
uniform bool inspectMode;
uniform sampler2D detailMap;
`+skyGLSL+cloudLight+sunVisibility+weatherSky;

const skyVertex = /* glsl */`
varying vec3 dir;
varying vec4 clip;
void main(){
  dir=position;
  clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=clip.xyww;
}
`;

const skyFragment = atmosphere + /* glsl */`
varying vec3 dir;
varying vec4 clip;


float cloudNoise(vec2 uv) { return texture2D(detailMap,uv*(1./256.)).b; }
float cloudBank(vec2 p) {
  const mat2 stepUV=mat2(1.76,-1.23,1.23,1.76);
  float density=.48*cloudNoise(p); p=stepUV*p+7.13;
  density+=.248*cloudNoise(p); p=stepUV*p+5.23;
  density+=.136*cloudNoise(p); p=stepUV*p+4.64;
  density+=.08*cloudNoise(p); p=stepUV*p+9.22;
  density+=.056*cloudNoise(p);
  return density;
}
void main() {
  vec3 ray=normalize(dir);
  vec3 c=skyColor(ray);
  if(inspectMode) {
    c=mix(vec3(.012,.036,.061),vec3(.001,.006,.02),smoothstep(-.05,.48,abs(ray.y)));
  } else {
    float sunDot=max(0.,dot(ray,sun));
    if(night>.001 && ray.y>0.) {
      vec2 uv=ray.xz/(1.+ray.y)*480.;
      vec2 cell=floor(uv);
      float seed=fract(sin(dot(mod(cell,1000.),vec2(12.9898,78.233)))*43758.5453);
      float star=smoothstep(.991,1.,seed)*(1.-smoothstep(.0,.32,length(fract(uv)-.5)));
      c+=night*smoothstep(.0,.22,ray.y)*star*.75;
      float moonDot=max(0.,dot(ray,keyDir));
      c+=night*(.057*pow(moonDot,250.)+.91*smoothstep(.99987,.999903,moonDot))*vec3(.79,.85,1.);
    }
    // Half-angle of the solar disc is about 0.27 degrees.
    float edge=max(.000001, .6*fwidth(sunDot));
    c+=solarBeam*(46.*smoothstep(.999989-edge,.999989+edge,sunDot)+.34*pow(sunDot,2200.));
    if(hasClouds && !clearSky) {
      c=withClouds(c,ray,.0);
    } else if (!clearSky && ray.y>.001) {
      vec2 uv=ray.xz*(2.5/(.065+ray.y))-time*windDir*wind*.0017;
      float f=cloudBank(uv);
      float a=smoothstep(.51,.68,f)*smoothstep(.008,.113,ray.y);
      vec3 cloud=mix(vec3(.019,.032,.069),vec3(.865,.923,.99),day);
      cloud=mix(cloud,vec3(.89,.37,.21)+vec3(.42,.2,.05)*sunDot,dusk*.8);
      cloud*=1.13-.42*smoothstep(.54,.77,f);
      c=mix(c,cloud,a*.75);
    }
    c=weatherLight(c,ray,0.);
  }
  gl_FragColor=vec4(c,0.);
  #include <colorspace_fragment>
}
`;

const oceanVertex = /* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
uniform vec4 harmonics[${BINS.length}];
uniform float chop;
uniform vec2 windDir;
uniform vec3 spectrumGain;
uniform vec4 hullZone;
uniform bool inspectMode;
uniform sampler2D swellMap, windMap;
uniform float mirrorLevel;
varying vec2 materialXZ;
varying vec4 resolvedSwell;
varying float waterSpeed;
varying float compression;
varying vec3 hullWave;
uniform sampler2D hostMap;
uniform vec4 hostRect;
uniform vec4 responseRect;
uniform sampler2D responseMap;
varying vec3 world, waveN;
varying vec4 reprojection, cameraClip;
uniform mat4 mirrorVP;
void main() {
  vec2 p=position.xz+modelMatrix[3].xz;
  materialXZ=p;
  float eta=0.;
  waterSpeed=0.;
  vec2 slope=vec2(0.), offset=vec2(0.);
  vec3 jac=vec3(1.,0.,1.);
  for(int i=0; i<${BINS.length}; i++) {
    vec4 k=harmonics[i];
    float theta=dot(p,k.xy)+k.w;
    float amplitude=k.z*(1.-smoothstep(.72,2.7,length(k.xy)*max(0.,position.y-.16)));
    float c=amplitude*cos(theta), s=amplitude*sin(theta);
    vec2 d=normalize(k.xy);
    eta+=c;
    waterSpeed+=sqrt(9.80665*length(k.xy))*s;
    slope-=k.xy*s;
    offset-=d*(chop*s);
    jac-=vec3(k.x*d.x,k.x*d.y,k.y*d.y)*(chop*c);
  }
  compression=1.-(jac.x*jac.z-jac.y*jac.y);
  p+=offset;
  // Transform dη/dq through the inverse horizontal Gerstner Jacobian.
  slope=mat2(jac.z,-jac.y,-jac.y,jac.x)*slope/(jac.x*jac.z-jac.y*jac.y);
  resolvedSwell=vec4(slope,compression,eta);
  if(hostRect.z>0.) {
    vec2 uv=(p-hostRect.xy)/hostRect.z+.5;
    float blend=smoothstep(0.,.08,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
    if(blend>0.) {
      vec2 f=uv*(hostRect.w-1.);
      ivec2 ij=ivec2(f);
      vec2 t=fract(f);
      float a=texelFetch(hostMap,ij,0).r;
      float b=texelFetch(hostMap,ij+ivec2(1,0),0).r;
      float c=texelFetch(hostMap,ij+ivec2(0,1),0).r;
      float d=texelFetch(hostMap,ij+ivec2(1,1),0).r;
      float h=mix(mix(a,b,t.x),mix(c,d,t.x),t.y);
      vec2 g=vec2(mix(b-a,d-c,t.y),mix(c-a,d-b,t.x))*(hostRect.w-1.)/hostRect.z;
      waterSpeed*=1.-blend;
      eta=mix(eta,h,blend);
      slope=mix(slope,g,blend);
      compression*=1.-blend;
    }
  }
  if(!inspectMode && hostRect.z==0. && spectrumGain.x>0.){
    // Retain the exact load surface within the hull footprint. Outside it,
    // a low-pass portion of the two larger bands also moves the silhouette.
    float fade=smoothstep(hullZone.z,hullZone.w,length(p-hullZone.xy));
    vec2 w=vec2(dot(materialXZ,windDir),dot(materialXZ,vec2(-windDir.y,windDir.x)));
    float a=textureLod(swellMap,w/41.,max(0.,log2(position.y*3.12))).b-128./255.;
    float b=textureLod(windMap,w/8.3,max(0.,log2(position.y*15.42))).b-128./255.;
    eta+=fade*(a*.5125*spectrumGain.x*(1.-smoothstep(.5,2.3,position.y))
        + b*.10375*spectrumGain.y*(1.-smoothstep(.16,.42,position.y)));
  }
  // Sample the same height correction as Ocean.sample, including X-ray.
  hullWave=vec3(0.);
  if(responseRect.z>0.) {
    vec2 gridPos=(p-responseRect.xy)/responseRect.z+.5*responseRect.w;
    if(all(greaterThanEqual(gridPos,vec2(0.))) && all(lessThan(gridPos,vec2(responseRect.w-1.)))){
      ivec2 ij=ivec2(gridPos);
      vec2 t=fract(gridPos);
      float a=texelFetch(responseMap,ij,0).r;
      float b=texelFetch(responseMap,ij+ivec2(1,0),0).r;
      float c=texelFetch(responseMap,ij+ivec2(0,1),0).r;
      float d=texelFetch(responseMap,ij+ivec2(1,1),0).r;
      float rise=mix(mix(a,b,t.x),mix(c,d,t.x),t.y);
      eta+=rise;
      // Interpolate central differences at the four cell corners. Keeping
      // the normals continuous avoids square highlights on the wake faces.
      vec2 grad=vec2(0.);
      if(all(greaterThanEqual(ij,ivec2(1)))&&all(lessThan(ij,ivec2(responseRect.w-2.)))){
        float l=mix(texelFetch(responseMap,ij+ivec2(-1,0),0).r,texelFetch(responseMap,ij+ivec2(-1,1),0).r,t.y);
        float r=mix(texelFetch(responseMap,ij+ivec2(2,0),0).r,texelFetch(responseMap,ij+ivec2(2,1),0).r,t.y);
        float f=mix(texelFetch(responseMap,ij+ivec2(0,-1),0).r,texelFetch(responseMap,ij+ivec2(1,-1),0).r,t.x);
        float k=mix(texelFetch(responseMap,ij+ivec2(0,2),0).r,texelFetch(responseMap,ij+ivec2(1,2),0).r,t.x);
        grad=.5*vec2(mix(mix(b,d,t.y)-l,r-mix(a,c,t.y),t.x),
                     mix(mix(c,d,t.x)-f,k-mix(a,b,t.x),t.y))/responseRect.z;
      }
      hullWave=vec3(rise/responseRect.z,length(grad),rise);
      slope+=grad;
      compression+=.62*max(0.,hullWave.x);
    }
  }
  world=vec3(p.x,eta,p.y);
  waveN=normalize(vec3(-slope.x,1.,-slope.y));
  vec4 worldPosition=vec4(world,1.);
  vec3 transformedNormal=mat3(viewMatrix)*waveN;
  #include <shadowmap_vertex>
  reprojection=mirrorVP*vec4(p.x,mirrorLevel,p.y,1.);
  gl_Position=projectionMatrix*viewMatrix*worldPosition;
  cameraClip=gl_Position;
}
`;

const oceanFragment=waterFragment(atmosphere);

// Linear RGB coefficients for water-leaving light, light scattered
// within crests, and the attenuation of a submerged hull per metre.
const waters={
  atlantic:[[.00065,.055,.091],[.005,.330,.302],[1.9,.61,.41]],
  coastal:[[.002,.068,.071],[.044,.285,.202],[2.25,.78,.9]],
  tropical:[[.001,.135,.175],[.018,.46,.384],[1.16,.29,.2]],
  lagoon:[[.001,.194,.233],[.012,.517,.397],[.78,.208,.153]],
  nordic:[[.008,.028,.041],[.064,.146,.177],[2.66,1.24,.94]]
};

function bilinear(g,x,z,data) {
  const u=((x-g.x)/g.span+.5)*(g.size-1), v=((z-g.z)/g.span+.5)*(g.size-1);
  const a=Math.floor(u), b=Math.floor(v), i=a+b*g.size;
  return lerp(lerp(data[i],data[i+1],u-a),
              lerp(data[i+g.size],data[i+g.size+1],u-a),v-b);
}

export class Ocean {
  constructor(scene,format={type:THREE.UnsignedByteType,filter:THREE.LinearFilter}) {
    this.format=format;
    this.scene=scene;
    this.time=0;
    this.conditions={wind:5,direction:32,wave:.42,period:4.7,hour:15.5,xray:false,steepness:.6,choppiness:.5,clear:false,waterColor:"atlantic",detail:1,whitecaps:1,microWaves:1,reach:1};
    this.grid=null;
    this.lastTime=NaN;
    this.components=[];
    this.harmonics=new Float32Array(4*BINS.length);
    this.air=new SkyRadiance();this.weather=new Weather();
    this.skyLight=new THREE.HemisphereLight(0xd9edff,0x6995b4,1.3);
    this.light=new THREE.DirectionalLight();
    this.light.castShadow=true;
    const shadow=this.light.shadow;
    Object.assign(shadow.camera,{left:-14,right:14,top:14,bottom:-14,near:.25,far:120});
    shadow.camera.updateProjectionMatrix();
    shadow.mapSize.set(1024,1024);
    shadow.bias=-.00015; shadow.normalBias=.015;
    scene.add(this.skyLight,this.light,this.light.target);
    // Three prefilters the probe into an RGBA16F target. A system that
    // fell all the way back to RGBA8 may be unable to build that target.
    if(!scene.environment && format.type!==THREE.UnsignedByteType) {
      this.probe=horizonProbe();
      scene.environment=this.probe;
    }
    this.interaction=new HullWaves();
    this.cutout=new WaterCutout();
    this.spectral=new SpectralDetail();
    this.crests=new CrestHistory();
    this.level={};
    const U=value=>({value});
    this.uniforms={
      ...this.weather.uniforms,skyRadiance:U(this.air.texture),solarBeam:U(this.air.sunlight),
      sunMask:U(null),cloudShadow:U(false),
      day:U(1), dusk:U(0), night:U(0), time:U(0), wind:U(0), windDir:U(new THREE.Vector2()),
      sun:U(new THREE.Vector3()), keyDir:U(new THREE.Vector3()), keyRGB:U(new THREE.Vector3()),
      inspectMode:U(false),contourWake:U(false), waveHeight:U(0), chop:U(0), choppiness:U(.5), detailMap:U(surfaceTexture()),
      harmonics:U(this.harmonics), hostMap:U(null), hostRect:U(new THREE.Vector4(0,0,0,0)),
      hasClouds:U(false), cloudLayer:U(null), clearSky:U(false),
      cloudDeck:U(false),cloudCover:U(1),cloudDetail:U(1),
      swellMap:U(this.spectral.large),windMap:U(this.spectral.medium),capillaryMap:U(this.spectral.fine),
      foamMap:U(foamTexture()),crestMap:U(this.crests.mask),spectrumGain:U(new THREE.Vector3()),microGain:U(0),waveReach:U(1),shallows:U(0),
      seaTint:U(new THREE.Vector3()),crestTint:U(new THREE.Vector3()),attenuation:U(new THREE.Vector3()),
      capStrength:U(1),hullZone:U(new THREE.Vector4()),mirrorLevel:U(0),eyeDepth:U(0),
      underMap:U(null),underDepth:U(null),cameraRange:U(new THREE.Vector2()),underOn:U(false),
      responseRect:U(this.interaction.rect),responseMap:U(this.interaction.map),
      hullRect:U(this.cutout.rect),hullMask:U(this.cutout.texture),
      mirrorVP:U(new THREE.Matrix4()), mirrorMap:U(null), mirrorOn:U(false)
    };
    this.sky=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.ShaderMaterial({
      name:'Marine sky', uniforms:this.uniforms,
      vertexShader:skyVertex,fragmentShader:skyFragment,
      side:THREE.BackSide,depthWrite:false, toneMapped:false
    }));
    this.sky.frustumCulled=false; this.sky.renderOrder=10;
    this.water=new THREE.Mesh(oceanPatch(),new THREE.ShaderMaterial({
      name:'Gerstner ocean', uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),...this.uniforms},
      vertexShader:oceanVertex,fragmentShader:oceanFragment,
      side:THREE.DoubleSide, lights:true, toneMapped:false, forceSinglePass:true
    }));
    this.water.receiveShadow=true; this.water.frustumCulled=false;
    scene.add(this.water,this.sky);
    this.reflectionCam=new THREE.PerspectiveCamera();
    this.plane=new THREE.Plane();
    this.clip=new THREE.Vector4();
    this.corner=new THREE.Vector4();
    this.look=new THREE.Vector3();
    this.clearColor=new THREE.Color();
    this.set({});
  }

  set(settings) {
    const s=this.conditions, u=this.uniforms;
    const spectrumChanged=!this.components.length || ['wind','direction','wave','period','steepness','choppiness']
       .some(k=>k in settings && settings[k]!==s[k]);
    Object.assign(s,settings);
    this.weather.set(s,this.time);
    this.interaction.setEnabled(s.interaction!==false);
    u.wind.value=Math.max(s.wind,0);
    u.inspectMode.value=!!s.xray;
    u.cloudCover.value=clamp(s.cloudCover??1,0,1.5);
    u.cloudDetail.value=s.cloudDetail??1;
    u.clearSky.value=!!s.clear||u.cloudCover.value===0;
    u.waveHeight.value=Math.max(0,s.wave);
    u.choppiness.value=clamp(s.choppiness,0,1);
    const palette=waters[s.waterColor]??waters.atlantic;
    u.seaTint.value.fromArray(palette[0]);
    u.crestTint.value.fromArray(palette[1]);
    u.attenuation.value.fromArray(palette[2]);
    u.waveReach.value=clamp(s.reach,0,2);
    u.shallows.value=s.waterColor==="lagoon"?1:s.waterColor==="tropical"?.44:0;
    u.capStrength.value=clamp(s.whitecaps,0,2);
    // RMS slope grows with local wind and chop. A swell on a windless
    // surface has very little capillary activity.
    const breeze=1-Math.exp(-.205*s.wind);
    const sea=Math.sqrt(Math.min(1,s.wave/1.5));
    u.microGain.value=clamp(s.microWaves,0,2)*clamp(1.37*breeze+.31*sea,0,1.18);
    const gain=clamp(s.detail,0,1.5)*(.62+.76*s.choppiness);
    u.spectrumGain.value.set(1.28*breeze+.43*sea,1.53*breeze+.195*sea,
      (1-Math.exp(-.30*s.wind))*.99+.09*sea).multiplyScalar(gain);
    if(u.spectrumGain.value.x===0)this.crests.reset();
    this.water.material.transparent=!!s.xray;
    this.water.material.depthWrite=!s.xray;
    const windAngle=(s.windDirection??s.direction)*Math.PI/180;
    u.windDir.value.set(Math.sin(windAngle),-Math.cos(windAngle));
    if(!spectrumChanged) {this._sunlight(); return;}
    const angle=s.direction*Math.PI/180;
    const spread=.58+.69*clamp(s.wind/15,0,1);
    const peak=TAU/Math.max(.4,s.period);
    // Tilt the spectrum toward short crossing waves without rephasing the
    // swell. The 50% setting gives the original weights. Normalization below
    // preserves Hs, and the same amplitudes feed the CPU and vertex shader.
    const tilt=(u.choppiness.value-.5)*3.4;
    let variance=0;
    this.components=BINS.map(([ratio,offset,phase,weight])=>{
      const omega=peak*ratio;
      const k=omega*omega/G;
      const bearing=angle+offset*spread*Math.PI/180;
      const dx=Math.sin(bearing), dz=-Math.cos(bearing);
      const shortBand=smoothstep(ratio,1.02,2.95);
      const a=weight*(ratio<1.3?1:clamp(.6+s.wind*.08,.6,1.8))*Math.exp(tilt*shortBand);
      variance+=a*a*.5;
      return {a,dx,dz,k,kx:k*dx,kz:k*dz,omega,initial:phase*TAU};
    });
    // For independent phases Hs ~= 4 sigma. The sum of |Q k a| is bounded
    // below one so x(q) is invertible, including when a user enters steep seas.
    const scale=u.waveHeight.value/(4*Math.sqrt(variance));
    let steepSum=0;
    this.components.forEach((c,i)=>{
      c.a*=scale; steepSum+=c.a*c.k;
      this.harmonics[4*i]=c.kx;
      this.harmonics[4*i+1]=c.kz;
      this.harmonics[4*i+2]=c.a;
    });
    this.chop=Math.min(clamp(s.steepness,0,1),.85/Math.max(1.e-9,steepSum));
    u.chop.value=this.chop;
    this.lastTime=NaN;
    this._sunlight();
  }

  setClouds(tex,deck=false) {
    this.uniforms.cloudDeck.value=deck;
    if(tex && tex.wrapS!==THREE.RepeatWrapping) {
      tex.wrapS=THREE.RepeatWrapping;
      tex.needsUpdate=true;
    }
    this.uniforms.cloudLayer.value=tex||null;
    this.uniforms.hasClouds.value=!!tex;
  }

  // Optional external readback. Rows increase towards +Z, columns towards +X,
  // both edges included. A spatial cross-fade avoids a jump at the patch edge.
  setGrid(grid) {
    const u=this.uniforms;
    if(!grid) {
      u.hostMap.value?.dispose(); u.hostMap.value=null;
      u.hostRect.value.z=0; this.grid=null;
      return;
    }
    const {size,span,x,z,data}=grid;
    if(!Number.isInteger(size)||size<2||data?.length!==size*size||!(span>0)||
       ![x,z,span].every(Number.isFinite)) throw new Error('Invalid water readback grid');
    const old=this.grid;
    this.grid={...grid,at:this.time};
    if(old && this.time>old.at && !grid.vy) {
      this.grid.previous={...old,previous:null};
    }
    if(!old||size!==old.size) {
      u.hostMap.value?.dispose();
      u.hostMap.value=new THREE.DataTexture(data,size,size,THREE.RedFormat,THREE.FloatType);
    }
    u.hostMap.value.image.data=data;
    u.hostMap.value.needsUpdate=true;
    u.hostRect.value.set(x,z,span,size);
  }

  _phase() {
    this.lastTime=this.time;
    this.uniforms.time.value=this.time;
    for(let i=0;i<this.components.length;i++) {
      const c=this.components[i];
      c.phase=(c.initial-c.omega*this.time)%TAU;
      this.harmonics[4*i+3]=c.phase;
    }
  }

  // Evaluate the Gerstner surface forward in material coordinates at
  // emission time. This avoids an inverse solve for each spray candidate.
  // The trace of the curvature and the horizontal Jacobian distinguish
  // a peaked, converging ridge from a high but flat area or a trough.
  crestPoint(qx,qz,age,out) {
    if(this.lastTime!==this.time)this._phase();
    const grid=this.grid;
    if(grid&&Math.max(Math.abs(qx-grid.x),Math.abs(qz-grid.z))<grid.span*.5){
      const step=grid.span/(grid.size-1);
      if(Math.max(Math.abs(qx-grid.x),Math.abs(qz-grid.z))>=grid.span*.5-step)return false;
      const h=bilinear(grid,qx,qz,grid.data);
      const above=h-.25*(bilinear(grid,qx-step,qz,grid.data)+bilinear(grid,qx+step,qz,grid.data)
        +bilinear(grid,qx,qz-step,grid.data)+bilinear(grid,qx,qz+step,grid.data));
      if(h<=0||above<=0)return false;
      out.x=qx;out.z=qz;out.h=h;
      out.vx=grid.vx?bilinear(grid,qx,qz,grid.vx):0;
      out.vz=grid.vz?bilinear(grid,qx,qz,grid.vz):0;
      out.vy=grid.vy?bilinear(grid,qx,qz,grid.vy):0;
      out.squeeze=above*3/step;out.curvature=4*above/(step*step);
      return true;
    }
    const Q=this.chop;
    let x=qx,z=qz,h=0,vx=0,vy=0,vz=0,jxx=1,jxz=0,jzz=1,curvature=0;
    for(const c of this.components){
      const t=(c.kx*qx+c.kz*qz+c.phase+c.omega*age)*(8192/TAU);
      const base=Math.floor(t),f=t-base,si=base&8191,ci=(base+2048)&8191;
      const a=c.a*(SINE[ci]+f*(SINE[ci+1]-SINE[ci]));
      const b=c.a*(SINE[si]+f*(SINE[si+1]-SINE[si]));
      h+=a;curvature+=a*c.k*c.k;
      x-=Q*b*c.dx;z-=Q*b*c.dz;
      vx+=a*c.omega*c.dx;vz+=a*c.omega*c.dz;vy+=b*c.omega;
      jxx-=Q*a*c.kx*c.dx;jxz-=Q*a*c.kx*c.dz;jzz-=Q*a*c.kz*c.dz;
    }
    if(h<=0||curvature<=0)return false;
    out.x=x;out.z=z;out.h=h;
    out.vx=vx*Q;out.vz=vz*Q;out.vy=vy;
    out.squeeze=1-(jxx*jzz-jxz*jxz);
    out.curvature=curvature;
    return true;
  }

  sample(x,z,out) {
    if(this.lastTime!==this.time) this._phase();
    const g=this.grid;
    const blend=g?smoothstep(.5-Math.max(Math.abs(x-g.x),Math.abs(z-g.z))/g.span,0,.08):0;
    let h=0, vx=0, vy=0, vz=0;
    if(blend<1 && this.conditions.wave>0) {
      let qx=x,qz=z;
      const Q=this.chop,C=this.components;
      // Recover material coordinates q for the requested world point by
      // Newton iteration, using the same Jacobian as the surface shader.
      for(let it=0;it<5;it++) {
        let rx=qx-x, rz=qz-z, jxx=1, jxz=0, jzz=1;
        h=vx=vy=vz=0;
        for(let i=0;i<C.length;i++) {
          const c=C[i], t=(c.kx*qx+c.kz*qz+c.phase)*(8192/TAU);
          const base=Math.floor(t), f=t-base, si=base&8191, ci=(base+2048)&8191;
          const a=c.a*(SINE[ci]+f*(SINE[ci+1]-SINE[ci]));
          const b=c.a*(SINE[si]+f*(SINE[si+1]-SINE[si]));
          h+=a;
          vx+=a*c.omega*c.dx; vz+=a*c.omega*c.dz;
          vy+=b*c.omega;
          rx-=Q*b*c.dx; rz-=Q*b*c.dz;
          jxx-=Q*a*c.kx*c.dx; jxz-=Q*a*c.kx*c.dz; jzz-=Q*a*c.kz*c.dz;
        }
        if(rx*rx+rz*rz<1.e-10) break;
        const inv=1/(jxx*jzz-jxz*jxz);
        qx-=(jzz*rx-jxz*rz)*inv;
        qz-=(jxx*rz-jxz*rx)*inv;
      }
      vx*=Q; vz*=Q;
    }
    if(blend>0) {
      const y=bilinear(g,x,z,g.data), old=g.previous;
      let dy=0;
      if(g.vy) dy=bilinear(g,x,z,g.vy);
      else if(old && Math.max(Math.abs(x-old.x),Math.abs(z-old.z))<old.span*.5) {
        dy=(y-bilinear(old,x,z,old.data))/(g.at-old.at);
      }
      h=lerp(h,y,blend);
      vx=lerp(vx,g.vx?bilinear(g,x,z,g.vx):0,blend);
      vz=lerp(vz,g.vz?bilinear(g,x,z,g.vz):0,blend);
      vy=lerp(vy,dy,blend);
    }
    out.h=h; out.vx=vx; out.vy=vy; out.vz=vz;
    return this.interaction.add(x,z,out);
  }

  _sunlight() {
    const {hour,xray}=this.conditions;
    const u=this.uniforms;
    const t=(hour-12)*Math.PI/12;
    const elevation=.96*Math.cos(t), h=Math.sin(elevation);
    const day=u.day.value=smoothstep(h,-.21,.38);
    const dusk=u.dusk.value=1-smoothstep(Math.abs(h),.018,.366);
    const night=u.night.value=1-smoothstep(h,-.21,-.055);
    const a=-2.24*clamp(Math.sin(t)*1.13,-1,1);
    const sun=u.sun.value.set(Math.sin(a)*Math.cos(elevation),h,Math.cos(a)*Math.cos(elevation));
    const key=u.keyDir.value.copy(sun);
    if(h<0) key.y=-h;
    key.y=Math.max(.055,key.y); key.normalize();
    const beam=solarTransmission(h,this.conditions.haze??1,this.air.sunlight);
    const rgb=u.keyRGB.value;
    // Keep twilight diffuse fill as the solar disc sinks below the horizon.
    const beamWeight=smoothstep(h,-.075,.15);
    rgb.set(.65,.245,.097).lerp(beam,beamWeight);
    rgb.multiplyScalar(1.13).lerp(new THREE.Vector3(.26,.47,.86),night);
    if(xray)rgb.set(1,.95,.90);
    this.light.color.setRGB(rgb.x,rgb.y,rgb.z);
    rgb.multiplyScalar(.26+.82*day);
    this.directBase=xray?.8:(.46+2.06*day)*(1.-.86*u.overcast.value);
    this.light.intensity=this.directBase;
    const sky=this.skyLight;
    sky.color.setRGB(.59+.14*day,.72+.12*day,1);
    sky.groundColor.setRGB(.23,.36,.46);
    this.skyBase=xray?1.34:(.19+1.23*day)*(1.-.36*u.overcast.value);
    sky.intensity=this.skyBase;
    if(this.scene.environment===this.probe) {
      this.scene.environmentIntensity=xray?.12:.08+.61*day;
      this.scene.environmentRotation.y=a;
    }
  }

  // A mirrored camera creates localized vessel reflections. Oblique near
  // clipping rejects objects below the local water plane. The sky is shaded
  // separately so its radiance follows the perturbed reflection direction.
  _reflect(camera,renderer) {
    const u=this.uniforms, scene=this.scene;
    u.mirrorOn.value=false;
    u.underOn.value=false;
    if(!renderer||this.conditions.xray||!camera.isPerspectiveCamera) return;
    if(this.hardware===undefined) {
      const gl=renderer.getContext();
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      const gpu=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'';
      this.hardware=!/swiftshader|llvmpipe|software renderer/i.test(gpu);
    }
    // Match the mirror plane to the local mean at the hull. Screen-space
    // refraction uses a separate colour and depth sample of the actual boat.
    const level=u.mirrorLevel.value;
    const side=u.eyeDepth.value>0?-1:1;
    if((camera.position.y-level)*side<=.05)return;
    if(!this.target) {
      this.target=colourTarget(this.hardware?896:448,this.hardware?560:280,this.format);
      u.mirrorMap.value=this.target.texture;
      const w=this.hardware?640:384,h=this.hardware?384:224;
      this.underwater=colourTarget(w,h,this.format,true);
      u.underMap.value=this.underwater.texture;
      u.underDepth.value=this.underwater.depthTexture;
    }
    const cam=this.reflectionCam;
    cam.position.copy(camera.position); cam.position.y=2*level-camera.position.y;
    cam.up.set(0,1,0).applyQuaternion(camera.quaternion); cam.up.y*=-1;
    camera.getWorldDirection(this.look); this.look.y*=-1;
    cam.lookAt(this.look.add(cam.position));
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    u.mirrorVP.value.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    const plane=this.plane.setComponents(0,side,0,.032-side*level).applyMatrix4(cam.matrixWorldInverse);
    const clip=this.clip.set(...plane.normal,plane.constant);
    const far=this.corner.set(Math.sign(clip.x),Math.sign(clip.y),1,1).applyMatrix4(camera.projectionMatrixInverse);
    clip.multiplyScalar(2/clip.dot(far));
    const projection=cam.projectionMatrix.elements;
    for(let i=0;i<4;i++) projection[4*i+2]=clip.getComponent(i)-projection[4*i+3];
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const target=renderer.getRenderTarget(), automatic=renderer.shadowMap.autoUpdate;
    const alpha=renderer.getClearAlpha(), background=scene.background;
    renderer.getClearColor(this.clearColor);
    this.water.visible=this.sky.visible=false;
    renderer.shadowMap.autoUpdate=false;
    scene.background=null;
    try {
      renderer.setRenderTarget(this.target); renderer.setClearColor(0,0);
      if(!renderer.autoClear) renderer.clear();
      renderer.render(scene,cam);
      u.mirrorOn.value=true;
      if(Math.abs(camera.position.y-level)<95){
        u.cameraRange.value.set(camera.near,camera.far);
        renderer.setRenderTarget(this.underwater);
        if(!renderer.autoClear)renderer.clear();
        renderer.render(scene,camera);
        u.underOn.value=true;
      }
    } finally {
      scene.background=background;
      renderer.setRenderTarget(target); renderer.setClearColor(this.clearColor,alpha);
      renderer.shadowMap.autoUpdate=automatic;
      this.water.visible=this.sky.visible=true;
    }
  }

  draw(camera,boatPosition,renderer,boat) {
    if(this.lastTime!==this.time) this._phase();
    const p=boatPosition || camera.position;
    this.light.target.position.copy(p);
    this.light.position.copy(p).addScaledVector(this.uniforms.keyDir.value,57);
    this.water.position.set(Math.round(p.x/gridStep)*gridStep,0,Math.round(p.z/gridStep)*gridStep);
    const u=this.uniforms;
    const extent=boat ? Math.hypot(.5*boat.length+Math.abs(boat.cg[2]),.5*boat.beam+Math.abs(boat.cg[0])):6;
    u.hullZone.value.set(p.x,p.z,extent,extent+Math.max(4,extent*.72));
    u.eyeDepth.value=0;
    if(renderer&&!this.conditions.xray){
      const eye=camera.position;
      u.eyeDepth.value=Math.max(0,this.sample(eye.x,eye.z,this.level).h-eye.y);
      u.mirrorLevel.value=this.sample(p.x,p.z,this.level).h;
      if(u.spectrumGain.value.x>0){
        this.spectral.update(this.time);
        this.crests.update(this.spectral,this.time);
      }
    }
    // Diffuse return from the column keeps underwater geometry readable.
    // The driving light above the water retains its physical direction.
    if(u.eyeDepth.value>0)this.skyLight.groundColor.setRGB(1.,1.64,1.96);
    else this.skyLight.groundColor.setRGB(.23,.36,.46);
    this.weather.update(this.time,this.conditions.xray);
    this.skyLight.intensity=this.skyBase+3.1*u.flash.value;
    this.light.intensity=this.directBase+1.1*u.flash.value;
    if(renderer&&!this.conditions.xray)this.air.update(u.sun.value.y,this.conditions.haze??1);
    this._reflect(camera,renderer);
    u.cloudShadow.value=!!(renderer&&!this.conditions.xray&&u.hasClouds.value&&!u.clearSky.value&&u.sun.value.y>.002);
    if(u.cloudShadow.value){
      this.occlusion??=new SunMask(u,this.hardware);
      this.occlusion.render(renderer);
      u.sunMask.value=this.occlusion.target.texture;
    }
  }

  render(camera,renderer){
    if(this.uniforms.eyeDepth.value>0){
      this.column??=new WaterColumn(this.uniforms,this.format);
      this.column.render(renderer,this.scene,camera,this.sky);
    }else renderer.render(this.scene,camera);
  }

  dispose() {
    this.scene.remove(this.light,this.light.target,this.skyLight,this.sky,this.water);
    if(this.scene.environment===this.probe) this.scene.environment=null;
    this.underwater?.dispose();
    this.column?.dispose();
    this.occlusion?.dispose();this.air.dispose();this.weather.dispose();
    this.interaction.dispose();this.cutout.dispose();
    this.spectral.dispose();
    this.crests.dispose();
    this.uniforms.foamMap.value.dispose();
    this.target?.dispose(); this.light.shadow.dispose();
    this.probe?.dispose(); this.uniforms.detailMap.value.dispose();
    this.setGrid(null);
    for(const o of [this.water,this.sky]) { o.geometry.dispose(); o.material.dispose(); }
  }
}
