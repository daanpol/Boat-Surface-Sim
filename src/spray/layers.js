import * as T from 'three';
import {dryInteriorGLSL} from '../dry-interior.js';
import {screenPass,flatCamera} from './parcels.js';
import {shapeGLSL,sunGLSL,viewGLSL,radianceGLSL,sceneGLSL,thinGLSL} from './shading.js';

import {sunFieldUniforms} from '../sun-field.js';

export const atlasColumns=8,atlasRows=4,atlasPeak=12,grainSize=512;

const cornerGLSL='vec2 cornerOf(){return vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;}\n';

// Travel of a point on the picture while the shutter is open, in metres on
// the plane of the parcel. Holds the motion of water and camera together.
const shutterGLSL=/* glsl */`
uniform mat4 priorView;    // view and projection of the last frame
uniform vec2 shutter;      // open time / frame time, frame time in s
vec2 exposure(vec3 world,vec3 velocity,vec4 now,float z){
  if(shutter.x<=0.)return vec2(0.);
  vec4 old=priorView*vec4(world-velocity*shutter.y,1.);
  if(old.w<.1||now.w<.1)return vec2(0.);
  return (now.xy/now.w-old.xy/old.w)*shutter.x*z/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
}`;

// Extinction and scale heights of the air pass. The background already holds
// its own airlight, so distance only takes contrast from the spray.
const airGLSL=/* glsl */`
uniform vec3 sprayAir;
float airClear(vec3 p,float distanceM){
  float height=max(0.,.5*(cameraPosition.y+p.y));
  return exp(-distanceM*(sprayAir.x*exp(-height/sprayAir.z)+sprayAir.y*exp(-height/370.)));
}`;

// One quad per parcel, stretched along its flight and along its motion blur.
const softVertex=/* glsl */`
${thinGLSL}
${shapeGLSL}
${sunGLSL}
#ifndef MIRROR
${viewGLSL}
#endif
${radianceGLSL}
${shutterGLSL}
${airGLSL}
${cornerGLSL}
uniform vec2 frame;        // size of the target in pixels
uniform vec3 thinning;
uniform int skip;          // draw every nth parcel with n times the water
out vec2 spot,tile,speck;
out vec2 glow;
out vec3 place;
out float range;
flat out vec4 body;        // optical depth, softness in m, mip bias, visibility (negative: mist)
flat out float rough;      // contrast of the grain
flat out vec2 sunSide;
void main(){
  gl_Position=offscreen;
  vec4 a,b,c,d;int kind;
  if(!parcelAt((gl_VertexID>>2)*skip,a,b,c,d,kind)||kind==DROP)return;
  float age=a.w,seed=seedOf(c),area=areaOf(kind,c,age)*float(skip);
  vec3 p=mat3(viewMatrix)*(a.xyz-cameraPosition);
  float z=-p.z;
  if(area<1e-6||z<.3)return;
  float r=radiusOf(kind,c,age),unit=2.*z/(frame.y*projectionMatrix[1][1]);
  vec4 now=projectionMatrix*vec4(p,1.);
  if(any(greaterThan(abs(now.xy),vec2(now.w+3.*r*projectionMatrix[1][1]))))return;
  // Many large, faint sprites cost much and look like few. The larger they
  // get on the picture, the fewer carry the same water.
  if(kind>=MIST){
    float keep=clamp(pow(90./max(1.,r/unit),2.),.10,1.),lot=fract(seed*517.);
    if(lot>keep)return;
    area*=smoothstep(keep,.8*keep,lot*step(keep,.999))/(.9*keep+.1*step(.999,keep));
  }

  // Fresh water follows the stream in the frame of the boat. Later, parcels
  // of one burst line up along their own path as the fast ones run ahead.
  vec3 course=mix(b.xyz-d.xyz,b.xyz,smoothstep(.03,.22,age));
  vec3 v=mat3(viewMatrix)*course;
  vec2 flow=v.xy-p.xy*(v.z/p.z);
  float speed=length(course);
  // Older water tumbles. It keeps no direction of its own.
  float spread=kind==CREST?2.6:min(1.1,(.006+.024*age)*speed/r)*(1.-.8*smoothstep(.25,.9,age));
  // On the way down large drops outrun small ones and draw out curtains.
  if(kind==CLUSTER)spread+=smoothstep(-1.,-7.,b.y)*(familyOf(c)==1?2.2:.8);
  vec2 along=flow*(spread*r/max(1.,speed));
  vec2 blur=.28*exposure(a.xyz,b.xyz,now,z);
  // Add the ellipse of the parcel and the streak of the exposure as spreads
  // around the same centre and take the axes of the sum.
  float fine=1.1*unit,extra=length(along),grow=2.*r*extra+extra*extra;
  vec2 way=extra>1e-6?along/extra:vec2(0.);
  float xx=r*r+fine*fine+grow*way.x*way.x+blur.x*blur.x/3.;
  float yy=r*r+fine*fine+grow*way.y*way.y+blur.y*blur.y/3.;
  float xy=grow*way.x*way.y+blur.x*blur.y/3.;
  float mid=.5*(xx+yy),swing=sqrt(max(0.,.25*(xx-yy)*(xx-yy)+xy*xy));
  vec2 axis=swing>.08*r*r?normalize(xx>=yy?vec2(.5*(xx-yy)+swing,xy):vec2(xy,.5*(yy-xx)+swing)):vec2(cos(seed*201.),sin(seed*201.));
  if(dot(axis,flow)<0.)axis=-axis;
  float longer=1.5*sqrt(mid+swing),shorter=1.5*sqrt(max(.2*fine*fine,mid-swing));

  spot=cornerOf();
  vec2 offset=axis*longer*spot.y+vec2(axis.y,-axis.x)*shorter*spot.x;
  float tau=area/(3.14159*longer*shorter)*nearFade(z,thinning);
  if(tau<.0006)return;
  // Row of the atlas by the stage of break-up, column and mirror by chance.
  float stage=kind==CREST?2.+step(.5,seed):kind==MIST?2.:
    clamp(3.4*pow(age,.42)+.9*(fract(seed*57.)-.5),0.,3.);
  vec2 cell=vec2(floor(fract(seed*191.)*${atlasColumns}.),floor(stage));
  vec2 turn=vec2(fract(seed*733.)<.5?-1.:1.,fract(seed*1381.)<.5?-1.:1.);
  tile=(cell+.5+.49*spot*turn)/vec2(${atlasColumns}.,${atlasRows}.);

  // Drops at the scale of the pixel, whatever the distance. One octave of the
  // grain is picked so that a texel covers between one and two pixels.
  float finest=exp2(floor(.35-log2(unit)))/${grainSize}.;
  speck=vec2(spot.x*shorter,spot.y*mix(longer,shorter,.75))*finest+vec2(fract(seed*97.),fract(seed*379.));

  // Far off, one pixel averages over many drops.
  rough=mix(.95,.5,smoothstep(.008,.05,unit))*mix(.25,1.,smoothstep(.02,.14,age));

  vec3 q=p+vec3(offset,0.);
  place=cameraPosition+q*mat3(viewMatrix);
  range=z;
  vec3 ray=normalize(place-cameraPosition);
  glow=sprayGlow(ray,sunDepth(place),1.6*tau,hullLight(place),sunFacing(place));
  // Unbroken water lets the light through and shows the sea behind it.
  if(kind==CLUSTER)glow*=mix(.66,1.,smoothstep(.0,.10,age));
  vec3 sun=mat3(viewMatrix)*sunDir;
  sunSide=vec2(dot(sun.xy,vec2(axis.y,-axis.x)),dot(sun.xy,axis))*turn*(kind==MIST?.25:1.);
  float clear=airClear(a.xyz,length(p));
  #ifdef MIRROR
    body=vec4(tau*clear,r,kind==MIST?3.5:1.,kind==MIST?-1.:1.);
  #else
    // Clearness of the air scales coverage, visibility scales only the light.
    // Ligaments show up close. From afar they would only look like cotton.
    body=vec4(tau,.5*r,kind==MIST?3.2:kind==CREST?1.:mix(-.5,.7,smoothstep(.004,.016,unit)*smoothstep(.0,.12,age)),viewClear(.5+.5*now.xy/now.w,z)*(kind==MIST?-1.:1.));
    glow*=clear;
  #endif
  gl_Position=projectionMatrix*vec4(q,1.);
}`;

const softFragment=/* glsl */`
layout(location=0) out vec4 sum;
#ifdef MIRROR
uniform vec3 sunWhite,skyWhite;
#else
${sceneGLSL}
uniform vec2 depthRatio;
#endif
${dryInteriorGLSL}
uniform sampler2D dropAtlas,grainAtlas;
in vec2 spot,tile,speck,glow;
in vec3 place;
in float range;
flat in vec4 body;
flat in float rough;
flat in vec2 sunSide;
void main(){
  if(dot(spot,spot)>=1.)discard;
  // Density, slopes across and along, soft thickness.
  vec4 drop=texture(dropAtlas,tile,body.z);
  float density=pow(drop.r,.78)*.68;
  float grain=texture(grainAtlas,speck).r;
  // Thick water saturates to a closed white. Where it thins out the same
  // product leaves separate drops.
  grain=mix(1.,${atlasPeak}.*grain*grain,body.w<0.?.2:rough);
  float a=1.-exp(-body.x*${atlasPeak}.*density*density*grain);
  #ifndef MIRROR
    // Meet hull and water without a cut line.
    float room=sceneDistance(ivec2(gl_FragCoord.xy*depthRatio))-range;
    a*=clamp(.5+room/body.y,0.,1.);
  #endif
  if(a<.0015||insideBoat(place))discard;
  float lit=clamp(1.-1.5*dot(drop.gb-.5,sunSide)-.16*(drop.a-.25),.55,1.45);
  #ifdef MIRROR
    sum=vec4((sunWhite*glow.x*lit+skyWhite*glow.y)*a,a);
  #else
    // Sun, sky and weight add up. Coverage multiplies, which needs no order.
    sum=vec4(vec3(glow.x*lit,glow.y,1.)*(a*abs(body.w)),a);
  #endif
}`;

// Bring the soft layer to full size without bleeding over silhouettes, then
// cast the shadow of the plume on whatever lies behind it.
const composeFragment=/* glsl */`
layout(location=0) out vec4 layer;
${sceneGLSL}
${sunGLSL}
uniform sampler2D softSum;
uniform vec3 sunWhite,skyWhite;
uniform vec2 depthRatio;
uniform mat4 eyeToWorld;
uniform vec4 lens;         // 1 / projection x, y and its offsets
uniform float shadowPower;
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy),size=textureSize(softSum,0);
  float z=sceneDistance(at);
  vec2 grid=gl_FragCoord.xy/depthRatio-.5,cell=floor(grid),f=grid-cell;
  vec4 sum=vec4(0.);
  float total=0.;
  for(int i=0;i<4;i++){
    ivec2 side=ivec2(i&1,i>>1),p=clamp(ivec2(cell)+side,ivec2(0),size-1);
    vec2 w=mix(1.-f,f,vec2(side));
    float other=sceneDistance(ivec2((vec2(p)+.5)*depthRatio)),gap=6.*abs(other-z)/min(other,z);
    float weight=(w.x*w.y+1e-4)/(1.+gap*gap*gap*gap);
    sum+=weight*texelFetch(softSum,p,0);
    total+=weight;
  }
  sum/=total;
  float through=sum.a;
  // The weights of a pixel add up to one once divided by their sum.
  vec3 colour=sum.b>1e-6&&sum.b<1e5?(sunWhite*sum.r+skyWhite*sum.g)*((1.-through)/sum.b):vec3(0.);
  if(shadowPower>0.&&z<600.){
    vec2 ndc=gl_FragCoord.xy/vec2(textureSize(sceneDepth,0))*2.-1.;
    vec3 v=vec3((ndc+lens.zw)*lens.xy*z,-z);
    vec3 world=(eyeToWorld*vec4(v,1.)).xyz;
    // Only what lies between the sun and the surface. A deck is not shaded by
    // the sheets below it.
    through*=1.-shadowPower*(1.-exp(-.8*sunDepth(world).x));
  }
  layer=vec4(colour,1.-through);
}`;

// Single drops. Each is a small sphere of water seen through a short exposure.
const dropVertex=/* glsl */`
${thinGLSL}
${shapeGLSL}
${sunGLSL}
${viewGLSL}
${radianceGLSL}
${shutterGLSL}
${airGLSL}
${cornerGLSL}
uniform vec2 frame;
uniform float twinkle;     // changes with simulated time only
out vec2 spot;
out vec3 place;
flat out vec3 light;
flat out vec4 look;        // opacity, streak share, sharpness, resolved size
flat out vec4 lensSide;    // half vector and zenith in the axes of the quad
flat out float range;
uint mixBits(uint x){x^=x>>16u;x*=0x7feb352du;x^=x>>15u;x*=0x846ca68bu;return x^(x>>16u);}
void main(){
  gl_Position=offscreen;
  vec4 a,b,c,d;int kind;
  if(!parcelAt(gl_VertexID>>2,a,b,c,d,kind))return;
  vec3 p=mat3(viewMatrix)*(a.xyz-cameraPosition);
  float z=-p.z,age=a.w,seed=seedOf(c);
  if(z<.12)return;
  // Lumps of a few centimetres carry the picture from afar. Seen up close
  // they are what they are in nature, drops of a few millimetres.
  c.x*=mix(.22,1.,smoothstep(2.,16.,z));
  vec4 now=projectionMatrix*vec4(p,1.);
  if(any(greaterThan(abs(now.xy),vec2(1.1*now.w))))return;
  float unit=2.*z/(frame.y*projectionMatrix[1][1]),px=c.x/unit;
  float gain=min(1.,familyGain[familyOf(c)]);
  // Press photographs freeze drops. Large ones keep a trace of their motion,
  // small ones hardly any.
  vec2 blur=mix(.12,.34,fract(seed*17.))*exposure(a.xyz,b.xyz,now,z)/unit;
  float trail=min(length(blur),.11*frame.y)*(.45+1.1*fract(seed*61.));
  vec2 axis=trail>.05?normalize(blur):vec2(0.,1.);
  // Never thinner than the pixel grid resolves. Opacity takes up the rest.
  float width=sqrt(px*px+1.2),span=width+trail;
  float cover=min(1.,1.7*px*px/(width*span));
  float depth=viewClear(.5+.5*now.xy/now.w,z);
  float alpha=gain*cover*depth*smoothstep(.0,.03,age)*(1.-smoothstep(.85,1.,age/c.z))*smoothstep(.12,.5,z);
  if(alpha<.004)return;
  spot=cornerOf();
  vec2 across=vec2(axis.y,-axis.x);
  vec3 q=p+vec3((across*spot.x*.5*width+axis*spot.y*.5*span)*unit*1.25,0.);
  spot*=1.25;
  place=cameraPosition+q*mat3(viewMatrix);
  range=z;
  vec3 ray=normalize(a.xyz-cameraPosition);
  vec2 shade=sunDepth(a.xyz);
  float mu=dot(ray,sunDir),open=exp(-.55*shade.x)*hullLight(a.xyz);
  // A drop shows the bright sky upside down, a hint of the sun through its
  // body and now and then a mirror image of the disc.
  uint bits=mixBits(uint(gl_VertexID>>2)*2654435u+uint(twinkle));
  float h=float(bits&1023u)/1023.,glint=float((bits>>10)&1023u)/1023.;
  float forward=max(0.,mu);forward*=forward;forward*=forward;
  float resolved=smoothstep(2.2,5.,px);
  light=skyWhite*(.55+.55*h)*mix(.55,1.,exp(-.3*shade.x))
    +sunWhite*open*(.10+.75*h*h*h+forward*(.5+2.2*forward)+(1.-resolved)*smoothstep(.93,1.,glint)*(3.+7.*forward));
  float clear=airClear(a.xyz,length(p));
  look=vec4(alpha*clear,span/width,1.5/width,resolved);
  vec3 half3=normalize(sunDir-ray);
  vec2 hv=(mat3(viewMatrix)*half3).xy,up=vec2(viewMatrix[1].x,viewMatrix[1].y);
  lensSide=vec4(dot(hv,across),dot(hv,axis),dot(up,across),dot(up,axis));
  gl_Position=projectionMatrix*vec4(q,1.);
}`;

const dropFragment=/* glsl */`
layout(location=0) out vec4 layer;
${sceneGLSL}
${dryInteriorGLSL}
uniform vec3 sunWhite,skyWhite,seaBody;
in vec2 spot;
in vec3 place;
flat in vec3 light;
flat in vec4 look,lensSide;
flat in float range;
void main(){
  // Distance to the segment that the drop sweeps during the exposure.
  float reach=look.y-1.;
  vec2 q=vec2(spot.x,spot.y*look.y);
  float along=reach>.01?q.y/look.y:0.;
  q.y-=clamp(q.y,-reach,reach);
  float r2=dot(q,q);
  float cover=1.-smoothstep(max(0.,1.-look.z*1.4),1.+.25*look.z,sqrt(r2));
  // The shutter opens and closes gradually, so a streak has no hard ends.
  float drawn=smoothstep(.2,1.6,reach);
  cover*=mix(1.,(1.-along*along)*(1.-.45*r2),drawn);
  if(cover<=0.||range>sceneDistance(ivec2(gl_FragCoord.xy))||insideBoat(place))discard;
  vec3 colour=light;
  if(look.w>0.){
    // Large enough to see through: an inverted horizon, a dark rim, the sun.
    float sky=1.-smoothstep(-.42,.25,dot(q,lensSide.zw));
    float rim=smoothstep(.55,1.,r2);
    vec2 g=q-lensSide.xy,k=q+.62*lensSide.xy;
    float spark=1.-smoothstep(0.,.035+.5*look.z*look.z,dot(g,g));
    float focus=1.-smoothstep(0.,.16+.3*look.z,dot(k,k));
    vec3 glass=mix(seaBody,skyWhite*1.1,sky)*(1.-.45*rim)+skyWhite*.5*pow(r2,3.)+sunWhite*(7.*spark+.55*focus);
    float still=look.w*(1.-drawn);
    colour=mix(colour,glass,still);
    cover*=mix(1.,.58+.42*max(rim,sky),still);
  }
  float a=cover*look.x;
  if(a<.003)discard;
  layer=vec4(colour*a,a);
}`;

const weighted={transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:T.DoubleSide,
  blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,
  blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor};
const over={transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:T.DoubleSide,
  blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
  blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor};

function blank(){
  const t=new T.DataTexture(new Uint8Array([74,74,74,255]),1,1);
  t.needsUpdate=true;
  return t;
}

// Everything between the finished scene and one premultiplied layer of spray.
export class SprayPicture{
  constructor(state,light,interior){
    const U=value=>({value});
    this.soft=new T.WebGLRenderTarget(2,2,{type:T.HalfFloatType,format:T.RGBAFormat,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:false,generateMipmaps:false});
    this.soft.texture.name='Spray light and weight';
    this.layer=new T.WebGLRenderTarget(2,2,{type:T.HalfFloatType,format:T.RGBAFormat,
      minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,generateMipmaps:false});
    this.layer.texture.name='Spray layer';
    const u=this.uniforms={...state,...light.uniforms,...interior,...sunFieldUniforms,
      sunWhite:U(new T.Vector3()),skyWhite:U(new T.Vector3()),seaBody:U(new T.Vector3()),sunDir:U(new T.Vector3(0,1,0)),
      dropAtlas:U(blank()),grainAtlas:U(blank()),sprayAir:U(new T.Vector3(0,0,55)),
      sceneDepth:U(null),unproject:U(new T.Vector4()),priorView:U(new T.Matrix4()),shutter:U(new T.Vector2()),
      depthRatio:U(new T.Vector2(1,1)),eyeToWorld:U(new T.Matrix4()),lens:U(new T.Vector4()),shadowPower:U(.4),
      softSum:U(this.soft.texture),twinkle:U(0)};
    const mesh=(name,vertexShader,fragmentShader,options,frame,defines={})=>{
      const m=new T.Mesh(new T.BufferGeometry(),new T.ShaderMaterial({name,vertexShader,fragmentShader,glslVersion:T.GLSL3,defines,
        uniforms:{...u,frame:U(frame),skip:U(defines.MIRROR?2:1)},...options}));
      m.frustumCulled=false;
      return m;
    };
    this.softFrame=new T.Vector2();this.fullFrame=new T.Vector2();this.mirrorFrame=new T.Vector2(1,1);
    this.softMesh=mesh('Spray clusters and mist',softVertex,softFragment,weighted,this.softFrame);
    this.dropMesh=mesh('Spray drops',dropVertex,dropFragment,over,this.fullFrame);
    this.compose=screenPass('Spray composition',composeFragment,u);
    // Seen by the mirror camera of the sea only. Its layer keeps it out of
    // every other pass.
    this.mirrorMesh=mesh('Reflected spray',softVertex,softFragment,over,this.mirrorFrame,{MIRROR:1});
    this.mirrorMesh.renderOrder=5;this.mirrorMesh.layers.set(2);
  }

  setAtlas(atlas,grain){
    for(const [key,t] of [['dropAtlas',atlas],['grainAtlas',grain]]){
      this.uniforms[key].value.dispose();this.uniforms[key].value=t;
    }
  }

  setGeometry(quads,parcels){
    this.quads=quads;
    const part=kind=>parcels.range(kind);
    // Soft kinds share one draw: clusters first, then mist and crest spray.
    const drops=part(1);
    const clone=(first,count)=>{
      const g=new T.BufferGeometry();
      g.setIndex(quads.index);g.setDrawRange(6*first,6*count);
      return g;
    };
    this.softMesh.geometry=quads;
    this.dropMesh.geometry=clone(drops.first,drops.count);
    this.mirrorMesh.geometry=clone(0,Math.floor(parcels.count/2));
  }

  // camera has the plain projection, without the jitter of the temporal filter.
  render(renderer,camera,{depth,size,scale,priorView,shutter,delta,air,twinkle,seesDrops=true}){
    const u=this.uniforms,w=Math.max(1,Math.round(size.x*scale)),h=Math.max(1,Math.round(size.y*scale));
    this.soft.setSize(w,h);this.layer.setSize(size.x,size.y);
    this.softFrame.set(w,h);this.fullFrame.copy(size);
    const m=camera.projectionMatrixInverse.elements,p=camera.projectionMatrix.elements;
    u.sceneDepth.value=depth;u.unproject.value.set(m[10],m[11],m[14],m[15]);
    u.depthRatio.value.set(size.x/w,size.y/h);
    u.priorView.value.copy(priorView);
    u.shutter.value.set(shutter>0?Math.min(3,shutter/delta):0,delta);
    u.sprayAir.value.copy(air);u.twinkle.value=twinkle;
    u.eyeToWorld.value.copy(camera.matrixWorld);u.lens.value.set(1/p[0],1/p[5],p[8],p[9]);
    renderer.setRenderTarget(this.soft);
    renderer.setClearColor(0,1);renderer.clear(true,false,false);
    renderer.render(this.softMesh,camera);
    renderer.setRenderTarget(this.layer);
    renderer.render(this.compose,flatCamera);
    if(seesDrops)renderer.render(this.dropMesh,camera);
    u.sceneDepth.value=null;
  }

  dispose(){
    this.soft.dispose();this.layer.dispose();
    for(const mesh of [this.softMesh,this.dropMesh,this.compose,this.mirrorMesh]){mesh.material.dispose();mesh.geometry?.dispose()}
    this.mirrorMesh.removeFromParent();
    for(const key of ['dropAtlas','grainAtlas'])this.uniforms[key].value.dispose();
  }
}
