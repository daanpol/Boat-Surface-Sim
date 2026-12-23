import * as T from 'three';
import {airResolve} from './air-volume.js';
import {filmShader} from './film.js';
import {flareGLSL} from './lens.js';
import {depthGLSL} from './scene-depth.js';
import {tagGLSL} from './surface-tag.js';
import {motionGLSL} from './temporal-aa.js';

// The last two passes. "Linear shutter resolve" puts the picture together in
// linear light: shutter blur, air, spray. "Develop" turns it into display
// values: glare, exposure, tone curve, film, sharpening and dither.
const vertex=/* glsl */`
varying vec2 tex;
void main(){
  tex=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`;

const resolve=/* glsl */`
varying vec2 tex;
${depthGLSL}
${tagGLSL}
${motionGLSL}
uniform sampler2D linearFrame,surface,sceneDepth,sprayVolume,sprayDrops;
uniform bool sprayEnabled,dropsEnabled;
uniform vec2 spraySize;
uniform vec2 pixels;
uniform float shutterScale;
uniform bool inspectView,edgeFilter;
uniform vec2 jitterDelta;
${airResolve}

// A short edge-aware filter for silhouettes where no other anti-aliasing runs.
float marineLuma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 softEdge(vec3 c,vec2 stepUV){
  vec3 a=texture2D(linearFrame,tex+vec2(stepUV.x,0.)).rgb;
  vec3 b=texture2D(linearFrame,tex-vec2(stepUV.x,0.)).rgb;
  vec3 d=texture2D(linearFrame,tex+vec2(0.,stepUV.y)).rgb;
  vec3 e=texture2D(linearFrame,tex-vec2(0.,stepUV.y)).rgb;
  vec2 gradient=vec2(marineLuma(a-b),marineLuma(d-e));
  float contrast=length(gradient);
  if(contrast<.033)return c;
  vec2 offset=vec2(-gradient.y,gradient.x)/contrast*stepUV*.87;
  vec3 aa=.5*(texture2D(linearFrame,tex+offset).rgb+texture2D(linearFrame,tex-offset).rgb);
  return mix(c,mix(aa,.25*(a+b+d+e),.25),.57*smoothstep(.03,.20,contrast));
}
void main(){
  vec4 centre=texture2D(linearFrame,tex);
  float tag=texture2D(surface,tex).a;
  vec3 colour=centre.rgb;
  if(edgeFilter&&(inspectView||tag>.60))colour=softEdge(colour,1./pixels);
  if(shutterScale>0.){
    float z=texture2D(sceneDepth,tex).r,near=nearness(z);
    vec4 clip=vec4(tex*2.-1.,clipDepth(z),1.);
    bool boat=ridesBoat(clip,tag);
    vec4 prior=priorClip(clip,near>0.?tag:0.);
    vec2 delta=prior.w>.001?(.5*(prior.xy/prior.w-clip.xy)-jitterDelta)*shutterScale:vec2(0.);
    // Keep the subject sharp, as a photographer panning along would.
    if(boat)delta=vec2(0.);
    float span=length(delta*pixels);
    float maxTrail=min(42.,.038*pixels.y);
    if(span>.48){
      delta*=min(1.,maxTrail/span);
      // One tap per pixel and a half, or a sun glint breaks up into beads.
      int taps=int(clamp(ceil(min(span,maxTrail)*.36),2.,16.));
      vec3 base=colour,sum=base;
      float weight=1.;
      // Integrate a symmetric shutter in linear light. Reject samples
      // belonging to another surface or separated by a depth discontinuity.
      float scale=max(1e-7,near);
      for(int i=1;i<=16;i++){
        if(i>taps)break;
        float q=float(i)/float(taps);
        float falloff=1.-.42*q*q;
        for(int j=0;j<2;j++){
          vec2 uv=tex+delta*((float(j)-.5)*q);
          if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
          float other=texture2D(sceneDepth,uv).r,otherTag=texture2D(surface,uv).a;
          bool same=ridesBoat(vec4(uv*2.-1.,clipDepth(other),1.),otherTag)==boat;
          float gate=1.-smoothstep(.055,.34,abs(nearness(other)-near)/scale);
          float w=same?falloff*gate:0.;
          sum+=w*texture2D(linearFrame,uv).rgb;weight+=w;
        }
      }
      colour=mix(base,sum/weight,smoothstep(.48,1.58,span));
    }
  }
  // Atmosphere stops at the opaque surface, often kilometres behind a
  // splash. Composite foreground droplets and mist at their own distances.
  colour=aerial(colour);
  vec4 drops=vec4(0.);
  if(dropsEnabled){
    drops=texture2D(sprayDrops,tex);
    colour=drops.rgb+(1.-drops.a)*colour;
  }
  if(sprayEnabled){
    // Depth-guided upsampling keeps a background plume off foreground
    // hull silhouettes. RGBA contains linear premultiplied light and opacity.
    float eyeZ=nearness(texture2D(sceneDepth,tex).r)+nearOverRange;
    vec2 grid=tex*spraySize-.5,cell=floor(grid),f=fract(grid);
    vec4 mist=vec4(0.);
    float total=0.;
    for(int i=0;i<4;i++){
      vec2 side=vec2(float(i%2),float(i/2));
      vec2 uv=(cell+side+.5)/spraySize;
      float z=nearness(texture2D(sceneDepth,uv).r)+nearOverRange;
      vec2 w=mix(1.-f,f,side);
      float delta=8.*abs(z-eyeZ)/max(z,eyeZ);
      float weight=(w.x*w.y+.00001)/(1.+delta*delta*delta*delta);
      total+=weight;mist+=texture2D(sprayVolume,uv)*weight;
    }
    mist/=max(total,.024);
    colour=mist.rgb+(1.-mist.a)*colour;
    // The plume and liquid overlap. Approximate a fraction of the beads
    // on the near face by mixing the two premultiplied compositing orders.
    // Opaque water and hull depth were already tested in both passes.
    colour+=.32*(mist.a*drops.rgb-drops.a*mist.rgb);
  }
  gl_FragColor=vec4(max(colour,vec3(0.)),1.);
}`;

const developVertex=/* glsl */`
varying vec2 tex;
flat varying float sunShare;
uniform sampler2D picture;
uniform vec3 sunSpot; // position in the picture, 1 when it lies in front
void main(){
  tex=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
  // How much of the disc is free of hull, coast and cloud. Read the picture
  // itself, so spray and haze dim the flare as well.
  float seen=0.;
  if(sunSpot.z>0.)for(int i=0;i<9;i++){
    vec2 d=vec2(float(i%3-1),float(i/3-1))*.0042;
    d.x*=float(textureSize(picture,0).y)/float(textureSize(picture,0).x);
    vec3 c=textureLod(picture,sunSpot.xy+d,0.).rgb;
    seen+=smoothstep(12.,220.,max(c.r,max(c.g,c.b)))/9.;
  }
  sunShare=min(1.,seen*2.);
}`;
const develop=/* glsl */`
varying vec2 tex;
flat varying float sunShare;
${tagGLSL}
uniform sampler2D picture,surface,glare,exposureMap;
uniform vec3 sunSpot,sunTint;
uniform float glareShare,sharpen,aspect;
uniform bool inspectView,encodedPass,lensOn;
uniform int displayCurve;
// Three supplies ACES Filmic, AgX and Khronos PBR Neutral. Exposure is a
// variable of this pass, separate from the renderer's material lighting.
float photoScale;
${T.ShaderChunk.tonemapping_pars_fragment.replace('uniform float toneMappingExposure;','').replaceAll('toneMappingExposure','photoScale')}
${filmShader}
${flareGLSL}
vec3 displayColour(vec3 linearRGB){
  vec3 c=max(linearRGB,vec3(0.));
  if(displayCurve==3)return ACESFilmicToneMapping(c);
  if(displayCurve==1)return AgXToneMapping(c);
  if(displayCurve==2)return NeutralToneMapping(c);
  return c*photoScale;
}
float hash12(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
// Contrast adaptive sharpening on compressed values. It restores what the
// temporal average softens and leaves edges that already have full contrast.
vec3 crisp(vec3 c,float scale){
  ivec2 p=ivec2(gl_FragCoord.xy),top=textureSize(picture,0)-1;
  #define TONE(x) ((x)*scale/(1.+(x)*scale))
  vec3 a=TONE(texelFetch(picture,clamp(p+ivec2(1,0),ivec2(0),top),0).rgb),b=TONE(texelFetch(picture,clamp(p-ivec2(1,0),ivec2(0),top),0).rgb);
  vec3 d=TONE(texelFetch(picture,clamp(p+ivec2(0,1),ivec2(0),top),0).rgb),e=TONE(texelFetch(picture,clamp(p-ivec2(0,1),ivec2(0),top),0).rgb);
  vec3 m=TONE(c),lo=min(m,min(min(a,b),min(d,e))),hi=max(m,max(max(a,b),max(d,e)));
  float room=min(lo.g,1.-hi.g)/max(hi.g,1.e-4);
  float w=-sharpen*.2*sqrt(clamp(room,0.,1.));
  vec3 s=clamp((m+w*(a+b+d+e))/(1.+4.*w),lo*.92,min(vec3(.9995),hi*1.04+.002));
  return s/((1.-s)*scale);
}
void main(){
  vec3 colour=texture2D(picture,tex).rgb;
  if(inspectView){
    gl_FragColor=vec4(colour,1.);
  }else{
    vec4 meter=texelFetch(exposureMap,ivec2(0),0);
    float inside=0.;
    if(meter.w>meter.z*1.001){
      // Soften the border between the two exposures over a pixel.
      vec2 px=1./vec2(textureSize(surface,0));
      for(int i=0;i<4;i++)inside+=.25*step(.79,textureLod(surface,tex+px*(vec2(float(i&1),float(i>>1))-.5)*1.5,0.).a);
    }
    photoScale=mix(meter.z,meter.w,inside);
    if(sharpen>0.)colour=crisp(colour,photoScale);
    if(lensOn){
      colour=mix(colour,texture2D(glare,tex).rgb,glareShare);
      colour+=lensFlare(tex,vec3(sunSpot.xy,sunShare),sunTint)/meter.z;
    }
    // Integrate light before compressing highlights. What follows is the
    // single conversion from linear display RGB to the output transfer.
    vec3 display;
    if(stock>0){
      display=developFilm(displayColour(exposeFilm(colour)));
      if(filmControls.x<1.)display=mix(displayColour(colour),display,filmControls.x);
    }else display=displayColour(colour);
    gl_FragColor=vec4(display,1.);
  }
  if(encodedPass)gl_FragColor=sRGBTransferOETF(gl_FragColor);
  else {
    #include <colorspace_fragment>
  }
  // One bit of fixed triangular noise breaks up the bands of a clear sky.
  if(!inspectView)gl_FragColor.rgb+=(hash12(gl_FragCoord.xy)+hash12(gl_FragCoord.xy+vec2(37.,91.))-1.)/255.;
}`;

const pass=(name,vertexShader,fragmentShader,uniforms)=>new T.ShaderMaterial({name,vertexShader,fragmentShader,uniforms,
  depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending});
export const resolvePass=uniforms=>pass('Linear shutter resolve',vertex,resolve,uniforms);
export const developPass=uniforms=>pass('Develop',developVertex,develop,uniforms);
export const presentPass=uniforms=>pass('Present sRGB',vertex,
  'varying vec2 tex;uniform sampler2D imageMap;void main(){gl_FragColor=vec4(texture2D(imageMap,tex).rgb,1.);}',uniforms);
