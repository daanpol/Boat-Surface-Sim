import {depthGLSL} from './scene-depth.js';
import {hullReflectionGLSL} from './ray-reflections.js';
import {dryInteriorGLSL} from './dry-interior.js';
import {bankGLSL} from './sandbanks.js';
import {rainWater} from './weather.js';
import {opticsGLSL} from './water-optics.js';
import {skyMirrorGLSL} from './sky-mirror.js';
import {swellFieldGLSL} from './swell-field.js';
import {foamGLSL} from './whitecaps.js';
import {foamLookGLSL} from './foam-look.js';
import {seaMirrorGLSL} from './sea-mirror.js';
import {sunFieldGLSL} from './sun-field.js';
import {windFrameGLSL} from './water-surface.js';

// The visible sea. Lengths are metres, light is linear RGB radiance, the sun
// and the sky arrive as irradiance. Nothing here is a palette: the colour of the
// water comes from absorption and backscatter, the bright parts from the sky,
// the sun, foam and the bed.
export const waterFragment=()=>/* glsl */`
#include <common>
${depthGLSL}
${dryInteriorGLSL}
#ifdef KEEL_WATER_SHADOWS
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
#endif
uniform vec3 sun,keyDir,keyRGB,sunPower,skyPower;
uniform float time,day,dusk,night,wind,rainRate,overcast,flash;
uniform sampler2D foamMap;
varying vec3 world;
varying vec2 localXZ,materialXZ,rippleXZ,foamVelocity,hullSlope;
varying vec4 resolvedSwell,reprojection,cameraClip;
varying vec3 hullWave;
varying float swellGain,waterSpeed;
uniform vec4 hostRect;
uniform vec2 anchor;
uniform bool inspectMode,contourWake;
uniform float shoreFoam,waveHeight,normalIntensity,eyeDepth,squeezeGain,localHs;
uniform float waterAnisotropy;
uniform vec4 normalFlow;
uniform vec3 foamScale; // overall opacity, wake density, waterline density
uniform vec3 extinction,crestTint;
uniform vec3 waveTopTint;
uniform float waveTopThreshold;
uniform vec2 cameraRange;
uniform mat4 projectionMatrix;
uniform bool underOn,weedOn;
uniform sampler2D underMap,underDepth;
${opticsGLSL}
${skyMirrorGLSL}
${swellFieldGLSL}
${windFrameGLSL}
${foamGLSL}
${foamLookGLSL}
${sunFieldGLSL}
${bankGLSL}
${rainWater}
${hullReflectionGLSL}

// The resolve pass reads this tag from the opaque scene buffer. The
// inspection view retains its real opacity and never uses shutter blur.
float seaTag(){return .25+.04*clamp(waterSpeed,-5.,5.);}

float gridLines(vec2 p,float width){
  vec2 delta=max(fwidth(p),vec2(.0001));
  vec2 grid=abs(fract(p-.5)-.5)/delta;
  vec2 lines=(1.-smoothstep(vec2(.0),vec2(width),grid))*(1.-smoothstep(vec2(.18),vec2(.7),delta));
  return max(lines.x,lines.y);
}
vec4 inspection(float dist){
  float grid=gridLines(world.xz,1.)*.39+gridLines(world.xz*.2,1.2)*.48;
  grid*=1.-smoothstep(45.,160.,dist);
  vec3 base=mix(vec3(.002,.016,.034),vec3(.01,.39,.61),grid);
  // Signed change relative to the incident sea. The grid retains the
  // vertical position of the combined free surface, even inside the cut.
  float response=1.-exp(-3.3*max(0.,abs(hullWave.x)-.007));
  vec3 tint=hullWave.x>0.?vec3(.99,.215,.086):vec3(.046,.135,1.);
  base=mix(base,tint,response*(.94-.45*grid));
  if(abs(viewMatrix[1].z)>.95){
    float level=10.*abs(hullWave.z),width=max(.001,fwidth(level));
    float edge=abs(fract(level+.5)-.5);
    float contour=(1.-smoothstep(.2,1.05,edge/width))*step(.5,level)*(1.-smoothstep(.36,.8,width));
    base=mix(base,mix(tint,vec3(1.),.65),.74*contour);
  }
  return vec4(base,mix(.20,.69,response)+(.73-.48*response)*grid);
}

// Air never blows evenly. Gusts roughen some patches, others stay smooth, and
// films of plankton and oil draw smooth lanes along the wind. x is the local
// wind over the mean, y the share of smooth film.
vec2 windPatches(vec2 q,float width){
  float lod=log2(max(1e-3,width*2.2));
  vec2 p=q-vec2(.55*wind*time,0.);
  // The coarse mips of the noise are smooth clouds of about an eighth tile.
  float gust=.55*textureLod(foamMap,p*vec2(.0011,.0018),max(3.6,lod-1.)).r
            +.45*textureLod(foamMap,p.yx*.0047+.37,max(3.,lod+1.)).b;
  float lane=textureLod(foamMap,q*vec2(.0016,.016)+.15*gust,max(1.6,lod+2.)).b;
  float calm=1.-smoothstep(2.,5.5,wind);
  float film=mix(.6*smoothstep(.60,.74,lane),smoothstep(.52,.64,gust),calm);
  return vec2(clamp(1.+mix(2.1,3.2,calm)*(gust-.52),.2,1.8),film);
}

// Foam where the sea bed trips the waves. The depth limit has taken a share of
// their height, and that energy goes into white water: on the front and top of
// each crest first, then as a thinning carpet behind it. At the very edge the
// last film of every wave leaves a line of bubbles. 'sea' is the open swell.
float breakers(vec4 sea,float depth,float pixel){
  float share=seaShare(world.xz),height=localHs*share;
  float lost=1.-min(1.,.6*max(0.,depth)/max(1e-4,height)),energy=smoothstep(.03,.35,height);
  float edge=(1.-smoothstep(.0,.05+.22*height,depth))*smoothstep(.004,.08,height);
  if(max(lost*energy,edge)<.01)return 0.;
  vec2 n=textureLod(foamMap,world.xz*.021+.004*time,max(0.,log2(pixel*10.))).rb;
  float crest=sea.w/max(.05,.5*localHs)+3.*sea.z+1.2*(n.x-.5);
  float roll=smoothstep(.35,1.1,crest)*smoothstep(.08,.55,lost);
  float carpet=smoothstep(.15,.8,lost)*(.16+.30*n.y);
  float tongue=edge*(.30+.55*n.x+.25*smoothstep(-.2,.6,crest));
  return shoreFoam*max(energy*(1.05*roll+carpet),tongue);
}

// Distance along the view axis to what the opaque pass has drawn.
float sceneDistance(vec2 uv){
  float ratio=cameraRange.x/(cameraRange.y-cameraRange.x);
  return cameraRange.y*ratio/(nearness(textureLod(underDepth,uv,0.).x)+ratio);
}
float insideFrame(vec2 uv){
  vec2 edge=min(uv,1.-uv);
  return smoothstep(.0,.03,min(edge.x,edge.y));
}
// The hull, a pier or a beach under the surface, from the picture that was made
// before the water. The refracted ray bends towards the vertical, so step along
// it and look where it leaves the screen.
vec4 submergedScene(vec3 through,float limit){
  vec3 ray=mat3(viewMatrix)*through;
  vec2 uv=.5+.5*cameraClip.xy/cameraClip.w;
  vec2 drift=.5*(vec2(dot(ray,vec3(projectionMatrix[0].x,0.,projectionMatrix[2].x)),
                      dot(ray,vec3(0.,projectionMatrix[1].y,projectionMatrix[2].y)))+ray.z*(2.*uv-1.));
  float travel=min(.4,.02*cameraClip.w);
  vec2 at=uv;
  for(int i=0;i<3;i++){
    at=uv+drift*travel/max(.05,cameraClip.w-ray.z*travel);
    float d=(sceneDistance(at)-cameraClip.w)/max(.2,-ray.z);
    // Something in front of the water is not under it.
    if(d<0.)return vec4(0.,0.,0.,-1.);
    travel=min(d,limit);
  }
  vec4 c=textureLod(underMap,at,0.);
  float d=(sceneDistance(at)-cameraClip.w)/max(.2,-ray.z);
  return d<0.||d>limit||c.a<=0.?vec4(0.,0.,0.,-1.):vec4(c.rgb,d);
}
${seaMirrorGLSL}
// Share of the surface under floating weed. The map gives a soft cover, its
// rim breaks up into clumps and single leaves. A boat pushes it aside.
float floatingWeed(vec2 p,float pixel,float opened){
  vec2 uv=(p-bedRect.xy)*bedRect.z+.5;
  float cover=textureLod(bedMap,uv,max(0.,log2(pixel*bedRect.z*bedRect.w))).b-opened;
  if(cover<.02)return 0.;
  float lod=log2(max(1e-4,pixel*512.));
  float n=.6*textureLod(foamMap,p*.31,max(0.,lod-1.7)).r+.4*textureLod(foamMap,p.yx*2.7,max(0.,lod+1.4)).b;
  float soft=.02+.3*smoothstep(.01,.3,pixel);
  return smoothstep(-soft,soft,1.25*cover-n);
}

void main(){
  vec3 toEye=cameraPosition-world;
  float dist=length(toEye);
  vec3 eye=toEye/dist;
  if(inspectMode){
    gl_FragColor=inspection(dist);
    #include <colorspace_fragment>
    return;
  }
  // How much water one pixel covers. Take all derivatives before any branch.
  vec2 pdx=dFdx(localXZ),pdy=dFdy(localXZ);
  vec2 q=toWind(rippleXZ),dx=toWind(dFdx(rippleXZ)),dy=toWind(dFdy(rippleXZ));
  float major=max(length(dx),length(dy)),pixel=sqrt(max(length(dx)*length(dy),1e-10));
  vec4 swell=swellAt(localXZ,pdx,pdy);
  vec2 shell=vec2(0.);
  if(hullRect.z>0.){
    vec2 uv=(world.xz-hullRect.xy)*hullRect.z+.5;
    if(max(abs(uv.x-.5),abs(uv.y-.5))<.5)shell=textureLod(hullMask,uv,0.).rg;
  }
  float beachDepth=world.y+seaDepth(world.xz,dist);
  if(shell.r>.65||(islandsOn&&bedRect.z==0.&&shallows>0.&&beachDepth<=0.)||insideBoat(world))discard;

  // 1. Shape. Long waves first, then what the boat has done to the surface.
  float shore=0.;
  if(hostRect.z>0.)swell=resolvedSwell;
  else{
    if(shallows>0.&&shoreFoam>0.)shore=breakers(swell,beachDepth,pixel);
    swell*=swellGain;
  }
  vec2 slope=swell.xy+hullSlope,ripples=vec2(0.);
  float entrained=0.;
  float wakeFroth=0.,wakeAir=0.,wakeSlick=0.,wakeAge=0.;
  vec2 wakeFlow=vec2(0.);
  /* KEEL_WAKE_NORMAL */
  // Footprint of the pixel along and across the wind, as the filter sees it.
  vec2 foot=max(vec2(length(vec2(dx.x,dy.x)),length(vec2(dx.y,dy.y))),vec2(major/max(1.,waterAnisotropy)));
  vec4 lostAlong=smoothstep(bandFrom,bandTo,vec4(log2(.74*foot.x)));
  vec4 lostAcross=smoothstep(bandFrom,bandTo,vec4(log2(.74*foot.y)));
  vec2 patches=windPatches(q,major);
  float capillary=clamp((wind*patches.x-1.1)/max(.7,wind-1.1),0.,1.9);
  float smoothed=(1.-.8*patches.y)*(1.-.85*clamp(wakeSlick,0.,1.));
  vec4 power=bandGain*vec4(1.,mix(1.,patches.x,.45),mix(1.,patches.x,.9)*smoothed,capillary*smoothed);
  if(wind==0.)power.w=bandGain.w;
  float squeeze=swell.z,lift=swell.w,steep=sqrt(dot(bandAlong.xy,bandGain.xy*bandGain.xy)+1e-6);
  for(int i=0;i<4;i++){
    if(power[i]<=0.||min(lostAlong[i],lostAcross[i])>.99)continue;
    vec4 t=waveTile(i,q,.74*dx,.74*dy,bandTurn[i],bandOrigin[i]);
    // A second, turned copy hides the repeat. Not worth it for the last bit.
    if(crossRipples>0.&&min(lostAlong[i],lostAcross[i])<.86){
      float k=crossRipples*.8*(i>1?normalFlow.w:1.);
      t=(t+k*waveTile(i,q,.74*dx,.74*dy,bandTurn[i]+crossTurn,bandOrigin[i+4]))*inversesqrt(1.+k*k);
    }
    ripples+=power[i]*t.xy;
    squeeze+=power[i]*t.w;
    lift+=power[i]*t.b;
    if(i==1){
      // Short ripples gather on the front of the longer waves and leave
      // their backs smooth.
      float front=-ripples.x/steep;
      power.zw*=.92*(1.+.72*front/sqrt(1.+front*front));
    }
  }
  // Waves pile up and steepen where the longer ones squeeze the surface.
  ripples*=1.+clamp(swell.z,-.4,.6);
  slope+=normalIntensity*fromWind(ripples);
  vec4 energy=power*power;
  vec2 rough=vec2(dot(bandAlong*energy,lostAlong),dot(bandAcross*energy,lostAcross))+bareSlope*energy.w;
  float unseen=sqrt(squeezeGain*squeezeGain*dot(energy.xy,(bandAlong.xy+bandAcross.xy)*.5*(lostAlong.xy+lostAcross.xy)));
  rough=rough*normalIntensity*normalIntensity+swellSpread.xy*swellGain*swellGain
    *smoothstep(swellSpread.zz,swellSpread.ww,log2(foot));
  if(rainRate>0.&&pixel<.096&&dist<95.){
    vec3 drops=dropRing(q*3.75,.32,pixel)+dropRing(mat2(.8,.6,-.6,.8)*q*5.73+.37,.84,pixel);
    slope+=fromWind(drops.xy);
  }
  rough+=.004*rainRate+vec2(6e-6);

  // 2. The facets this pixel really shows.
  float level=max(1e-4,length(eye.xz));
  vec2 e=eye.xz/level,ew=toWind(e);
  float side=eyeDepth>0.?-1.:1.;
  vec2 along=vec2(dot(ew*ew,rough),dot(ew.yx*ew.yx,rough));
  vec2 lean=visibleLean(side*(eye.y/level-dot(slope,e)),sqrt(along.x));
  vec2 seen=slope-side*e*lean.x;
  vec3 n=normalize(vec3(-seen.x,1.,-seen.y));
  float rise=2.*lean.y;

  // 3. Light above and below.
  float shade=1.;
  #ifdef KEEL_WATER_SHADOWS
    shade=getShadowMask();
  #endif
  shade*=sunOpen(world);
  vec3 skyIn=skyPower;
  vec3 longNormal=normalize(vec3(-swell.x-hullSlope.x,1.,-swell.y-hullSlope.y));
  float sunHeight=max(0.,dot(longNormal,keyDir));
  vec3 sunIn=sunPower*(sunHeight*(1.-waterReflectance(sunHeight,1./waterIOR))*mix(.35,1.,shade));
  pickWater(world.xz);
  vec3 body=upward*(sunIn+.93*skyIn);

  // Foam on the surface and the pale cloud of bubbles below it.
  vec3 caps=foamAt(rippleXZ,dFdx(rippleXZ),dFdy(rippleXZ));
  float chance=6.*below((squeeze-breakLimit)/max(.22*breakSpread,unseen));
  float froth=mix(min(1.2,chance),caps.x,caps.z)*trailFoam.x,age=caps.y*caps.z;
  float contact=foamScale.z*shell.g*smoothstep(.03,.41,hullWave.y+.38*max(0.,hullWave.x));
  age=(age*froth+wakeAge*wakeFroth)/max(.001,froth+wakeFroth+contact);
  froth+=wakeFroth+contact;
  if(shore>0.){age=(age*froth+1.8*shore)/(froth+shore);froth+=shore;}
  float bubbles=clamp(1.-(1.-clamp(wakeAir,0.,1.))*(1.-.7*contact),0.,1.);
  Foam foam=Foam(0.,0.,vec3(0.),vec2(0.),bubbles);
  if(foamScale.x>0.&&(froth>.003||bubbles>.01))
    foam=foamSurface(FoamPatch(froth,bubbles,age,clamp(wakeSlick,0.,1.),toWind(wakeFlow),q,dx,dy,pixel));
  body=mix(body,(sunIn+.93*skyIn)*crestTint*.22,foam.glow);
  vec3 color,above_=vec3(0.);
  if(eyeDepth>0.){
    vec3 inward=-n;
    float mu=clamp(dot(inward,eye),0.,1.),inside=waterReflectance(mu,waterIOR);
    vec3 through=refract(-eye,inward,waterIOR),returned=reflect(-eye,inward);
    color=body*(1.+1.5*max(0.,returned.y+.4));
    if(inside<1.){
      vec3 above=skyPatch(through,.02+rise,.02+rise).rgb;
      above+=sunPower*shade*pow(max(0.,dot(through,keyDir)),900.)*26.;
      color=mix(above*.98,color,inside);
    }
  }else{
    float mu=clamp(dot(n,eye),0.,1.),fresnel=waterReflectance(mu,1./waterIOR);
    vec3 reflected=reflect(-eye,n);
    float turn=2.*mu*sqrt(along.y);
    // Rays that start downwards meet another wave first.
    float blocked=below(-asin(clamp(reflected.y,-1.,1.))/max(.002,rise));
    vec3 light=skyPatch(reflected,rise,turn).rgb;
    above_=light;
    light=mix(light,body+.035*skyIn,blocked);
    float covered=0.;
    if(mirrorOn){
      vec4 m=mirrored(reprojection,reflected,rise,turn);
      light=light*(1.-m.a)+m.rgb;
      covered=m.a;
    }
    #ifdef KEEL_WATER_RAYS
      vec4 hull=reflectHull(world,reflected,.25*rise,false);
      light=light*(1.-hull.a)+hull.rgb;
      covered=mix(covered,1.,hull.a);
    #endif

    // 4. What comes up through the surface.
    vec3 through=refract(-eye,normalize(vec3(-slope.x,1.,-slope.y)),1./waterIOR),up=body;
    through.y=min(through.y,-.55);through=normalize(through);
    vec3 dim=dimming;
    if(shallows>0.&&beachDepth<40.){
      float reach=traceBed(world,through,60.,pixel);
      if(reach<59.){
        // Ripples too small to see blur what lies below them.
        float soft=max(max(.002,sqrt(pixel*major)),.25*reach*sqrt(rough.x+rough.y));
        vec3 bottom=bedRadiance(world+through*reach,soft,sunIn,.93*skyIn);
        vec3 seenThrough=exp(-dim*reach);
        up=body*(1.-seenThrough*seenThrough)+bottom*seenThrough*.54;
      }
    }
    if(underOn&&dist<160.){
      vec4 thing=submergedScene(through,8.);
      if(thing.a>=0.){
        vec3 seenThrough=exp(-dim*thing.a*1.6);
        up=body*(1.-seenThrough)+thing.rgb*seenThrough*.9;
      }
    }
    color=mix(up,light,fresnel);
    vec3 mean=normalize(vec3(-slope.x,1.,-slope.y));
    float shine=sunGlitter(mean,eye,keyDir,windDir,rough);
    if(shine>1e-5){
      // Sharp ripples make many small images, flat water few large ones.
      float images=length(dx)*length(dy)*16000.*sqrt(rough.x*rough.y);
      shine*=sparks(q,dx,dy,images,time);
    }
    color+=sunPower*(shade*(1.-covered)*(1.-.94*overcast)*shine);
  }
  if(foam.cover>0.){
    vec2 tilt=.6*(slope-swell.xy)+swell.xy+fromWind(foam.slope);
    vec3 fn=normalize(vec3(-tilt.x,1.,-tilt.y));
    // Light wanders inside a thick raft, so its shadow side is never dark.
    float direct=clamp((dot(fn,keyDir)+.25)/1.25,0.,1.)*shade;
    vec3 lit=(sunPower*direct+skyPower*(.5+.5*fn.y)*(.65+.35*foam.depth))*.31831;
    color=mix(color,lit*(eyeDepth>0.?.4*crestTint:foam.albedo),foam.cover*min(1.,foamScale.x*1.15));
  }
  if(weedOn){
    float skin=floatingWeed(world.xz,pixel,1.3*wakeFroth+wakeSlick+.8*wakeAir);
    if(skin>0.){
      // A single layer of wet leaves, a few millimetres each.
      vec2 leaf=mix(vec2(.5),textureLod(foamMap,world.xz*5.3,max(0.,log2(pixel*2700.))).rb,1.-smoothstep(.002,.02,pixel));
      vec3 green=vec3(.11,.17,.03)*(.55+.9*leaf.x)*mix(vec3(1.),vec3(1.25,1.05,.7),leaf.y);
      vec3 lit=(sunPower*shade*max(0.,longNormal.y*keyDir.y)+skyPower)*.31831;
      color=mix(color,green*lit+.02*above_,skin);
    }
  }
  float shadow=shade;
  /* KEEL_WAKE_COLOUR */
  if(contourWake&&eyeDepth<=0.){
    // Bathymetric-style lines are measured from the incoming surface
    // at each fragment. They track real 10 cm steps on the model grid.
    float h=10.*abs(hullWave.z),width=max(.001,fwidth(h));
    float edge=abs(fract(h+.5)-.5);
    float contour=(1.-smoothstep(.20,1.08,edge/width))*step(.5,h)*(1.-smoothstep(.4,.99,width));
    vec3 tint=hullWave.z<0.?vec3(.013,.146,.64):vec3(.94,.24,.055);
    color=mix(color,tint,smoothstep(.02,.42,abs(hullWave.x))*.37);
    color=mix(color,mix(tint,vec3(1.),.60),.87*contour);
  }
  gl_FragColor=vec4(max(vec3(0.),color),seaTag());
  #include <colorspace_fragment>
}
`;
