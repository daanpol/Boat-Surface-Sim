import * as T from 'three';
import {sunVisibility} from './sun-mask.js';
import {depthGLSL} from './scene-depth.js';
import {skyGLSL,airGLSL,airAheadGLSL} from './atmosphere.js';
import {sunFieldGLSL,sunFieldUniforms} from './sun-field.js';

// Local sea fog is a second medium beneath the free atmosphere. The
// artist control is cubic so the low end spans many kilometres of visibility.
export function fogExtinction(amount){
  return .038*T.MathUtils.clamp(amount,0,1)**3; // metres^-1 at sea level
}

// A small tile of reproducible 3D value noise. Each octave is advected
// in world space, including through a camera cut. The texture's third
// coordinate is height, not time.
function turbulence(){
  const n=48,data=new Uint8Array(n**3);
  let seed=8735;
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    data[i]=seed>>>24;
  }
  const texture=new T.Data3DTexture(data,n,n,n);
  texture.format=T.RedFormat;
  texture.wrapS=texture.wrapT=texture.wrapR=T.RepeatWrapping;
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

const fragment=/* glsl */`
${depthGLSL}
varying vec2 uvAir;
uniform highp sampler3D vapour;
uniform sampler2D opaqueDepth;
uniform mat4 invProject,eyeToWorld;
uniform vec3 sun,keyDir;
uniform vec2 windDir;
uniform float wind,time,day,dusk,night,flash,overcast,shaftPower;
uniform int samples;
${sunVisibility}
${skyGLSL}
${airGLSL}
${airAheadGLSL}
${sunFieldGLSL}
float fogField(vec3 point){
  vec3 q=point.xzy;
  q.xy-=windDir*(time*wind*.81);
  q.z*=3.4;
  vec3 uv=q/2890.;
  float a=textureLod(vapour,uv,0.).x;
  float b=textureLod(vapour,uv*3.13+.021*a+vec3(.18,.37,.09),0.).x;
  float c=textureLod(vapour,uv*9.31+.024*b,0.).x;
  return .37+1.26*smoothstep(.15,.85,.58*a+.29*b+.13*c);
}
void main(){
  float z=texture2D(opaqueDepth,uvAir).x;
  vec4 p=invProject*vec4(uvAir*2.-1.,clipDepth(z),1.);
  vec3 view=normalize(mat3(eyeToWorld)*p.xyz);
  vec3 eye=eyeToWorld[3].xyz;
  bool open=nearness(z)<=0.;
  // Stop at the visible surface. A sky ray leaves the boundary layer after
  // several scale heights. The clean air above it is part of the sky itself.
  float limit=open?min(60000.,6.*airHeight/max(.02,view.y)):min(170000.,length(p.xyz)/max(p.w,1e-9));
  float thick=airMedium.x*exp(-max(0.,eye.y)/airMedium.y);
  if(view.y<.03)limit=min(limit,max(14./max(1.e-5,thick),200.)+(open?0.:step(thick,.001)*limit));
  float mu=clamp(dot(view,sun),-1.,1.);
  float lowSun=smoothstep(.0,.053,sun.y);
  float shaft=cloudShadow?shaftPower:0.;
  vec3 skyAhead=open?vec3(0.):airAhead(view);
  float T=1.;
  vec3 clean=vec3(1.);
  float litPath=0.,fullPath=0.;
  vec3 inscatter=vec3(0.);
  // Keep the jitter fixed to avoid temporal shimmer and make a paused
  // trial reproducible. Quadratic spacing resolves the spray layer.
  float offset=.39+.22*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float stepSize=1./float(samples);
  for(int j=0;j<32;j++){
    if(j>=samples||T*clean.g<.003)break;
    float a=float(j)*stepSize,b=a+stepSize;
    float ds=limit*(b*b-a*a);
    float along=limit*a*a+ds*offset;
    vec3 loc=view*along;
    float h=max(0.,eye.y+loc.y+along*along*6.7e-8);
    float low=exp(-h/airMedium.y);
    float fog=airMedium.x*low;
    if(fog*ds>.00003)fog*=fogField(eye+loc);
    float haze=airMedium.z*exp(-h/airHeight);
    float sigma=max(1e-9,fog+haze);
    float trans=exp(-sigma*ds);
    // Sample the cloud transmission and the shadow of the ridges at the
    // sunward end of the light path for each slice.
    float ridge=ridgeOpen(eye+loc),lit=ridge;
    if(shaft>.0){
      float gate=incidentSun(loc,eye.y);
      // The clear-sky table assumes an unobstructed sun. Integrate the
      // fraction of that light which reaches the boundary layer along
      // this particular ray. Use the same cloud holes as the wave faces.
      float pathWeight=T*ds*exp(-h/670.)*(1.-smoothstep(455.,550.,h));
      litPath+=pathWeight*gate;
      fullPath+=pathWeight;
      lit*=max(.03,1.+min(1.,shaft)*(gate-1.));
    }
    // Sunlight itself crosses the fog bank on its way down.
    lit*=lowSun*exp(-airMedium.x*airMedium.y*low/max(.032,sun.y));
    vec3 source=(fog*fogSource(mu,lit)+haze*hazeSource(mu,lit))/sigma;
    inscatter+=clean*(T*(1.-trans))*source;
    if(!open){
      vec3 thin=exp(-ds*(vec3(5.802e-6,13.558e-6,33.1e-6)*exp(-h/8000.)+4.44e-6*airMedium.w*exp(-h/1200.)));
      // In the shade of a ridge the air keeps only the light of the sky.
      inscatter+=clean*(1.-thin)*T*skyAhead*(.42+.58*ridge);
      clean*=thin;
    }
    T*=trans;
  }
  if(fullPath>1.){
    float visibility=litPath/fullPath;
    float reach=(1.-exp(-fullPath*.00085))*smoothstep(20.,165.,fullPath);
    float amount=shaft*reach*lowSun*(1.-overcast)*smoothstep(.41,.97,mu)
      *smoothstep(.000006,.00003,airMedium.x+airMedium.z);
    // The sky already includes direct forward scattering. Add only
    // the contrast caused by a partially obscured sun. A clear path
    // must not brighten the entire frame as a cloud drifts away.
    float shade=min(.64,amount*.41*(1.-visibility));
    T*=1.-shade;
    inscatter*=1.-.77*shade;
    float contrast=visibility*(1.-visibility);
    inscatter+=airSun*(.036*hazePhase(mu)+.020)*contrast*amount;
  }
  gl_FragColor=vec4(inscatter,T);
}
`;

// Respect depth discontinuities at the silhouette. Filter colour and
// optical transmission together. A sub-pixel mast can have no matching
// neighbour, so correct that case by the actual ray length at full resolution.
// The clean air takes each colour by its own amount, which the small buffer
// cannot hold: that factor is computed here.
export const airResolve=/* glsl */`
uniform bool airEnabled;
uniform sampler2D airVolume;
uniform vec2 airSize;
uniform float nearOverRange;
uniform mat4 invProject,eyeToWorld;
${airGLSL}
vec3 aerial(vec3 scene){
  if(!airEnabled)return scene;
  float stored=texture2D(sceneDepth,tex).r;
  float dz=nearness(stored)+nearOverRange;
  vec2 q=tex*airSize-.5,origin=floor(q),f=fract(q);
  vec4 result=vec4(0.);
  float weights=0.;
  for(int i=0;i<4;i++){
    vec2 side=vec2(float(i%2),float(i/2));
    vec2 uv=(origin+side+.5)/airSize;
    vec2 w=mix(1.-f,f,side);
    float depth=nearness(texture2D(sceneDepth,uv).r)+nearOverRange;
    float ratio=depth/max(1e-9,dz);
    float delta=4.*(1.-min(ratio,1./ratio));
    float weight=(w.x*w.y+.00001)/(1.+delta*delta*delta*delta);
    vec4 air=texture2D(airVolume,uv);
    if(abs(ratio-1.)>.11){
      float trans=pow(max(air.a,.0001),clamp(ratio,.00001,50.));
      air.rgb*=min(12.,(1.-trans)/max(.00001,1.-air.a));
      air.a=trans;
    }
    result+=weight*air;
    weights+=weight;
  }
  result/=weights;
  if(nearness(stored)>0.){
    vec4 p=invProject*vec4(tex*2.-1.,clipDepth(stored),1.);
    vec3 ray=mat3(eyeToWorld)*(p.xyz/p.w);
    scene*=exp(-cleanDepth(eyeToWorld[3].y,eyeToWorld[3].y+ray.y,length(ray)));
  }
  return scene*result.a+result.rgb;
}
`;

export class AirVolume{
  constructor(format,shared){
    this.target=new T.WebGLRenderTarget(1,1,{depthBuffer:false,type:format.type,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false});
    this.target.texture.name='Integrated airlight and transmittance';
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const U=value=>({value});
    // Shared with the final resolve, the water and anything translucent.
    this.medium={airMedium:U(new T.Vector4(0,55,0,1)),airHeight:U(370),airSun:U(new T.Vector3()),airSky:U(new T.Vector3()),airBody:U(new T.Vector3()),airFill:U(new T.Vector3()),airFog:U(new T.Vector3())};
    const u=this.uniforms={...this.medium,...sunFieldUniforms,vapour:U(turbulence()),invProject:U(null),eyeToWorld:U(null),
      opaqueDepth:U(null),shaftPower:U(1),samples:U(20),
      // Read by the spray passes, which know the older names.
      mistExt:U(0),heightScale:U(55),aerosolExt:U(0)};
    for(const k of ['solarBeam','skyRadiance','sun','keyDir','flash','overcast','wind','windDir','time','day','dusk','night','cloudShadow','sunMask'])u[k]=shared[k];
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Sea fog and crepuscular rays',uniforms:u,fragmentShader:fragment,
      vertexShader:`varying vec2 uvAir;
        void main(){uvAir=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
    }));
    this.mesh.frustumCulled=false;
  }
  // light: the balance of daylight.js. Runs before the scene, because the sea
  // reads the same medium in its reflections.
  prepare(sea,light){
    const u=this.uniforms,s=sea.conditions,{airMedium,airSun,airFill,airFog}=this.medium;
    // A valley or a bay may bring its own haze: {extinction, height}.
    const place=sea.placeAir;
    u.aerosolExt.value=place?place.extinction*(s.haze??1):.000003+(s.haze??1)*(.000012+.0000012*sea.uniforms.wind.value);
    this.medium.airHeight.value=place?.height??370;
    u.mistExt.value=fogExtinction(s.fog??.12)+.000024*(s.rain??0);
    u.heightScale.value=s.fogHeight??55;
    u.shaftPower.value=s.rays??1;
    airMedium.value.set(u.mistExt.value,u.heightScale.value,u.aerosolExt.value,s.haze??1);
    const {sun,sky,body}=light,high=Math.max(0,sea.uniforms.sun.value.y);
    airSun.value.copy(sun);this.medium.airSky.value.copy(sky);this.medium.airBody.value.copy(body);
    // Half the sphere sees the sky, the other half the sea.
    airFill.value.copy(sky).multiplyScalar(.159).addScaledVector(body,.5).addScaledVector(sun,.012*high);
    airFog.value.copy(sun).multiplyScalar(.42*high).add(sky).multiplyScalar(.27);
  }
  render(renderer,camera,depth,size,sea){
    const u=this.uniforms;
    const hardware=sea.hardware,scale=Math.min(hardware?.5:.333,Math.sqrt((hardware?240000:64000)/(size.x*size.y)));
    this.target.setSize(Math.max(1,Math.ceil(size.x*scale)),Math.max(1,Math.ceil(size.y*scale)));
    u.invProject.value=camera.projectionMatrixInverse;
    u.eyeToWorld.value=camera.matrixWorld;
    u.opaqueDepth.value=depth;
    u.samples.value=hardware?32:22;
    const old=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);
      renderer.render(this.mesh,this.camera);
    }finally{renderer.setRenderTarget(old)}
  }
  dispose(){
    this.target.dispose();this.uniforms.vapour.value.dispose();
    this.mesh.geometry.dispose();this.mesh.material.dispose();
  }
}
