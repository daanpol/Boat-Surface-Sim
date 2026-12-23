import {foamHeightGLSL} from './foam.js';
import {depthGLSL} from './scene-depth.js';
import {waveReflection} from './wave-reflection.js';
import {hullReflectionGLSL,mirrorScale} from './ray-reflections.js';
import {dryInteriorGLSL} from './dry-interior.js';
import {waterFilterGLSL} from './water-filter.js';
import {surfaceDetail} from './surface-detail.js';
import {bankGLSL} from './sandbanks.js';
import {rainWater} from './weather.js';
import {distantSurface,spectralDomain} from './sea-distance.js';
import {waveletShader} from './wavelets.js';
// The same atmospheric radiance and Cloud Lab layers illuminate the sky
// and the sea. Water colours and offscreen buffers are in linear RGB.
export function waterFragment(atmosphere,harmonics){
  return /* glsl */`
#include <common>
#include <packing>
${depthGLSL}
${dryInteriorGLSL}
#ifdef KEEL_WATER_SHADOWS
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
#endif
`+atmosphere+/* glsl */`
varying vec3 world, waveN;
#if defined(KEEL_WATER_SHADOWS) && defined(KEEL_WATER_RAYS)
varying float vertexSun;
#endif
float waterLight(out float skyLight){
  #ifdef KEEL_WATER_SHADOWS
    #ifdef KEEL_WATER_RAYS
      skyLight=vertexSun;
    #else
      skyLight=incidentSun(world-cameraPosition,cameraPosition.y);
    #endif
    return getShadowMask()*mix(.30,1.,skyLight)*(1.-.86*overcast);
  #else
    skyLight=1.;
    return 1.-.86*overcast;
  #endif
}
varying vec2 materialXZ;
varying float waterSpeed;
// The resolve pass reads this tag from the opaque scene buffer. The
// inspection view retains its real opacity and never uses shutter blur.
float seaTag(){return .25+.04*clamp(waterSpeed,-5.,5.);}
varying float compression;
varying float swellTrail;
varying vec3 hullWave;
uniform vec4 normalFlow;
uniform vec3 trailFoam;
${foamHeightGLSL}
varying vec4 reprojection,cameraClip;
uniform float waveHeight,choppiness,capStrength,eyeDepth,normalIntensity;
uniform vec3 foamScale; // overall opacity, wake density, waterline density
varying vec2 offshoreData;
uniform bool contourWake;
uniform vec3 spectrumGain,seaTint,crestTint,attenuation,waveTopTint;
uniform float waveTopThreshold,foamShutter;
varying vec2 foamVelocity;

// Sample moving surface detail over the exposure. The scene resolve
// already accounts for camera movement and vertical surface motion.
vec4 foamFilm(vec2 uv,float lod,vec2 velocity){
  vec4 centre=textureLod(foamMap,uv,lod);
  vec2 stepUV=velocity*(foamShutter*.2);
  float span=length(stepUV)*float(textureSize(foamMap,0).x)*exp2(-lod);
  if(span<.1)return centre;
  float mip=lod+max(0.,log2(span));
  vec4 sides=textureLod(foamMap,uv-stepUV,mip)+textureLod(foamMap,uv+stepUV,mip)
            +textureLod(foamMap,uv-2.*stepUV,mip)+textureLod(foamMap,uv+2.*stepUV,mip);
  return (centre+sides)*.2;
}
uniform vec2 cameraRange;
uniform mat4 projectionMatrix;
uniform bool mirrorOn,underOn;
uniform sampler2D mirrorMap,underMap,underDepth;
uniform sampler2D swellMap,windMap,capillaryMap,crestMap;
${bankGLSL}
${waveletShader}
${spectralDomain}
${distantSurface(harmonics)}
${rainWater}
${surfaceDetail}
${waveReflection}
${hullReflectionGLSL}

float gridLines(vec2 p,float width) {
  vec2 delta=max(fwidth(p),vec2(.0001));
  vec2 grid=abs(fract(p-.5)-.5)/delta;
  vec2 lines=(1.-smoothstep(vec2(.0),vec2(width),grid))*(1.-smoothstep(vec2(.18),vec2(.7),delta));
  return max(lines.x,lines.y);
}
float insideFrame(vec2 uv) {
  vec2 edge=min(uv,1.-uv);
  return smoothstep(.001,.036,min(edge.x,edge.y));
}
float hullDistance(vec2 uv) {
  float ratio=cameraRange.x/(cameraRange.y-cameraRange.x);
  return cameraRange.y*ratio/(nearness(textureLod(underDepth,uv,0.).x)+ratio);
}
vec3 refraction(vec3 water,vec3 through,float bedDistance) {
  vec3 ray=mat3(viewMatrix)*through;
  // Start close to the visible interface. Correct the ray length from
  // the sample's linear eye depth, ignoring any geometry in front.
  vec2 uv=.5+.5*cameraClip.xy/cameraClip.w;
  vec2 direction=vec2(dot(ray,vec3(projectionMatrix[0].x,0.,projectionMatrix[2].x)),
                      dot(ray,vec3(0.,projectionMatrix[1].y,projectionMatrix[2].y)));
  direction=.5*(direction+ray.z*(2.*uv-1.));
  float reach=min(.42,.025*cameraClip.w);
  vec2 sampleUV=uv+direction*reach/max(.05,cameraClip.w-ray.z*reach);
  float thickness=(hullDistance(sampleUV)-cameraClip.w)/max(.2,-ray.z);
  if(thickness<0. || thickness>7.)return water;
  float travel=clamp(thickness,0.,1.4);
  sampleUV=uv+direction*travel/max(.05,cameraClip.w-ray.z*travel);
  float d=(hullDistance(sampleUV)-cameraClip.w)/max(.2,-ray.z);
  if(d<0. || d>min(7.,bedDistance))return water;
  vec4 hull=textureLod(underMap,sampleUV,0.);
  vec3 absorbed=exp(-extinction*(.14+1.54*d));
  vec3 under=hull.rgb*vec3(.69,.90,.97);
  return mix(water,under,.94*absorbed*insideFrame(sampleUV)*hull.a);
}

// A compact GGX distribution rolls highlights into the unresolved
// portion of the slope spectrum instead of clipping the entire sun path.
float glitter(vec3 n,vec3 eye,float nv,float nl,float alpha){
  vec3 h=normalize(eye+keyDir);
  float nh=max(dot(h,n),0.);
  float a2=alpha*alpha;
  float d=1.-nh*nh*(1.-a2);
  float distribution=a2/(3.141593*d*d);
  float smith=.5/max(.001,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
  float f=waterReflectance(dot(eye,h),1./waterIOR);
  return distribution*smith*nl*f;
}

${waterFilterGLSL}

void main(){
  vec3 toEye=cameraPosition-world;
  float dist=length(toEye);
  vec3 eye=toEye/dist;
  if(inspectMode){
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
    gl_FragColor=vec4(base,mix(.20,.69,response)+(.73-.48*response)*grid);
  }else{
    // A closed displacement shell excludes free-surface pixels inside it.
    float beachDepth=10.;
    if(shallows>0. && offshoreData.y<60.){
      // The visible islands end inside 560 m. Fade their repeated bed
      // along with the depth limiter on the outer mesh.
      beachDepth=world.y-bedY(world.xz)+offshoreData.y;
    }
    vec2 shell=vec2(0.);
    if(hullRect.z>0.){
      vec2 uv=(world.xz-hullRect.xy)*hullRect.z+.5;
      if(max(abs(uv.x-.5),abs(uv.y-.5))<.5) shell=textureLod(hullMask,uv,0.).rg;
    }
    // Wind and capillary waves propagate through the material coordinates
    // of the longer swells. Use a separate, deliberately incommensurate
    // period for each octave. Keep the primary FFT phases unshifted.
    vec2 axis=vec2(-windDir.y,windDir.x);
    vec2 windP=vec2(dot(materialXZ,windDir),dot(materialXZ,axis));
    vec4 domain=windDomain(windP);
    vec2 p=domain.xy;
    vec2 dx=dFdx(p),dy=dFdy(p);
    vec2 windDx=dFdx(windP),windDy=dFdy(windP);
    float footprint=max(length(dx),length(dy));
    float pixel=sqrt(max(length(dx)*length(dy),.0000001));
    float level=log2(max(.001,min(footprint,pixel*1.62)*100.));
    float foamLevel=level+log2(float(textureSize(foamMap,0).x)/512.);
    // Normal reconstruction uses material coordinates, so a change of
    // camera or the snapped patch centre does not restart wave phases.
    vec2 dWorldX=dFdx(materialXZ),dWorldY=dFdy(materialXZ);
    float rangeWeight=min(1.,waveReach);
    float distant=smoothstep(23.,119.,dist)*rangeWeight;
    vec2 baseSlope=-waveN.xz/max(.01,waveN.y);
    float resolvedCompression=compression,waterHeight=world.y;
    if(distant>.001 && hostRect.z==0. && waveHeight>.0001){
      vec4 restore=(resolveSwell(materialXZ,dWorldX,dWorldY)-resolvedSwell)*distant;
      baseSlope+=restore.xy;
      resolvedCompression+=restore.z;
      waterHeight+=restore.w;
    }
    // Express the footprint in texture samples. The directional filter
    // recovers short cross-view creases on grazing surfaces without
    // passing unresolved frequencies at the horizon.
    vec3 texels=vec3(float(textureSize(swellMap,0).x),float(textureSize(windMap,0).x),float(textureSize(capillaryMap,0).x));
    vec3 levels=level+log2(texels/128.);
    float l0=levels.x-5.58, l1=levels.y-3.13, l2=levels.z-.73;
    // Keep each 128² phase origin fixed as its own texel centres move.
    vec3 origins=.5*(1./texels-1./128.);
    vec2 major=length(dx)>length(dy)?dx:dy;
    vec2 reach=.25*major*min(1.,pixel*1.62/max(footprint,.00001));
    vec3 split=step(vec3(129.),texels)*smoothstep(1.,1.62,footprint/pixel)*(1.-smoothstep(65.,160.,dist));
    vec4 waves=sampleSeaBand(swellMap,p/41.+origins.xx,l0,reach/41.,split.x,dx/41.,dy/41.);
    vec2 middle=p/8.3+waves.rg*.063;
    vec4 crossSea=sampleSeaBand(windMap,middle+origins.yy,l1,reach/8.3,split.y,dx/8.3,dy/8.3);
    vec2 eddies=texture2D(foamMap,p*vec2(.005,.011)-time*vec2(.012,.002)).rb-.5;
    // The lee of a steep wave shelters the capillary field. Windward
    // faces and the lip carry shorter creases and brighter glints.
    float lee=smoothstep(.03,.46,-dot(windDir,baseSlope));
    float shelter=clamp(.90+.66*eddies.r+.31*eddies.g+1.22*resolvedCompression-.40*lee,.27,1.49);
    vec3 gain=min(spectrumGain,vec3(1.43,1.73,1.36))*vec3(1.02,1.09*shelter,1.01*shelter);
    // Retain the short crosswind reflections on the near faces.
    mat2 twist=mat2(.785,.62,-.62,.785);
    float ca=cos(normalFlow.z),sa=sin(normalFlow.z);
    mat2 orient=mat2(ca,-sa,sa,ca);
    mat2 tile=orient/normalFlow.y;
    vec2 uvFine=tile*p,fdx=tile*dx,fdy=tile*dy;
    float levelFine=level-log2(normalFlow.y)+log2(texels.z/256.);
    float normalTime=time*normalFlow.x;
    vec2 fine,fineCross;
    if(wind==0. && waveHeight==0.){
      // Two gently drifting scales break up the mirror on Flat. Both
      // slopes follow the water, independent of the last FFT frame.
      fine=waterMip(capillaryMap,uvFine/2.65-normalTime*vec2(.085,.013),levelFine,fdx/2.65,fdy/2.65).rg-128./255.;
      fineCross=waterMip(capillaryMap,twist*uvFine/1.41-normalTime*vec2(.11,-.043),levelFine+.86,twist*fdx/1.41,twist*fdy/1.41).rg-128./255.;
      gain.z=.054;
    }else{
      vec2 high=uvFine/1.57+min(normalFlow.x,1.)*(waves.rg*.239+crossSea.rg*.059);
      float capLevel=l2-log2(normalFlow.y);
      fine=sampleSeaBand(capillaryMap,high+origins.zz,capLevel,tile*reach/1.57,split.z,fdx/1.57,fdy/1.57).rg;
      fineCross=sampleSeaBand(capillaryMap,twist*high+.41+origins.zz,capLevel,twist*tile*reach/1.57,split.z,twist*fdx/1.57,twist*fdy/1.57).rg;
    }
    vec2 capillaries=transpose(orient)*(fine+.63*normalFlow.w*mat2(.785,-.62,.62,.785)*fineCross);
    capillaries=windGradient(capillaries,domain.zw);
    // A broad overlap keeps both ripple fields phase-continuous through
    // the transition. Filter individual taps over their own pixel footprint.
    float fade=smoothstep(9.,68.,dist);
    float driftTime=normalTime*(.013+.0012*min(wind,25.));
    float crossGain=crossRipples*smoothstep(.0,.12,gain.x+gain.y);
    float power=windFocus(min(length(materialXZ-hullZone.xy),length(materialXZ-cloudEye.xz)),resolvedSwell.w,waveHeight);
    vec2 bigShape=windCrest(waves.b,power*(1.-smoothstep(.35,1.5,pixel)));
    vec2 chopShape=windCrest(crossSea.b,power*(1.-smoothstep(.08,.38,pixel)));
    waves.b=bigShape.x;
    vec2 small=crossBand(windMap,chopShape.y*crossSea.rg,middle,origins.yy,l1,
       crossGain*(1.-fade)*(1.-smoothstep(.15,.43,pixel)),driftTime);
    vec2 large=crossBand(swellMap,bigShape.y*waves.rg,p/41.,origins.xx,l0,
       crossGain*(.47+.53*fade)*(1.-smoothstep(.68,2.4,pixel)),.43*driftTime);
    // Carry a coherent ridge through the small-scale highlight field.
    // Avoid drowning its profile under uncorrelated capillary normals.
    float lip=power*smoothstep(.04,.31,waves.b+.52*resolvedCompression);
    vec2 ripples=windGradient(large*gain.x+small*gain.y,domain.zw)+capillaries*gain.z*(1.-.39*lip);
    // Carry the energy of lost short waves in larger, resolved groups.
    float seaway=clamp(.65*gain.x+.23*sqrt(waveHeight),0.,1.17);
    vec3 groups=vec3(0.);
    if(waveReach>0. && seaway>.001 && dist>12.){
      float visibility=smoothstep(12.,60.,dist)*(1.-smoothstep(560.,2100.,dist));
      // Group the wind sea into uneven sets. Use low-frequency
      // material-space modulation to break up the repeating FFT tiles.
      float envelope=clamp(1.17+.54*eddies.r+.74*eddies.g,.67,1.53);
      groups=windSea(windP+eddies*.47,windDx,windDy)*(envelope*visibility*seaway*waveReach);
      // As the finer creases disappear, preserve the longer wind-wave
      // faces that are still resolvable between the boat and the horizon.
      baseSlope+=(1.44+.58*distant)*(windDir*groups.x+axis*groups.y);
    }
    float squeeze=resolvedCompression+waves.a*gain.x+.54*crossSea.a*gain.y+.83*groups.z;
    float steep=normalIntensity*clamp(1.+squeeze*(.84+.51*choppiness),.57,1.61);
    vec2 slope=baseSlope+steep*(windDir*ripples.x+axis*ripples.y);
    // A fourth, independent layer of sub-metre creases moves continuously
    // between mesh vertices. Use the same normal above and below water.
    vec2 waveletSlope=vec2(0.);
    float microCrest=0.,microVariance=0.;
    if(normalIntensity*microGain>.0001 && dist<190.+180.*waveReach){
      float blend=normalIntensity*microGain*(1.-smoothstep(80.+44.*waveReach,190.+180.*waveReach,dist));
      vec2 warped=p+.44*waves.rg+.065*crossSea.rg+.095*eddies;
      vec4 facets=surfaceWavelets(warped,dx,dy,min(length(dx),length(dy)));
      facets.xy=windGradient(facets.xy,domain.zw);
      float amplitude=blend*(1.-.32*lip)*clamp(.85+.5*eddies.g+.44*squeeze,.46,1.25);
      microCrest=facets.z*amplitude;
      waveletSlope=(windDir*facets.x+axis*facets.y)*amplitude*clamp(1.+microCrest,.76,1.33);
      slope+=waveletSlope;
      microVariance=facets.w*amplitude*amplitude;
    }
    // Hull shear and raindrops roughen the surface independently.
    float agitation=smoothstep(.011,.19,hullWave.y+.038*abs(hullWave.x));
    if(agitation>.002){
      vec2 d0=textureLod(foamMap,world.xz*.147+time*vec2(-.017,.009),max(0.,foamLevel-2.1)).rb-.5;
      vec2 d1=textureLod(foamMap,world.zx*.553+d0*.102+time*vec2(.029,-.014),max(0.,foamLevel-.6)).rb-.5;
      slope+=agitation*(.108*d0+.16*d1);
    }

    float impacts=0.;
    if(rainRate>0. && pixel<.096 && dist<95.){
      vec3 drops=dropRing(p*3.75,.32,pixel)+dropRing(mat2(.8,.6,-.6,.8)*p*5.73+.37,.84,pixel);
      slope+=windDir*drops.x+axis*drops.y;
      impacts=drops.z;
    }
    float entrained=0.;
    /* KEEL_WAKE_NORMAL */
    float contact=min(1.,foamScale.z*hullFroth(shell.g,hullWave.y,hullWave.x,pixel));
    entrained=max(entrained,contact);
    vec3 n=facetNormal(baseSlope,slope-baseSlope);
    // Transfer subpixel slope variance into specular width. Derivatives
    // are evaluated before the surface splits into the air/water paths.
    vec3 normalDX=dFdx(n),normalDY=dFdy(n);
    float specWidth=min(.074,.21*sqrt(dot(normalDX,normalDX)+dot(normalDY,normalDY)));
    // Finish the derivative quad before removing dry pixels. Otherwise
    // adjacent fragments can read undefined slopes along the beach or
    // hull, causing tiny changes even when simulation time is frozen.
    if(shell.r>.65 || (islandsOn&&beachDepth<=0.) || insideBoat(world))discard;
    if(eyeDepth>0.){
      // Below water the interface normal points towards the eye. Beyond
      // Snell's window only the reflected underwater scene is visible.
      vec3 inward=-n;
      float mu=clamp(dot(inward,eye),.0,1.);
      float transmission=1.-waterReflectance(mu,waterIOR);
      vec3 through=refract(-eye,inward,waterIOR);
      vec3 returned=reflect(-eye,inward);
      float scatter=.37+1.35*(1.-smoothstep(-.82,.04,returned.y));
      vec3 below=(seaTint*scatter+crestTint*(.05+.19*scatter))*(.067+.933*day);
      below*=vec3(.87,.86,1.26);
      if(shallows>0. && returned.y<-.01 && transmission<.99){
        float reach=traceBank(world,returned,72.);
        if(reach<72.){
          vec3 point=world+returned*reach;
          vec3 bed=sandRadiance(point,max(.01,pixel),1.-.84*overcast);
          below=mix(below,bed,exp(-extinction*reach)*(1.-smoothstep(54.,72.,reach)));
        }
      }
      vec2 bend=(mat3(viewMatrix)*vec3(-slope.x,0.,-slope.y)).xz;
      if(mirrorOn&&reprojection.w>0.){
        vec2 uv=.5+.5*reprojection.xy/reprojection.w-bend*vec2(.121,.39)/${mirrorScale};
        vec4 hull=textureLod(mirrorMap,uv,0.);
        float weight=insideFrame(uv);
        below=below*(1.-weight*hull.a)+weight*hull.rgb*vec3(.39,.75,.81);
      }
      #ifdef KEEL_WATER_RAYS
        vec4 hullRay=reflectHull(world,returned,specWidth,true);
        below=below*(1.-hullRay.a)+hullRay.rgb;
      #endif
      vec3 light=vec3(0.);
      if(transmission>.001){
        light=skyColor(through);
        light+=keyRGB*pow(max(0.,dot(through,keyDir)),380.)*1.75;
        if(hasClouds&&!clearSky)light=withClouds(light,through,.65);
        light=weatherLight(light,through,.65);
        if(underOn){
          vec3 ray=mat3(viewMatrix)*through;
          vec2 uv=.5+.5*cameraClip.xy/cameraClip.w+.46*ray.xy/max(cameraClip.w,1.);
          vec4 o=textureLod(underMap,uv,0.);
          float visible=insideFrame(uv)*step(cameraClip.w,hullDistance(uv));
          light=light*(1.-visible*o.a)+visible*o.rgb;
        }
      }
      float skyLight;
      float shadow=waterLight(skyLight);
      vec3 result=mix(below,light*vec3(.71,.95,1.),transmission);
      result*=.66+.34*shadow;
      float froth=foamScale.x*clamp(entrained*(.79+.58*eddies.r),0.,1.);
      result=mix(result,vec3(.24,.56,.64)*(.08+.92*day)*(.5+.5*shadow),froth);
      gl_FragColor=vec4(result,seaTag());
    }else{
    float nv=dot(n,eye);
    // Fine detail on the far face of a wave is hidden by the near face.
    if(nv<.018)n=normalize(n+eye*(.018-nv));
    nv=clamp(dot(n,eye),.001,1.);
    float nl=max(0.,dot(n,keyDir));
    vec3 reflected=reflect(-eye,n);
    float skyLight;
    float shadow=waterLight(skyLight);
    float highSun=smoothstep(.02,.40,keyDir.y);
    float peak=clamp(.47+waterHeight/(.08+waveHeight+.34*abs(hullWave.x)+1.85*abs(offshoreData.x))+.87*waves.b*gain.x+.38*microCrest+1.82*groups.z,.0,1.);
    float sunThrough=pow(max(0.,dot(-eye,keyDir)),4.);
    float topMask=smoothstep(waveTopThreshold,max(1.,waveTopThreshold+.001),peak);
    float crest=topMask*smoothstep(.0,.68,waveHeight+.025*wind);
    float scatter=(.185+.63*sunThrough)*crest*(.32+1.1*max(.0,1.-nl))+
                   .54*max(.0,squeeze)*(.46+.54*crest);
    float beam=.63+.37*highSun;
    float surge=.91+.63*eddies.r+.24*eddies.g;
    // Keep submerged light and foam on the original water palette.
    vec3 depthTint=seaTint*(.125+nl*.70+.69*peak)*beam*surge+mix(crestTint,waveTopTint,topMask)*scatter;
    depthTint*=vec3(1.,1.-dusk*.17,1.-dusk*.21)*(.057+.943*day);
    // Deep faces stay blue. Forward scattering brightens only the lit
    // edges of crests, including at a low viewing angle.
    float ridge=smoothstep(waveTopThreshold+.06,max(.96,waveTopThreshold+.14),peak)*smoothstep(.008,.33,squeeze+.085);
    float sheen=(.22+.78*sunThrough)*highSun*(.5+.5*nl);
    // Footprint-filtered refraction avoids refracting an entire sandbar
    // through one sparkly facet at a grazing angle.
    float smoothRay=.48*smoothstep(.035,.49,pixel);
    vec3 through=refract(-eye,normalize(mix(n,normalize(vec3(-baseSlope.x,1.,-baseSlope.y)),smoothRay)),1./waterIOR);
    depthTint=waterColumnColor(depthTint,through,max(.001,pixel));
    depthTint*=vec3(.9,.89,.97)*(.76+.46*peak);
    // A grazing ray through a thin, converging lip sees light from
    // the sunward face. Use the longer wave slope for the optical path,
    // keeping the short ripples out of the absorption length.
    vec3 faceNormal=normalize(vec3(-baseSlope.x,1.,-baseSlope.y));
    float lipWidth=1.-smoothstep(.06,.68,dot(faceNormal,eye));
    float transmission=ridge*lipWidth*(.22+.78*sunThrough)*day;
    vec3 lipLight=exp(-attenuation*(.44+.80*(1.-peak)));
    depthTint+=waveTopTint*ridge*sheen*day*.63+transmission*lipLight*vec3(.11,.39,.33);
    depthTint*=.71+.29*smoothstep(-.35,.73,dot(faceNormal,keyDir));
    depthTint*=(.29+.71*shadow);
    // A portion of the upwelling field is trapped under the surface.
    // Approximate one more scattering event in the upper water column.
    // This source is lit by the same sky and shadows as the first pass.
    float lit=(.057+.943*day)*(.36+.64*shadow)*beam;
    vec3 upwelling=lit*(seaTint*(.83+.28*highSun)+crestTint*.09+waveTopTint*(.27*ridge));
    vec3 trapped=upwelling*diffuseInternal(waterIOR)*exp(-extinction*(2.2+.63*waveHeight));
    depthTint+=trapped*(.34+.31*ridge)*smoothstep(.0,.28,beachDepth);
    // Trace from the moving wave, in world space. Attenuate sunlight
    // on its way down and the reflected bottom radiance on the return.
    float bedDistance=72.;
    if(shallows>0. && dist<610. && through.y<-.005){
      bedDistance=traceBank(world,through,72.);
      if(bedDistance<72.){
        vec3 point=world+through*bedDistance;
        vec3 bottom=sandRadiance(point,max(.001,pixel),mix(.30,1.,skyLight)*(1.-.86*overcast));
        vec3 tau=exp(-extinction*bedDistance);
        float visible=(1.-smoothstep(280.,610.,dist))*(1.-smoothstep(54.,72.,bedDistance));
        // The rough water above the shoals scatters blue-green light
        // even where a warm, shallow sand floor is visible.
        vec3 column=depthTint*(1.-tau*tau)+bottom*tau;
        depthTint=mix(depthTint,column,visible);
      }
    }
    float rise=.012+(.025+.16*(1.-peak))*waveHeight;
    depthTint=crestReturn(depthTint,upwelling,through,faceNormal,ridge,rise,
                         min(bedDistance,.3+1.6*waveHeight));
    if(underOn && dist<95.)depthTint=refraction(depthTint,through,bedDistance);

    // The same physical footprint loses the same bands at either texture size.
    float unresolved=.34*smoothstep(.2,3.8,level-.73)+.37*smoothstep(.3,4.,level-3.13)+.29*smoothstep(.1,4.,level-5.58);
    float rough=clamp(normalIntensity*length(gain)*.61+.28*agitation,.0,1.65);
    // A grazing lobe can reflect off a neighbouring wave before
    // reaching the sky. Use the unresolved slope and the local wave
    // face to estimate the angular width of the obstructing surface.
    float width=(.070+.049*unresolved)*rough+.28*min(.42,length(baseSlope));
    vec4 lobe=waveBounce(reflected,width*(1.-.38*ridge));
    vec3 ray=lobe.xyz;
    vec3 reflection=skyColor(ray);
    if(hasClouds && !clearSky){
      vec3 clouded=withClouds(reflection,ray,.35+1.32*rough+2.49*unresolved);
      // The reflected cone spreads beyond an isolated cloud. A solid
      // overcast layer still covers the full cone in weatherLight.
      float blur=clamp(rough*(.13+.28*unresolved),0.,.50);
      reflection=mix(clouded,reflection,blur);
    }
    reflection=weatherLight(reflection,ray,1.+2.*unresolved);
    reflection=mix(reflection,upwelling+trapped*.34,lobe.w);
    float occlusion=0.;
    if(mirrorOn && reprojection.w>0.){
      vec2 lowSlope=slope-.42*waveletSlope-steep*gain.z*.47*(windDir*capillaries.x+axis*capillaries.y);
      vec2 bend=(mat3(viewMatrix)*vec3(-lowSlope.x,0.,-lowSlope.y)).xz;
      vec2 uv=.5+.5*reprojection.xy/reprojection.w + bend*vec2(.111,.42)/${mirrorScale};
      vec4 image=textureLod(mirrorMap,uv,0.);
      float visible=insideFrame(uv);
      occlusion=visible*image.a;
      reflection=reflection*(1.-occlusion)+image.rgb*visible;
    }
    // Integrate the unresolved projected slope into the incidence
    // angle. At grazing angles a pixel sees more of the faces turned
    // toward it, so a rough sea never becomes a perfect sky mirror.
    float spread=rough*(.018+.079*unresolved);
    #ifdef KEEL_WATER_RAYS
      vec4 hullRay=reflectHull(world,reflected,specWidth+spread,false);
      reflection=reflection*(1.-hullRay.a)+hullRay.rgb;
      occlusion=mix(occlusion,1.,hullRay.a);
    #endif
    float incidence=sqrt(nv*nv+spread*spread*(1.-nv*nv));
    float fresnel=waterReflectance(incidence,1./waterIOR);
    vec3 color=mix(depthTint*(1.-.38*occlusion),reflection,fresnel);
    // Preserve the long-wave face contrast without re-shadowing the
    // reflected sky and the returned light in every trough.
    float face=dot(baseSlope,eye.xz);
    float flank=dot(baseSlope,keyDir.xz);
    float relief=clamp(3.2*groups.z+1.5*face-.89*flank+.96*resolvedCompression,-.27,.68);
    color*=1.+distant*relief*(1.-smoothstep(800.,2450.,dist))*(1.-.67*fresnel);
    color+=(waveTopTint*.31*ridge+mix(crestTint,waveTopTint,topMask)*.36*max(0.,groups.z))*day*distant*(.43+.57*shadow);
    // Let less skylight into the hollow behind the transom and brighten
    // the forward faces of the raised shoulders. No change to elevation.
    float shelterWake=smoothstep(.025,.87,-hullWave.x);
    float wall=smoothstep(.07,.53,hullWave.y);
    // Strongly curved shoulders and the sheltered trough are distinct
    // even over bright shallow sand. The sign and gradient come from
    // the solver, so this disappears with hull interaction disabled.
    float cavity=shelterWake*(.90+.10*wall);
    color*=mix(vec3(1.),vec3(.23,.39,.53),cavity);
    color+=crestTint*wall*smoothstep(.045,.72,hullWave.x)*(.17+.55*nl)*day*shadow;
    color+=crestTint*max(0.,hullWave.x)*(.13+.54*nl)*(.03+.97*day)*shadow;
    float alpha=.0048+rough*(.010+.043*unresolved)+.081*sqrt(microVariance);
    alpha+=.013*distant+.031*sqrt(rainRate);
    alpha=sqrt(alpha*alpha+.55*specWidth*specWidth);
    float spec=glitter(n,eye,nv,nl,alpha);
    float glint=spec*(.61+.56*highSun)*smoothstep(.002,.11,nv);
    glint*=shadow*(1.-occlusion)*(.27+.73*day);
    // Preserve specular headroom for the camera's final exposure. Bound
    // subpixel GGX spikes to control fireflies in the shutter integration.
    color+=keyRGB*min(32.,glint);
    float path=pow(max(0.,dot(normalize(keyDir+eye),normalize(vec3(-baseSlope.x,1.,-baseSlope.y)))),56.);
    color+=keyRGB*path*(.004+.052*rough)*(.06+.94*day)*shadow*(1.-occlusion);

    // Horizontal compression locates the active crests. Bias the lip of
    // short breaking waves onto the forward face of the wind sea.
    float seaEnergy=clamp(.81*smoothstep(2.,16.,wind)+.48*smoothstep(.34,3.5,waveHeight)*(.4+choppiness),0.,1.);
    if(foamScale.x>0. && capStrength>0. && (seaEnergy>.001 || resolvedCompression>.12 || swellTrail>.001)){
      // Subtract actual hull displacement. Wake and shore foam are independent.
      float gate=crestGate(world.y-hullWave.z);
      float front=clamp(-waves.r*gain.x-.42*crossSea.r*gain.y,-.24,.24);
      float white=1.09*resolvedCompression+.82*waves.a*gain.x+.40*crossSea.a*gain.y+1.40*groups.z;
      float start=.35-.098*seaEnergy-.115*(capStrength-1.);
      float load=white+.081*(peak-.5)+.17*front-start;
      // Preserve the history at its original wave coordinates. Only move
      // the surface films downwind, shearing them into slower rafts and
      // faster narrow streamers. The lobes deform with both FFT bands.
      float historySize=float(textureSize(crestMap,0).x);
      vec2 historyOrigin=vec2(.5*(1./historySize-1./128.));
      float historyLevel=level+log2(historySize/128.);
      float history=waterMip(crestMap,p/41.+historyOrigin,historyLevel-5.58,dx/41.,dy/41.).r+
                .43*waterMip(crestMap,middle+historyOrigin,historyLevel-3.13,dx/8.3,dy/8.3).g;
      history*=trailFoam.x*gate;
      float driftSpeed=wind*.016*trailFoam.y;
      float drift=time*driftSpeed;
      vec2 orbit=vec2(dot(foamVelocity,windDir),dot(foamVelocity,axis));
      vec2 flow=p+waves.rg*1.12+crossSea.rg*.11;
      vec2 raftUV=(flow-vec2(drift,0.))*vec2(.041,.077)+eddies*.036;
      vec4 raft=foamFilm(raftUV,max(0.,foamLevel-1.82),(orbit+vec2(driftSpeed,0.))*vec2(.041,.077));
      vec2 torn=flow+.53*(raft.rb-.5)+.12*eddies;
      vec2 shear=(torn-vec2(1.47*drift,0.))*vec2(.034,.32);
      vec4 threads=foamFilm(shear,max(0.,foamLevel+.18),(orbit+vec2(1.47*driftSpeed,0.))*vec2(.034,.32));
      vec2 film=(torn-vec2(.77*drift,0.))*vec2(.142,.209)+.052*threads.rb;
      vec2 filmSpeed=(orbit+vec2(.77*driftSpeed,0.))*vec2(.142,.209);
      vec4 lace=foamFilm(film,max(0.,foamLevel-.18),filmSpeed);
      vec4 flecks=foamFilm(film*3.47+.097*lace.rb,max(0.,foamLevel+1.5),filmSpeed*3.47);

      // Break broad swaths into connected cell walls and open pockets.
      // Widen the transition as the pixel outgrows individual bubbles.
      float pockets=dot(vec4(raft.r,raft.b,lace.r,threads.b)-.5,vec4(.34,.22,.28,.16));
      float rims=.52*raft.g+.33*lace.g+.15*flecks.g;
      float holes=.56*lace.b+.28*flecks.r+.16*flecks.b;
      float cells=smoothstep(.32,.68,holes+.36*(rims-.37)+.52*pockets);
      float unresolvedFoam=smoothstep(.05,.48,pixel);
      float edgeWidth=.033+.09*unresolvedFoam;
      float activation=load+.55*pockets+.14*(holes-.5)+.085*history*gain.x;
      float heads=gate*smoothstep(-edgeWidth,edgeWidth+.061,activation);
      float lip=gate*smoothstep(-.046-edgeWidth,.02,activation)*(1.-smoothstep(.023,.12+edgeWidth,activation));
      float fresh=heads*(.25+.73*cells)+lip*(.26+.35*rims);
      // The history survives the passing front. Concentrate remnants in
      // parallel windrows, with gaps where the film has already drained.
      float ribbons=smoothstep(.40,.74,threads.r+.34*pockets+.16*(lace.g-.37));
      float remnants=max(smoothstep(.038,.57,history)*min(1.,gain.x)*(.68+.32*peak),
                          min(1.5,swellTrail*trailFoam.x));
      float textureCover=(.12+.66*ribbons)*(.24+.54*cells+.43*rims);
      float trails=remnants*max(0.,mix(.4,textureCover,trailFoam.z));
      float foam=clamp(capStrength*(fresh+trails*(1.-heads))*(.12+.96*seaEnergy),0.,.97);
      float openWater=smoothstep(.22,.62,.44*threads.r+.31*flecks.b+.25*raft.b);
      foam*=.48+.38*openWater+.24*rims;

      // At grazing angles retain fractional coverage instead of a solid
      // painted stripe where the projected crest becomes subpixel.
      float sprayLine=smoothstep(.11,.35,white+.09*(peak-.5));
      float coverage=gate*clamp(sprayLine*seaEnergy*capStrength*distant,0.,.65);
      foam=max(foam,coverage*(.20+.40*raft.b));
      float bubbles=clamp((.73*heads+.51*remnants)*seaEnergy*(.45+.56*holes)*capStrength,0.,1.);
      color=mix(color,crestTint*(.07+.97*day)*(.5+.5*shadow),.55*foamScale.x*bubbles);
      float foamLight=(.058+.942*day)*(.57+.43*shadow)*(.72+.27*nl);
      foamLight*=.73+.27*flecks.r+.21*rims+.20*lip;
      vec3 whiteWater=vec3(.86,.95,1.)*foamLight*vec3(1.,1.-.25*dusk,1.-.39*dusk);
      color=mix(color,whiteWater,foamScale.x*foam);
    }
    color+=vec3(.69,.85,.98)*impacts*(.065+.65*day+flash)*(.38+.62*nv);
    color+=vec3(.11,.18,.28)*flash*(.38+.62*peak);
    /* KEEL_WAKE_COLOUR */
    float wash=swash(beachDepth,pixel,dist,squeeze,peak);
    float aeration=1.-(1.-wash)*(1.-contact);
    vec3 bubbleLight=vec3(.84,.95,.97)*vec3(1.,1.-.19*dusk,1.-.32*dusk);
    bubbleLight*=(.048+.952*day)*(.54+.46*shadow)*(.72+.28*nl);
    color=mix(color,bubbleLight,foamScale.x*aeration);
    if(contourWake){
      // Bathymetric-style lines are measured from the incoming surface
      // at each fragment. They track real 10 cm steps on the model grid.
      float level=10.*abs(hullWave.z),width=max(.001,fwidth(level));
      float edge=abs(fract(level+.5)-.5);
      float contour=(1.-smoothstep(.20,1.08,edge/width))*step(.5,level)*(1.-smoothstep(.4,.99,width));
      vec3 tint=hullWave.z<0.?vec3(.013,.146,.64):vec3(.94,.24,.055);
      float amount=smoothstep(.02,.42,abs(hullWave.x));
      color=mix(color,tint,amount*.37);
      color=mix(color,mix(tint,vec3(1.),.60),.87*contour);
    }
    // Fade only the finite edge of the ocean mesh. The depth-aware
    // volume handles atmospheric attenuation over every surface.
    float boundary=smoothstep(2200.,5400.,dist);
    if(boundary>0.)color=mix(color,skyColor(normalize(vec3(-eye.x,.001,-eye.z))),boundary);
    gl_FragColor=vec4(max(vec3(0.),color),seaTag());
    }
  }
  #include <colorspace_fragment>
}
`;
}
