import {WaveClock} from './wave-clock.js';
import {waveDefaults,waveLayers,layerKeys,seaState,resolutions} from './wave-settings.js';
import {SeaGrid} from './water-mesh.js';
import {fitCrests} from './crest-shape.js';
import {applyWaterFilter} from './water-filter.js';
import {bankTexture,bankElevation,bedTexture,bedElevation,bedShelter,regionalDepth} from './sandbanks.js';
import {opticsDefaults,usesSandbanks} from './water-settings.js';
import {Weather} from './weather.js';
import {SkyRadiance,solarTransmission} from './atmosphere.js';
import {SunMask} from './sun-mask.js';
import {renderPlanar,mirrorScale,mirrorProjection} from './ray-reflections.js';
import {colourTarget} from './cinema.js';
import * as THREE from 'three';
import {windSea} from './spectral.js';
import {WaveMaps,ScreenPasses,graphicsDevice} from './gpu-water.js';
import {SwellField,swellLayers} from './swell-field.js';
import {SkyMirror,atmosphere} from './sky-mirror.js';
import {waterVertex,breaker} from './water-surface.js';
import {seaOptics} from './water-optics.js';
import {foamTexture} from './foam.js';
import {FoamField,breakingLimit} from './whitecaps.js';
import {foamLook,loadFoamLook} from './foam-look.js';
import {HullWaves} from './interaction.js';
import {DryInterior} from './dry-interior.js';
import {WaterCutout} from './cutout.js';
import {waterFragment} from './water-light.js';
import {resolutionDefaults,waterProfile,mapDefaults,mapSizes} from './water-resolution.js';
import {WaterColumn} from './submerged.js';
import {matchDepth} from './scene-depth.js';
import {sunPosition} from './daylight.js';
import {WaveQuery,WaterPoints,SINE} from './wave-query.js';

// The rounded corner near the camera from which the shader counts metres.
const anchorStep=32;
const TAU = Math.PI * 2;
const G = 9.80665;

// Solve omega^2 = g k tanh(k h) in dimensionless form, with initial
// estimates from the shallow and deep limits. Only called for new spectra.
function waveNumber(omega,depth) {
  const deep=omega*omega/G, y=deep*depth;
  if(y>20)return deep;
  let x=y<1?Math.sqrt(y):y;
  for(let i=0;i<5;i++){
    const t=Math.tanh(x);
    x-=(x*t-y)/(t+x*(1-t*t));
  }
  return x/depth;
}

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

// A secondary train arriving from beyond the local wind fetch. The four
// close frequencies form long sets with a narrower directional spread.
// Each line uses the same finite-depth dispersion and orbital motion as
// the original 16 components, including at the hull and in the spray.
const LONG_BINS=[
  [.857, 14,.641,.48], [.973, 25,.183,1],
  [1.046,32,.747,.83], [1.138,21,.362,.49]
];
const LONG_VARIANCE=LONG_BINS.reduce((v,b)=>v+.5*b[3]**2,0);
const MAX_WAVES=3*(Math.max(...resolutions)+LONG_BINS.length);

// Sample the same envelope at every resolution. At 16 lines the original
// frequencies, bearings and phases are reproduced exactly.
function makeSpectrum(profile,prior){
  const n=profile.waveResolution,fan=clamp(profile.spread,0,2);
  const spread=fan*(.58+.69*clamp(profile.wind/15,0,1));
  const tilt=(profile.choppiness-.5)*3.4,period=Math.max(.4,profile.period);
  const stretch=Math.sqrt(profile.waveScale),lines=[];
  let variance=0;
  function line(ratio,offset,phase,weight,long=false){
    const index=lines.length,id=profile.i*32+index;
    const natural=TAU/(stretch*(long?1.52*period+2.6:period))*ratio;
    const k=natural*natural/G;
    // Keep the wavelength independent of the playback time scale.
    let omega=natural*profile.waveSpeed;
    if(profile.waveLoop>0 && omega>0){
      const step=TAU/profile.waveLoop;
      omega=step*Math.max(1,Math.round(omega/step));
    }
    const turn=(index*.61803398875+.5)%1<profile.opposition?180:0;
    const bearing=(profile.direction+turn+offset*(long?fan:spread))*Math.PI/180;
    const dx=Math.sin(bearing),dz=-Math.cos(bearing);
    const seed=profile.waveSeed?Math.sin((profile.waveSeed+index*17)*12.9898)*43758.5453%1:0;
    const initial=(phase+seed)*TAU-omega*profile.waveOffset;
    const a=weight*Math.exp(-.5*(profile.shortest*k/TAU)**2);
    variance+=.5*a*a;
    lines.push({id,layer:profile.i,depth:profile.waveDepth||Infinity,steepness:profile.steepness,
      a,natural,omega,initial,k,dx,dz,kx:k*dx,kz:k*dz,shift:prior.get(id)?.shift??0});
  }
  for(let i=0;i<n;i++){
    const t=clamp((i+.5)*BINS.length/n-.5,0,BINS.length-1);
    const j=Math.floor(t),b=BINS[j],next=BINS[Math.min(j+1,BINS.length-1)];
    const [ratio,offset,phase,weight]=b.map((v,k)=>lerp(v,next[k],t-j));
    const tail=ratio<1.3?1:clamp(.6+profile.wind*.08,.6,1.8);
    line(ratio,offset,phase,weight*tail*Math.exp(tilt*smoothstep(ratio,1.02,2.95)));
  }
  if(profile.swell>0){
    const gain=.65*profile.swell*Math.sqrt(variance/LONG_VARIANCE);
    for(const [r,b,p,w] of LONG_BINS)line(r,b,p,w*gain,true);
  }
  const scale=profile.wave/(4*Math.sqrt(Math.max(variance,1e-30)));
  for(const c of lines)c.deepA=c.a*scale;
  return lines;
}


// Periodic, band-limited normal detail. These are short capillary ripples
// for shading only. Store both slope channels and a noise channel in one tile.
function surfaceTexture(n=256) {
  const count=n*n, data=new Uint8Array(count*4);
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
        const h=c[phase&(n-1)];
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
      // A broad horizon for polished metal. The light supplies the solar
      // highlight at its true altitude, so the probe needs no fixed sun.
      const glint=1.65*Math.exp(-9*((el-.31)**2+1-Math.cos(t-.4)));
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

const skyVertex = /* glsl */`
varying vec3 dir;
varying vec4 clip;
void main(){
  dir=position;
  clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=clip.xyww;
  #ifdef USE_REVERSED_DEPTH_BUFFER
    gl_Position.z=0.;
  #endif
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
    vec3 disc=solarBeam*(46.*smoothstep(.999989-edge,.999989+edge,sunDot)+.34*pow(sunDot,2200.));
    bool eagle=eagleDome&&hasClouds&&!clearSky;
    if(!eagle)c+=disc;
    if(hasClouds && !clearSky) {
      float visible;
      c=traceClouds(c,ray,.0,visible);
      if(eagle)c+=disc*visible;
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

function bilinear(g,x,z,data) {
  const u=((x-g.x)/g.span+.5)*(g.size-1), v=((z-g.z)/g.span+.5)*(g.size-1);
  const a=Math.floor(u), b=Math.floor(v), i=a+b*g.size;
  return lerp(lerp(data[i],data[i+1],u-a),
              lerp(data[i+g.size],data[i+g.size+1],u-a),v-b);
}

export class Ocean {
  constructor(scene,format={type:THREE.UnsignedByteType,filter:THREE.LinearFilter},renderer=null,waveworks=null) {
    this.waveworks=waveworks;
    this.waveClock=new WaveClock();
    this.device=graphicsDevice(renderer);
    this.mapRenderer=this.device.hardware&&renderer.extensions.has('EXT_color_buffer_float')?renderer:null;
    this.format=format;
    this.scene=scene;
    this.time=0;
    this.conditions={...resolutionDefaults,swell:0,crestShape:0,...waveDefaults,normalIntensity:1,anisotropy:1,waterShadows:false,waterReflections:"medium",reflectionRoughness:0,
      ...opticsDefaults,foamOpacity:1,wakeFoam:1,hullFoam:1,foamLife:9,spread:1,crossRipples:1,causticGain:1,shoreFoam:1,wind:5,direction:32,wave:.42,period:4.7,hour:15.5,xray:false,steepness:.6,choppiness:.5,clear:false,waterColor:"atlantic",detail:1,whitecaps:1,microWaves:1,reach:1};
    this.grid=null;
    this.lastTime=NaN;
    this.components=[];
    this.harmonics=new Float32Array(4*MAX_WAVES);
    this.orbital=new Float32Array(2*MAX_WAVES);
    this._waveX=this._waveZ=this._waveRadius=0;
    this._waveTime=null;
    this.query=new WaveQuery();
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
    const {waterResolution,waterTriangles,spectralResolution}=this.conditions;
    this.profile=waterProfile(waterResolution,waterTriangles,spectralResolution);
    this.sizes=mapSizes(this.conditions,this.profile,this.device.hardware);
    this.seaGrid=new SeaGrid(this.profile.triangles);
    this.waves=new WaveMaps(this.mapRenderer,this._waveSize(this.sizes));
    this.interaction=new HullWaves(this.conditions.wakeResolution);
    this.cutout=new WaterCutout(this.sizes.cutoutResolution);
    this.level={};
    const U=value=>({value});
    this.interior=new DryInterior();
    this.uniforms={...this.interior.uniforms,...this.waves.uniforms,
      ...this.weather.uniforms,skyRadiance:U(this.air.texture),solarBeam:U(this.air.sunlight),
      sunMask:U(null),cloudShadow:U(false),
      day:U(1), dusk:U(0), night:U(0), time:U(0), wind:U(0), windDir:U(new THREE.Vector2()),
      sun:U(new THREE.Vector3()), keyDir:U(new THREE.Vector3()), keyRGB:U(new THREE.Vector3()),sunPower:U(new THREE.Vector3()),skyPower:U(new THREE.Vector3()),
      foamShutter:U(0),normalFlow:U(new THREE.Vector4()),...foamLook,
      causticGain:U(1),crossRipples:U(1),normalIntensity:U(1),shoreFoam:U(1),peakPeriod:U(4.7),crestBias:U(0),nearCrest:U(new THREE.Vector4()),swellDir:U(new THREE.Vector2()),
      inspectMode:U(false),contourWake:U(false), waveHeight:U(0), chop:U(0), choppiness:U(.5), detailMap:U(surfaceTexture(this.sizes.detailResolution)),
      harmonics:U(this.harmonics), hostMap:U(null), hostRect:U(new THREE.Vector4(0,0,0,0)),
      orbital:U(this.orbital),waveCount:U(0),localHs:U(0),islandsOn:U(false),
      eagleDome:U(false),eagleOrigin:U(new THREE.Vector4()),cloudAir:U(new THREE.Vector3()),cloudEddies:U(null),
      cloudPrevious:U(new THREE.Vector3()),cloudBlend:U(new THREE.Vector2()),
      hasClouds:U(false),cloudLayer:U(null),clearSky:U(false),
      cloudDeck:U(false),cloudCover:U(1),cloudDetail:U(1),cloudEye:U(new THREE.Vector3()),
      foamMap:U(foamTexture(this.sizes.foamResolution)),waterAnisotropy:U(1),waveReach:U(1),shallows:U(0),
      bandGain:U(new THREE.Vector4()),bandOrigin:U(Array.from({length:8},()=>new THREE.Vector2())),crossTurn:U(.43),squeezeGain:U(1),
      anchor:U(new THREE.Vector2()),gridFocus:U(this.seaGrid.focus),gridEye:U(new THREE.Vector3()),
      bedMap:U(null),bedKind:U(null),bedRect:U(new THREE.Vector4()),lensActivity:U(0),bankDepth:U(0),
      extinction:U(new THREE.Vector3()),seaAbsorb:U(new THREE.Vector3()),seaScatter:U(new THREE.Vector3()),seaBody:U(new THREE.Vector3()),waterIOR:U(0),
      inshoreAbsorb:U(new THREE.Vector3()),inshoreScatter:U(new THREE.Vector3()),inshoreBody:U(new THREE.Vector3()),
      seaTint:U(new THREE.Vector3()),crestTint:U(new THREE.Vector3()),
      waveTopTint:U(new THREE.Color()),waveTopThreshold:U(.27),
      foamScale:U(new THREE.Vector3(1,1,1)),capStrength:U(1),foamHeight:U(0),hullZone:U(new THREE.Vector4()),mirrorLevel:U(0),eyeDepth:U(0),
      underMap:U(null),underDepth:U(null),cameraRange:U(new THREE.Vector2()),underOn:U(false),
      responseRect:U(this.interaction.rect),responseMap:U(this.interaction.map),responseScale:U(1),
      hullRect:U(this.cutout.rect),hullMask:U(this.cutout.texture),
      mirrorVP:U(new THREE.Matrix4()), mirrorMap:U(null), mirrorOn:U(false), skyMirror:U(null)
    };
    this.swellField=new SwellField(this.uniforms,this.sizes.crestResolution);
    this.reflectedSky=new SkyMirror(this.uniforms,this.device.hardware);
    Object.assign(this.uniforms,this.swellField.uniforms);
    this.crests=new FoamField(this.uniforms,this.sizes.crestTrailResolution);
    Object.assign(this.uniforms,this.crests.uniforms);
    loadFoamLook();
    this.uniforms.skyMirror.value=this.reflectedSky.target.texture;
    this.sky=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.ShaderMaterial({
      name:'Marine sky', uniforms:this.uniforms,defines:{KEEL_SKY_VIEW:1},
      vertexShader:skyVertex,fragmentShader:skyFragment,
      side:THREE.BackSide,depthWrite:false, toneMapped:false
    }));
    this.sky.frustumCulled=false; this.sky.renderOrder=10;
    this.water=new THREE.Mesh(this.seaGrid.geometry,new THREE.ShaderMaterial({
      name:waveworks?'WaveWorks 2.2 ocean':'Gerstner ocean',
      uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),...this.uniforms,...waveworks?.uniforms},
      vertexShader:waterVertex(MAX_WAVES,waveworks),fragmentShader:waterFragment(),
      side:THREE.DoubleSide, lights:true, toneMapped:false, forceSinglePass:true
    }));
    // After the opaque scene, whose copy it refracts, and before the sky.
    this.water.renderOrder=5;
    this.water.frustumCulled=false;
    scene.add(this.water,this.sky);
    this.reflectionCam=new THREE.PerspectiveCamera();
    // Reflected spray and the stand-ins of distant coast and plants.
    this.reflectionCam.layers.enable(3);
    matchDepth(renderer,this.reflectionCam,this.light.shadow.camera);
    this.plane=new THREE.Plane();
    this.clip=new THREE.Vector4();
    this.corner=new THREE.Vector4();
    this.look=new THREE.Vector3();
    this.clearColor=new THREE.Color();
    this.set({});
  }

  bedHeight(x,z) {
    const u=this.uniforms;
    if(!(u.shallows.value>0))return -Infinity;
    return this.bed?bedElevation(this.bed,x,z):bankElevation(x,z,u.bankDepth.value,u.islandsOn.value);
  }
  // Share of the open sea that a place gets: shelter behind shoals, and no
  // more height than the depth can carry.
  _gain(x,z,depth){
    const share=this.bed?bedShelter(this.bed,x,z):1;
    return share*Math.min(1,breaker*depth/Math.max(.000001,this.localHs*share));
  }

  // A surveyed bed replaces the demo islands, null brings them back. Besides the
  // fields of bedElevation() it can carry 'kind', a texture with the shares of
  // sand, seagrass, rock and mud, and 'inshore', the water type behind shelter.
  setBed(bed){
    const u=this.uniforms,map=bed?bedTexture(bed):null;
    this.bedMap?.dispose();
    this.bed=bed??null;this.bedMap=map;
    this.region=bed?regionalDepth(bed):null;
    if(bed)u.bedRect.value.set(bed.x,bed.z,1/bed.span,bed.size);
    else u.bedRect.value.set(0,0,0,0);
    u.bedMap.value=map??this.demoBed??null;
    u.bedKind.value=bed?.kind??null;
    this.interaction.cancelWork?.();
    this.set({});
  }

  // Only rebuild resources that change size. Keep the existing water
  // material so wake history, camera state and shader hooks survive.
  setResolution(settings){
    const {
      waterResolution=this.conditions.waterResolution,
      waterTriangles=this.conditions.waterTriangles,
      spectralResolution=this.conditions.spectralResolution,
      wakeResolution=this.interaction.size,
      wakeSpacing=this.interaction.spacing??0
    }=settings;
    const profile=waterProfile(waterResolution,waterTriangles,spectralResolution);
    const overrides={};
    for(const key in mapDefaults)overrides[key]=settings[key]??this.conditions[key];
    const prev=this.sizes,sizes=mapSizes(overrides,profile,this.device.hardware);
    const changed=k=>prev[k]!==sizes[k];
    const f=this.interaction,old=this.profile,u=this.uniforms;
    // Stage new resources first. If a large allocation fails we can
    // retain the previous shader bindings and stop any new FFT worker.
    let mesh,cutout,waves,detail,foam,swell,crests;
    try{
      if(old.triangles!==profile.triangles)mesh=new SeaGrid(profile.triangles);
      if(changed('cutoutResolution'))cutout=new WaterCutout(sizes.cutoutResolution);
      if(changed('detailResolution'))detail=surfaceTexture(sizes.detailResolution);
      if(changed('foamResolution'))foam=foamTexture(sizes.foamResolution);
      if(changed('crestResolution'))swell=new SwellField(u,sizes.crestResolution);
      if(changed('crestTrailResolution'))crests=new FoamField(u,sizes.crestTrailResolution);
      if(this._waveSize(prev)!==this._waveSize(sizes))waves=new WaveMaps(this.mapRenderer,this._waveSize(sizes));
      if(wakeResolution!==f.size||wakeSpacing!==(f.spacing??0)){
        f.setSize(wakeResolution,wakeSpacing);
      }
    }catch(error){
      mesh?.dispose();cutout?.dispose();waves?.dispose();
      detail?.dispose();foam?.dispose();swell?.dispose();crests?.dispose();
      throw error;
    }
    // Record explicit overrides even when equal to the current preset:
    // a later change of preset must not reset an independently chosen size.
    Object.assign(this.conditions,{waterResolution,waterTriangles,spectralResolution,wakeResolution,wakeSpacing},overrides);
    this.sizes=sizes;
    if(detail){u.detailMap.value.dispose();u.detailMap.value=detail}
    if(foam){u.foamMap.value.dispose();u.foamMap.value=foam}
    if(mesh){
      this.seaGrid.dispose();
      this.seaGrid=mesh;
      this.water.geometry=mesh.geometry;
      u.gridFocus.value=mesh.focus;
    }
    if(cutout){
      this.cutout.dispose();
      this.cutout=cutout;
      u.hullMask.value=cutout.texture;
      u.hullRect.value=cutout.rect;
    }
    // The shaders hold on to the uniform objects. Hand the new values over and
    // let the new part write into the old objects from now on.
    const adopt=(part,name)=>{
      this[name].dispose();
      for(const k in part.uniforms)u[k].value=part.uniforms[k].value;
      part.uniforms=Object.fromEntries(Object.keys(part.uniforms).map(k=>[k,u[k]]));
      this[name]=part;
    };
    if(waves)adopt(waves,'waves');
    if(swell)adopt(swell,'swellField');
    if(crests)adopt(crests,'crests');
    if((waves||swell||crests)&&this.state){
      this.fieldTime=undefined;
      this.swellField.fit(this.components,u.windDir.value);
      this._windSea();
    }
    this.profile=profile;
    if(this.target&&(old.reflection!==profile.reflection||changed('reflectionWidth')||changed('refractionWidth')))this._sizeViews();
  }

  // One transform serves all bands, so the largest request wins.
  _waveSize(sizes){return Math.max(sizes.swellResolution,sizes.windResolution,sizes.capillaryResolution)}

  _sizeViews(){
    const i=this.hardware?0:1;
    const w=this.conditions.reflectionWidth||this.profile.reflection[i],r=this.conditions.refractionWidth||this.profile.refraction[i];
    this.target.setSize(Math.ceil(w*mirrorScale),Math.ceil(w*.625*mirrorScale));
    this.underwater?.setSize(r,Math.round(r*.6));
  }

  set(settings) {
    const s=this.conditions, u=this.uniforms;
    const seaChanged=!this.state || layerKeys.filter(k=>!k.startsWith('swell'))
       .some(k=>k in settings && settings[k]!==s[k]);
    const spectrumChanged=seaChanged||['swell','swell2','swell3'].some(k=>k in settings&&settings[k]!==s[k]);
    if(spectrumChanged||['crestLife','crestThreshold','crestShape','foamHeight'].some(k=>k in settings&&settings[k]!==s[k])){
      this.crests.reset();
    }
    this.setResolution(settings);
    Object.assign(s,settings);
    const state=this.state=seaState(s);
    this.waveworks?.configure(s);
    this.weather.set(s,this.time);
    this.interaction.setEnabled(s.interaction!==false);
    u.wind.value=Math.max(s.wind,0);
    u.inspectMode.value=!!s.xray;
    // Drop shadow coordinates and PCF samplers entirely in the faster
    // water program. The shared scene light still illuminates geometry.
    if(this.water.receiveShadow!==!!s.waterShadows){
      this.water.receiveShadow=!!s.waterShadows;
      const material=this.water.material;
      if(s.waterShadows)material.defines.KEEL_WATER_SHADOWS=1;
      else delete material.defines.KEEL_WATER_SHADOWS;
      material.needsUpdate=true;
    }
    u.cloudCover.value=clamp(s.cloudCover??1,0,1.5);
    u.cloudDetail.value=s.cloudDetail??1;
    u.clearSky.value=!!s.clear||u.cloudCover.value===0;
    u.cloudAir.value.x=s.cirrus??1;
    u.cloudAir.value.y=u.overcast.value;
    u.waveHeight.value=state.wave;
    u.choppiness.value=clamp(state.choppiness,0,1);
    const optics=seaOptics(s.waterColor,s.clarity);
    u.seaAbsorb.value.fromArray(optics.absorb);
    u.seaScatter.value.fromArray(optics.scatter);
    u.extinction.value.fromArray(optics.extinction);
    u.seaBody.value.fromArray(optics.body);
    // Water behind shelter can be of another type, usually greener.
    const inshore=this.bed?.inshore?seaOptics(this.bed.inshore,s.clarity):optics;
    u.inshoreAbsorb.value.fromArray(inshore.absorb);
    u.inshoreScatter.value.fromArray(inshore.scatter);
    u.inshoreBody.value.fromArray(inshore.body);
    u.seaTint.value.fromArray(optics.reflectance);
    // Light that has crossed a crest or a cloud of bubbles keeps the bands
    // that a metre and a half of this water lets through.
    const pass=optics.absorb.map(a=>Math.exp(-1.5*a));
    u.crestTint.value.fromArray(pass).multiplyScalar(.45);
    const top=u.waveTopTint.value;
    if(s.waveTopColor==='auto')top.fromArray(pass);
    else top.set(s.waveTopColor);
    this.topSwatch='#'+top.getHexString();
    top.multiplyScalar(s.waveTopGain);
    u.waveTopThreshold.value=s.waveTopThreshold;
    u.waveReach.value=clamp(s.reach,0,2);
    const shallow=!!this.bed||usesSandbanks(s), islands=shallow&&!this.bed&&s.islands!==false;
    const depth=clamp(s.bankDepth,.1,12);
    const bedChanged=shallow!==!!u.shallows.value||islands!==u.islandsOn.value||
      (shallow&&depth!==u.bankDepth.value);
    if(bedChanged)this.interaction.cancelWork?.();
    u.shallows.value=shallow?1:0;
    u.islandsOn.value=islands;
    u.lensActivity.value=smoothstep(state.wave+.06*s.wind,.01,.23);
    u.bankDepth.value=depth;
    u.waterIOR.value=clamp(s.ior,1.30,1.40);
    if(shallow&&!this.bed)u.bedMap.value=this.demoBed??=bankTexture();
    u.capStrength.value=clamp(s.whitecaps,0,2);
    u.foamHeight.value=clamp(s.foamHeight,0,12);
    u.foamScale.value.set(clamp(s.foamOpacity,0,1),clamp(s.wakeFoam,0,2),clamp(s.hullFoam,0,2));
    u.peakPeriod.value=state.period;
    // The local height, velocity and spray solvers use exactly the same
    // profile as the mesh. Preserve the original linear setting at zero.
    const sharp=clamp(s.crestShape,0,2),base=.232+.069*clamp(state.choppiness,0,1);
    u.crestBias.value=base*Math.min(1,sharp)+(.46-base)*Math.max(0,sharp-1);
    u.causticGain.value=clamp(s.causticGain,0,2);
    u.crossRipples.value=clamp(s.crossRipples,0,2);
    u.normalIntensity.value=clamp(s.normalIntensity,0,2);
    u.normalFlow.value.set(s.normalSpeed,s.normalScale,s.normalDirection*Math.PI/180,s.normalCross);
    u.trailFoam.value.set(s.crestAmount,s.crestDrift,s.crestBreakup);
    u.shoreFoam.value=clamp(s.shoreFoam,0,2);
    this.water.material.transparent=!!s.xray;
    this.water.material.depthWrite=!s.xray;
    const windAngle=(s.windDirection??s.direction)*Math.PI/180;
    u.windDir.value.set(Math.sin(windAngle),-Math.cos(windAngle));
    if(!spectrumChanged) {
      if(bedChanged)this._fitSpectrum(this._referenceDepth(),this._waveX,this._waveZ);
      else{this._fitCrests();this._windSea()}
      this._sunlight();
      return;
    }
    const angle=state.direction*Math.PI/180;
    u.swellDir.value.set(Math.sin(angle),-Math.cos(angle));
    const prior=new Map(this.components.map(c=>[c.id,c]));
    this.components=waveLayers(s).filter(layer=>!this.waveworks||layer.i!==0).flatMap(layer=>makeSpectrum(layer,prior));
    u.waveCount.value=this.components.length;
    // In deep water, so that crossing a shoal does not redraw the wind sea.
    this.finestSwell=Math.max(0,...this.components.map(c=>c.deepA>0?c.natural**2/G:0));
    for(let i=this.components.length;i<MAX_WAVES;i++){
      this.harmonics.set([1,0,0,0],4*i);
      this.orbital.set([1,0],2*i);
    }
    // Varying the swell mix changes amplitudes only. Keep the integrated
    // phase and smoothed depth while crossing a shoal, even far offshore.
    this._fitSpectrum(seaChanged||bedChanged?this._referenceDepth():this.waveDepth);
    this._sunlight();
  }

  // A local plane-wave approximation. Use a smoothed depth near the hull
  // for dispersion, and the actual local depth for wetting and breaking.
  _referenceDepth(x=this._waveX,z=this._waveZ,r=this._waveRadius) {
    if(!this.uniforms.shallows.value)return Infinity;
    if(this.region)return Math.max(1,bedElevation(this.region,x,z));
    const centre=Math.max(0,-this.bedHeight(x,z));
    if(!r)return Math.max(.1,centre);
    return Math.max(.1,.5*centre+.125*(Math.max(0,-this.bedHeight(x-r,z))+
      Math.max(0,-this.bedHeight(x+r,z))+Math.max(0,-this.bedHeight(x,z-r))+
      Math.max(0,-this.bedHeight(x,z+r))));
  }

  // The worker can predict dispersion without advancing the visible sea.
  nextDepth(body,dt,reset=this._waveTime===null||this.time<this._waveTime){
    const depth=this._referenceDepth(body.pos.x,body.pos.z,clamp(.24*(body.length||0),0,6));
    if(reset||depth===this.waveDepth||!(dt>0&&Number.isFinite(depth)&&Number.isFinite(this.waveDepth)))return depth;
    const value=lerp(this.waveDepth,depth,1-Math.exp(-dt/(this.region?7:.22)));
    return Math.abs(value-this.waveDepth)<1.e-7?this.waveDepth:value;
  }

  prepareStep(body,dt=0) {
    const x=body.pos.x,z=body.pos.z,reset=this._waveTime===null||this.time<this._waveTime;
    const midX=.5*(x+this._waveX),midZ=.5*(z+this._waveZ);
    const depth=this.nextDepth(body,dt,reset);
    this._waveX=x; this._waveZ=z; this._waveTime=this.time;
    this._waveRadius=clamp(.24*(body.length||0),0,6);
    if(reset)for(const c of this.components)c.shift=0;
    if(!reset&&depth===this.waveDepth)return;
    this._fitSpectrum(depth,reset?0:midX,reset?0:midZ);
  }

  _fitSpectrum(depth,anchorX=0,anchorZ=0) {
    const s=this.conditions,u=this.uniforms;
    this.waveDepth=depth;
    this.waveRevision=(this.waveRevision??0)+1;
    this.peakWavelength=TAU/waveNumber(TAU/Math.max(.4,this.state.period),Math.min(depth,this.state.depth));
    let variance=this.waveworks?(this.waveworks.height/4)**2:0;
    for(const c of this.components){
      const h=Math.min(depth,c.depth);
      c.k=waveNumber(c.natural,h);
      const kx=c.k*c.dx,kz=c.k*c.dz;
      // Integrate k·dx along the boat track. Changing k without correcting
      // the origin would jump the wave phase by Δk times the world position.
      c.shift=(c.shift+(c.kx-kx)*anchorX+(c.kz-kz)*anchorZ)%TAU;
      c.kx=kx; c.kz=kz;
      const kh=c.k*h;
      c.orbit=1; c.a=c.deepA;
      if(kh<20){
        // Conserve energy flux a² Cg in each incident frequency band.
        // Linear theory gives horizontal / vertical orbit ratio coth(kh).
        const cg=.5*c.natural/c.k*(1+2*kh/Math.sinh(2*kh));
        c.a*=Math.sqrt((.5*G/c.natural)/cg);
        c.orbit=1/Math.tanh(kh);
      }
      if(this.state.steepness>0)c.orbit*=c.steepness/this.state.steepness;
      variance+=.5*c.a*c.a;
    }
    const hs=4*Math.sqrt(variance);
    const limit=hs>0?Math.min(1,breaker*depth/hs):1;
    this.localHs=u.localHs.value=hs*limit;
    if(this.waveworks)this.waveworks.limit=limit;
    let steepSum=0;
    this.components.forEach((c,i)=>{
      c.a*=limit; steepSum+=c.a*c.k*c.orbit;
      this.harmonics[4*i]=c.kx;
      this.harmonics[4*i+1]=c.kz;
      this.harmonics[4*i+2]=c.a;
      this.orbital[2*i]=c.orbit;
      this.orbital[2*i+1]=c.omega;
    });
    this.chop=Math.min(this.state.steepness,.85/Math.max(1.e-9,steepSum));
    u.chop.value=this.chop;
    this._fitCrests();
    this.shortest=Math.max(0,...this.components.map(c=>c.a>0?c.k:0));
    this.swellField.fit(this.components,u.windDir.value);
    this._windSea();
    this.lastTime=NaN;
  }

  // The tiles carry every wave that the Gerstner layers do not.
  _windSea(){
    const s=this.conditions,u=this.uniforms;
    const wind=Math.max(0,s.wind),flat=!wind&&!this.state.wave;
    this.waves.set(windSea({wind,wave:this.state.wave,cut:this.finestSwell??0,spread:s.spread??1,choppiness:this.state.choppiness}),
      .55+.75*this.state.choppiness,{scale:clamp(s.normalScale,.2,5),turn:s.normalDirection*Math.PI/180});
    const chop=clamp(s.detail,0,1.5),ripples=clamp(s.microWaves,0,2);
    u.bandGain.value.set(chop,chop,Math.sqrt(chop*ripples),ripples);
    if(flat)u.bandGain.value.set(0,0,1,1);
    // How strongly the breaking waves squeeze the surface, as a standard
    // deviation. The slope variance times the sideways motion gives it.
    const a=u.bandAlong.value,b=u.bandAcross.value,own=u.swellSpread.value;
    const spread=Math.sqrt((own.x+own.y)*this.chop**2+chop*chop*this.waves.chop**2*(a.x+b.x+a.y+b.y));
    u.breakSpread.value=Math.max(.01,spread);
    u.breakLimit.value=breakingLimit({wind,spread,strength:clamp(s.whitecaps,0,2),threshold:s.crestThreshold});
    u.squeezeGain.value=this.waves.chop;
  }

  // The part of the squeeze that a picture with this texel can show.
  squeezeSeen(texel){
    const u=this.uniforms,a=u.bandAlong.value,b=u.bandAcross.value,g=u.bandGain.value,own=u.swellSpread.value;
    const kept=(from,to)=>1-smoothstep(Math.log2(texel),from,to),w=this.waves.chop**2,long=(own.x+own.y)*this.chop**2;
    const first=g.x*g.x*w*(a.x+b.x),second=g.y*g.y*w*(a.y+b.y);
    return Math.sqrt((long*kept(own.z,own.w)+first*kept(u.bandFrom.value.x,u.bandTo.value.x)
      +second*kept(u.bandFrom.value.y,u.bandTo.value.y))/Math.max(1e-9,long+first+second));
  }

  _fitCrests(){
    const s=this.conditions,u=this.uniforms;
    const fit=fitCrests(this.components,clamp(s.crestShape,0,2),u.choppiness.value,this.chop,u.nearCrest.value);
    this.crestBias=fit.x;
    this.crestScale=Math.sqrt(1-fit.x*fit.x);
    this.crestPack=fit.y;
    this.crestCoupling=fit.z;
    this.crestNorm=fit.w;
    this.lastTime=NaN; // the next query loads the new profile
  }

  setClouds(tex,deck=false,eagle=false) {
    this.uniforms.eagleDome.value=eagle;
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
      c.phase=(c.initial+c.shift-c.omega*this.time)%TAU;
      this.harmonics[4*i+3]=c.phase;
    }
    this.query.load(this.localHs>0?this.components:[],{chop:this.chop,bias:this.crestBias,scale:this.crestScale,
      pack:this.crestPack,coupling:this.crestCoupling,norm:this.crestNorm,maxWaveK:this.shortest??0});
  }

  // Evaluate the Gerstner surface forward in material coordinates at
  // emission time. This avoids an inverse solve for each spray candidate.
  // The trace of the curvature and the horizontal Jacobian distinguish
  // a peaked, converging ridge from a high but flat area or a trough.
  crestPoint(qx,qz,age,out,track=false,flank=false) {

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
    const Q=this.chop,bias=this.crestBias,scale=this.crestScale;
    const pack=this.crestPack,coupling=this.crestCoupling,norm=this.crestNorm;
    let x=qx,z=qz,h=0,vx=0,vy=0,vz=0,jxx=1,jxz=0,jzz=1,curvature=0;
    let gx=0,gz=0,h2=0,hv=0,hc=0;
    let hx=0,hz=0,wx=0,wz=0,travel=0,weight=0;
    for(const c of this.components){
      const t=(c.kx*qx+c.kz*qz+c.phase+c.omega*age)*(8192/TAU);
      const base=Math.floor(t),f=t-base,si=base&8191,ci=(base+2048)&8191;
      const cosine=SINE[ci]+f*(SINE[ci+1]-SINE[ci]);
      const sine=SINE[si]+f*(SINE[si+1]-SINE[si]);
      const a=c.a*cosine,b=c.a*sine;
      const inv=1/(1+bias*bias-2*bias*cosine);
      const derivative=scale*scale*scale*inv*inv;
      const line=c.a*scale*inv*(cosine-bias);
      const grad=b*derivative;
      const bend=c.k*c.k*derivative*(a-4*bias*inv*b*sine);
      h+=line;curvature+=bend;vy+=grad*c.omega;
      gx+=grad*c.kx;gz+=grad*c.kz;
      h2+=line*line;hv+=line*grad*c.omega;
      hc+=line*bend-c.k*c.k*grad*grad;
      if(track){
        // Estimate the bearing and transport speed of this particular
        // ridge from the converging components, independent of wind.
        hx+=line*grad*c.kx;hz+=line*grad*c.kz;
        const w=Math.max(0,bend);
        wx+=w*c.dx;wz+=w*c.dz;
        travel+=w*c.omega/c.k;weight+=w;
      }
      const q=Q*c.orbit;
      const swing=b*(1+pack*(scale*inv-1));
      const rate=a+pack*(c.a*scale*inv*inv*((1+bias*bias)*cosine-2*bias)-a);
      x-=q*swing*c.dx;z-=q*swing*c.dz;
      vx+=rate*c.omega*c.dx*c.orbit;vz+=rate*c.omega*c.dz*c.orbit;
      jxx-=q*rate*c.kx*c.dx;jxz-=q*rate*c.kx*c.dz;jzz-=q*rate*c.kz*c.dz;
    }
    // Minus the material Laplacian includes the gradient cross terms.
    curvature=norm*(curvature+2*coupling*(h*curvature-gx*gx-gz*gz-hc));
    vy=norm*(vy+2*coupling*(h*vy-hv));
    h=norm*(h+coupling*(h*h-h2));
    const wind=this.waveworks?.active?this.waveworks.crest(this.time,x,z,age):null;
    if(wind){
      h+=wind.h;curvature+=wind.curvature;vy+=wind.vy;
      x+=wind.x;z+=wind.z;
    }
    if(!flank&&(h<=0||curvature<=0))return false;
    const depth=-this.bedHeight(x,z);
    if(depth<=0)return false;
    const gain=this._gain(x,z,depth);
    out.x=x;out.z=z;out.h=Math.min(h*gain,depth);
    out.vx=(vx*Q+(wind?.vx??0))*gain;out.vz=(vz*Q+(wind?.vz??0))*gain;out.vy=vy*gain;
    out.squeeze=(1-(jxx*jzz-jxz*jxz)*(1-(wind?.compression??0)))*gain;
    out.curvature=curvature*gain;
    if(track){
      const size=Math.hypot(wx,wz);
      if(size<1e-8)return false;
      out.dx=wx/size;out.dz=wz/size;out.speed=travel/weight;
      const along=gx*out.dx+gz*out.dz;
      out.slope=-gain*norm*(along+2*coupling*(along*h-hx*out.dx-hz*out.dz));
    }
    return true;
  }

  sample(x,z,out,wakeWeight=1) {
    const p=this.query.one;
    p.x[0]=x;p.z[0]=z;
    this.sampleMany(p,1,wakeWeight);
    out.h=p.h[0];out.vx=p.vx[0];out.vy=p.vy[0];out.vz=p.vz[0];
    return out;
  }

  // Height and water velocity at the first n columns of a WaterPoints. A hull
  // asks for all its corners in one call.
  sampleMany(p,n=p.size,wakeWeight=1) {
    if(this.lastTime!==this.time) this._phase();
    const ww=this.waveworks?.active?this.waveworks:null;
    this.query.solve(ww?this._undoWind(ww,p,n):p,n,p);
    if(this.grid||ww||this.uniforms.shallows.value>0)for(let i=0;i<n;i++)this._local(p,i,ww,wakeWeight);
    else if(wakeWeight)this.interaction.addMany(p,n,wakeWeight);
    return p;
  }

  // The SDK applies the final lateral displacement. Undo it before
  // solving the optional Gerstner overlays at the same material point.
  _undoWind(ww,p,n) {
    const q=new WaterPoints(n);
    for(let i=0;i<n;i++){
      const d=ww.read(this.time,p.x[i],p.z[i]);
      q.x[i]=p.x[i]-d[0];q.z[i]=p.z[i]-d[1];
    }
    return q;
  }

  // Bed, beaches and an external height patch change the open sea by place.
  _local(p,i,ww,wakeWeight) {
    const x=p.x[i],z=p.z[i],g=this.grid,out=this._point??={};
    const blend=g?smoothstep(.5-Math.max(Math.abs(x-g.x),Math.abs(z-g.z))/g.span,0,.08):0;
    const depth=blend===1?Infinity:Math.max(0,-this.bedHeight(x,z));
    if(!depth&&!blend){p.h[i]=p.vx[i]=p.vy[i]=p.vz[i]=0;return}
    let h=0,vx=0,vy=0,vz=0;
    if(blend<1&&this.localHs>0){
      h=p.h[i];vx=p.vx[i];vy=p.vy[i];vz=p.vz[i];
      if(ww){
        const d=ww.read(this.time,x,z);
        h+=ww.limit*d[2];
        vx+=60*ww.limit*d[3];vz+=60*ww.limit*d[4];vy+=60*ww.limit*d[5];
      }
      if(depth<Infinity){
        const gain=this._gain(x,z,depth);
        h*=gain;vx*=gain;vy*=gain;vz*=gain;
      }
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
    if(wakeWeight)this.interaction.add(x,z,out,wakeWeight);
    if(depth<Infinity)out.h=lerp(clamp(out.h,-.95*depth,depth),out.h,blend);
    p.h[i]=out.h;p.vx[i]=out.vx;p.vy[i]=out.vy;p.vz[i]=out.vz;
  }

  _sunlight() {
    const {hour,xray}=this.conditions;
    const u=this.uniforms;
    const at=sunPosition(hour,this.sunPath),h=at.y;
    u.cloudAir.value.z=h;
    const day=u.day.value=smoothstep(h,-.21,.38);
    const dusk=u.dusk.value=1-smoothstep(Math.abs(h),.018,.366);
    const night=u.night.value=1-smoothstep(h,-.21,-.055);
    const sun=u.sun.value.set(at.x,h,at.z);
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
    // Solar attenuation already colours the beam. As cloud thickens,
    // move energy from the directional source to a softer sky dome.
    const cover=clamp(u.cloudAir.value.y,0,1);
    const high=smoothstep(h,.02,.65);
    const direct=(.19+.13*night)+(2.26+1.00*high)*beamWeight;
    this.directBase=xray?.8:direct*(1-.94*cover);
    this.light.intensity=this.directBase;
    const sky=this.skyLight;
    const warm=dusk*(1-cover),water=u.seaTint.value;
    sky.color.setRGB(.49+.12*day+.24*cover+.20*warm,.666+.10*day+.13*cover-.046*warm,1-.21*warm);
    // Diffuse return depends on the water palette and loses saturation
    // under cloud. Keep a little neutral skylight in the shaded footwell.
    const haze=.14+.102*cover;
    sky.groundColor.setRGB(haze+.42*Math.sqrt(Math.max(water.x,0)),
      haze+.56*Math.sqrt(Math.max(water.y,0)),haze+.68*Math.sqrt(Math.max(water.z,0)));
    this.skyBase=xray?1.34:.142+day*(.98+.38*cover)+.132*warm;
    sky.intensity=this.skyBase;
    if(this.scene.environment===this.probe) {
      this.scene.environmentIntensity=xray?.12:.046+(.69-.22*cover)*day;
      this.scene.environmentRotation.y=Math.atan2(at.x,at.z);
    }
  }

  // A mirrored camera creates localized vessel reflections. Oblique near
  // clipping rejects objects below the local water plane. The sky is shaded
  // separately so its radiance follows the perturbed reflection direction.
  _reflect(camera,renderer) {
    const u=this.uniforms, scene=this.scene;
    u.mirrorOn.value=false;
    if(!this.sceneCopy)u.underOn.value=false;
    if(!renderer||this.conditions.xray||!camera.isPerspectiveCamera) return;
    if(this.hardware===undefined)this.hardware=this.mapRenderer?this.device.hardware:graphicsDevice(renderer).hardware;
    // Match the mirror plane to the local mean at the hull. Screen-space
    // refraction uses a separate colour and depth sample of the actual boat.
    const level=u.mirrorLevel.value;
    const side=u.eyeDepth.value>0?-1:1;
    if((camera.position.y-level)*side<=.05)return;
    if(!this.target) {
      this.target=colourTarget(1,1,this.format);
      u.mirrorMap.value=this.target.texture;
      if(!this.sceneCopy){
        this.underwater=colourTarget(1,1,this.format,true);
        u.underMap.value=this.underwater.texture;
        u.underDepth.value=this.underwater.depthTexture;
      }
      this._sizeViews();
    }
    const cam=this.reflectionCam;
    cam.position.copy(camera.position); cam.position.y=2*level-camera.position.y;
    cam.up.set(0,1,0).applyQuaternion(camera.quaternion); cam.up.y*=-1;
    camera.getWorldDirection(this.look); this.look.y*=-1;
    cam.lookAt(this.look.add(cam.position));
    cam.updateMatrixWorld();
    cam.projectionMatrix.multiplyMatrices(mirrorProjection,camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    u.mirrorVP.value.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    const plane=this.plane.setComponents(0,side,0,.032-side*level).applyMatrix4(cam.matrixWorldInverse);
    const clip=this.clip.set(...plane.normal,plane.constant);
    // The far corner opposite the plane keeps the far end of the depth range.
    const reversed=renderer.capabilities?.reversedDepthBuffer===true;
    const far=this.corner.set(Math.sign(clip.x),Math.sign(clip.y),reversed?0:1,1).applyMatrix4(cam.projectionMatrixInverse);
    clip.multiplyScalar((reversed?-1:2)/clip.dot(far));
    const projection=cam.projectionMatrix.elements;
    for(let i=0;i<4;i++) projection[4*i+2]=clip.getComponent(i)+(reversed?1:-1)*projection[4*i+3];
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
      this.pass='mirror';
      renderPlanar(scene,renderer,cam,this.planarParts);
      u.mirrorOn.value=true;
      if(!this.sceneCopy&&Math.abs(camera.position.y-level)<95){
        this.pass='refraction';
        u.cameraRange.value.set(camera.near,camera.far);
        renderer.setRenderTarget(this.underwater);
        if(!renderer.autoClear)renderer.clear();
        renderer.render(scene,camera);
        u.underOn.value=true;
      }
    } finally {
      this.pass='';
      scene.background=background;
      renderer.setRenderTarget(target); renderer.setClearColor(this.clearColor,alpha);
      renderer.shadowMap.autoUpdate=automatic;
      this.water.visible=this.sky.visible=true;
    }
  }

  draw(camera,boatPosition,renderer,boat,visualTime=this.time) {
    if(renderer)applyWaterFilter(this,renderer);
    if(this.lastTime!==this.time) this._phase();
    this.visualTime=visualTime;
    const p=boatPosition || camera.position,u=this.uniforms;
    this.light.target.position.copy(p);
    this.light.position.copy(p).addScaledVector(this.uniforms.keyDir.value,57);
    // Keep foam and inspection colours in physical units when a new
    // spacing changes the width of the field independently of the hull.
    u.responseScale.value=this.interaction.sourceScale??1;
    if(camera?.position)u.cloudEye.value.copy(camera.position);
    const extent=boat ? Math.hypot(.5*boat.length+Math.abs(boat.cg[2]),.5*boat.beam+Math.abs(boat.cg[0])):6;
    u.hullZone.value.set(p.x,p.z,extent,extent+Math.max(4,extent*.72));
    this._place(camera?.position??p,p,extent,camera);
    u.eyeDepth.value=0;
    // Keep CPU query phases at physics time. Only the displayed surface
    // and its maps use the configurable animation clock.
    u.time.value=visualTime;
    this.waveworks?.draw(visualTime);
    if(visualTime!==this.time){
      const display=this.displayLines??=new Float32Array(this.harmonics.length);
      display.set(this.harmonics);
      this.components.forEach((c,i)=>{display[4*i+3]=(c.initial+c.shift-c.omega*visualTime)%TAU});
      u.harmonics.value=display;
    }else u.harmonics.value=this.harmonics;
    if(renderer&&!this.conditions.xray){
      const eye=camera.position;
      u.eyeDepth.value=this.interior.contains(eye)?0:Math.max(0,this.sample(eye.x,eye.z,this.level).h-eye.y);
      u.mirrorLevel.value=this.sample(p.x,p.z,this.level).h;
      this.waves.update(visualTime,this.conditions.normalSpeed);
      this.passes??=new ScreenPasses(renderer);
      if(this.fieldTime!==visualTime||this.fieldEye?.distanceTo(eye)>.02*u.swellSide.value){
        this.swellField.render(this.passes,eye);
        this.fieldTime=visualTime;(this.fieldEye??=new THREE.Vector3()).copy(eye);
      }
      this._anchorField();
      if(this.localHs>0||u.wind.value>0)this.crests.update(this.passes,this,eye,visualTime);
      this.crests.place(u.anchor.value,u.windDir.value);
    }
    // Diffuse return from the column keeps underwater geometry readable.
    // The driving light above the water retains its physical direction.
    if(u.eyeDepth.value>0)this.skyLight.groundColor.setRGB(1.,1.64,1.96);
    else this.skyLight.groundColor.setRGB(.23,.36,.46);
    this.weather.update(this.time,this.conditions.xray);
    this.skyLight.intensity=this.skyBase+3.1*u.flash.value;
    this.light.intensity=this.directBase+1.1*u.flash.value;
    // The display pipeline balances sun, sky and probe in one place.
    this.relight?.();
    const power=(light,out)=>out.set(light.color.r,light.color.g,light.color.b).multiplyScalar(light.intensity);
    power(this.light,u.sunPower.value);
    if(this.daylight)u.skyPower.value.copy(this.daylight.sky);else power(this.skyLight,u.skyPower.value);
    if(renderer&&!this.conditions.xray)this.air.update(u.sun.value.y,this.conditions.haze??1);
    this._reflect(camera,renderer);
    u.cloudShadow.value=!!(renderer&&!this.conditions.xray&&u.hasClouds.value&&!u.clearSky.value&&u.sun.value.y>.002);
    if(u.cloudShadow.value){
      this.occlusion??=new SunMask(u,this.hardware);
      this.occlusion.render(renderer);
      u.sunMask.value=this.occlusion.target.texture;
    }
    if(renderer&&!this.conditions.xray)this.reflectedSky.render(renderer);
  }

  // Shader coordinates count from a corner near the eye. A float keeps seven
  // digits, a ripple ten kilometres from the start line would lose its shape.
  _place(eye,hull,radius,camera){
    const u=this.uniforms,a=u.anchor.value;
    a.set(Math.round(eye.x/anchorStep)*anchorStep,Math.round(eye.z/anchorStep)*anchorStep);
    const near=u.gridEye.value.set(eye.x-a.x,eye.y,eye.z-a.y);
    let view=null;
    if(camera?.projectionMatrix)view=(this.viewProjection??=new THREE.Matrix4())
      .multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const high=.6+1.3*(this.localHs||0)+(this.grid?4:0)+(this.interaction.active?1.5:0);
    this.seaGrid.update(near,{x:hull.x-a.x,z:hull.z-a.y,radius},high,a,view);
    // Where each turned tile has this corner.
    const w=u.windDir.value,span=u.bandSpan.value,turn=u.bandTurn.value;
    const x=a.x*w.x+a.y*w.y,y=w.x*a.y-w.y*a.x;
    for(let i=0;i<8;i++){
      const t=turn.getComponent(i&3)+(i>3?u.crossTurn.value:0),c=Math.cos(t),s=Math.sin(t),k=span.getComponent(i&3);
      const f=v=>{const r=v*k+.137*i;return r-Math.floor(r)};
      u.bandOrigin.value[i].set(f(c*x+s*y),f(c*y-s*x));
    }
  }
  _anchorField(){
    const u=this.uniforms,a=u.anchor.value,centres=this.swellField.centres;
    for(let i=0;i<swellLayers;i++)u.swellCentre.value[i].set(centres[i].x-a.x,centres[i].y-a.y);
  }

  render(camera,renderer){
    if(this.uniforms.eyeDepth.value>0){
      this.column??=new WaterColumn(this.uniforms,this.format);
      this.column.render(renderer,this.scene,camera,this.sky);
    }else renderer.render(this.scene,camera);
  }

  dispose() {
    this.waveworks?.dispose();
    this.scene.remove(this.light,this.light.target,this.skyLight,this.sky,this.water);
    if(this.scene.environment===this.probe) this.scene.environment=null;
    this.underwater?.dispose();
    this.column?.dispose();
    this.occlusion?.dispose();this.air.dispose();this.weather.dispose();
    this.interaction.dispose();this.cutout.dispose();
    this.waves.dispose();this.swellField.dispose();this.crests.dispose();this.reflectedSky.dispose();this.passes?.dispose();
    this.uniforms.foamMap.value.dispose();
    this.demoBed?.dispose();this.bedMap?.dispose();
    this.target?.dispose(); this.light.shadow.dispose();
    this.probe?.dispose(); this.uniforms.detailMap.value.dispose();
    this.setGrid(null);
    for(const o of [this.water,this.sky]) { o.geometry.dispose(); o.material.dispose(); }
  }
}
