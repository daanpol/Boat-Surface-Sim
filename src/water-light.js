import {distantSurface} from './sea-distance.js';
import {waveletShader} from './wavelets.js';
// The same atmospheric radiance and Cloud Lab layers illuminate the sky
// and the sea. Water colours and offscreen buffers are in linear RGB.
export function waterFragment(atmosphere){
  return /* glsl */`
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
`+atmosphere+/* glsl */`
varying vec3 world, waveN;
varying vec2 materialXZ;
varying float waterSpeed;
// The resolve pass reads this tag from the opaque scene buffer. The
// inspection view retains its real opacity and never uses shutter blur.
float seaTag(){return .25+.04*clamp(waterSpeed,-5.,5.);}
varying float compression;
varying vec3 hullWave;
varying vec4 reprojection,cameraClip;
uniform float waveHeight,choppiness,capStrength,eyeDepth;
uniform bool contourWake;
uniform vec3 spectrumGain,seaTint,crestTint,attenuation;
uniform vec2 cameraRange;
uniform mat4 projectionMatrix;
uniform bool mirrorOn,underOn;
uniform sampler2D mirrorMap,underMap,underDepth;
uniform vec4 hullRect;
uniform sampler2D hullMask;
uniform sampler2D swellMap,windMap,capillaryMap,crestMap;
${waveletShader}
${distantSurface}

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
  return -perspectiveDepthToViewZ(textureLod(underDepth,uv,0.).x,cameraRange.x,cameraRange.y);
}
vec3 refraction(vec3 water,vec3 incident,vec3 n) {
  vec3 ray=mat3(viewMatrix)*refract(incident,n,.7502);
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
  if(d<0. || d>7.)return water;
  vec4 hull=textureLod(underMap,sampleUV,0.);
  vec3 absorbed=exp(-attenuation*(.17+d));
  vec3 under=hull.rgb*vec3(.5,.82,.93)+.075*water;
  return mix(water,under,.83*absorbed*insideFrame(sampleUV)*hull.a);
}

float pow5f(float x){float x2=x*x;return x2*x2*x;}
float fresnelWater(float c){return .0204+.9796*pow5f(1.-c);}

// A compact GGX distribution rolls highlights into the unresolved
// portion of the slope spectrum instead of clipping the entire sun path.
float glitter(vec3 n,vec3 eye,float nv,float nl,float alpha){
  vec3 h=normalize(eye+keyDir);
  float nh=max(dot(h,n),0.);
  float a2=alpha*alpha;
  float d=1.-nh*nh*(1.-a2);
  float distribution=a2/(3.141593*d*d);
  float smith=.5/max(.001,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
  float f=fresnelWater(clamp(dot(eye,h),.0,1.));
  return distribution*smith*nl*f;
}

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
    if(hullRect.z>0. && texture2D(hullMask,(world.xz-hullRect.xy)*hullRect.z+.5).r>.65) discard;
    // Wind and capillary waves propagate through the material coordinates
    // of the longer swells. Use a separate, deliberately incommensurate
    // period for each octave. None of the three wave fields are scrolled.
    vec2 axis=vec2(-windDir.y,windDir.x);
    vec2 p=vec2(dot(materialXZ,windDir),dot(materialXZ,axis));
    vec2 dx=dFdx(p),dy=dFdy(p);
    float footprint=max(length(dx),length(dy));
    float pixel=sqrt(max(length(dx)*length(dy),.0000001));
    float level=log2(max(.001,min(footprint,pixel*1.62)*100.));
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
    float l0=max(0.,level-5.58);
    float l1=max(0.,level-3.13);
    float l2=max(0.,level-.73);
    vec4 waves=textureLod(swellMap,p/41.,l0)-128./255.;
    vec2 middle=p/8.3+waves.rg*.063;
    vec4 crossSea=textureLod(windMap,middle,l1)-128./255.;
    vec2 high=p/1.57+waves.rg*.239+crossSea.rg*.059;
    vec4 fine=textureLod(capillaryMap,high,l2)-128./255.;
    vec2 eddies=texture2D(foamMap,p*vec2(.005,.011)-time*vec2(.012,.002)).rb-.5;
    float shelter=clamp(.97+.62*eddies.r+.27*eddies.g+.92*compression,.44,1.48);
    vec3 gain=min(spectrumGain,vec3(1.43,1.73,1.36))*vec3(1.02,1.09*shelter,1.01*shelter);
    // Retain the short crosswind reflections on the near faces.
    vec2 fineCross=textureLod(capillaryMap,mat2(.785,.62,-.62,.785)*high+.41,l2).rg-128./255.;
    vec2 capillaries=fine.rg+.63*mat2(.785,-.62,.62,.785)*fineCross;
    vec2 ripples=waves.rg*gain.x+crossSea.rg*gain.y+capillaries*gain.z;
    // Carry the energy of lost short waves in larger, resolved groups.
    float seaway=clamp(.65*gain.x+.23*sqrt(waveHeight),0.,1.17);
    vec3 groups=vec3(0.);
    if(waveReach>0. && seaway>.001 && dist>12.){
      float visibility=smoothstep(12.,60.,dist)*(1.-smoothstep(560.,2100.,dist));
      groups=windSea(p+eddies*.47,dx,dy)*(visibility*seaway*waveReach);
      baseSlope+=1.38*(windDir*groups.x+axis*groups.y);
    }
    float squeeze=resolvedCompression+waves.a*gain.x+.54*crossSea.a*gain.y+.83*groups.z;
    float steep=clamp(1.+squeeze*(.84+.51*choppiness),.57,1.61);
    vec2 slope=baseSlope+steep*(windDir*ripples.x+axis*ripples.y);
    // A fourth, independent layer of sub-metre creases moves continuously
    // between mesh vertices. Use the same normal above and below water.
    vec2 waveletSlope=vec2(0.);
    float microCrest=0.,microVariance=0.;
    if(microGain>.0001 && dist<190.+180.*waveReach){
      float blend=microGain*(1.-smoothstep(80.+44.*waveReach,190.+180.*waveReach,dist));
      vec2 warped=p+.44*waves.rg+.065*crossSea.rg+.095*eddies;
      vec4 facets=surfaceWavelets(warped,dx,dy,min(length(dx),length(dy)));
      float amplitude=blend*clamp(.85+.5*eddies.g+.44*squeeze,.46,1.25);
      microCrest=facets.z*amplitude;
      waveletSlope=(windDir*facets.x+axis*facets.y)*amplitude*clamp(1.+microCrest,.76,1.33);
      slope+=waveletSlope;
      microVariance=facets.w*amplitude*amplitude;
    }
    // Local shear roughens the sloping walls of the depression even when
    // the incident sea is glassy. Leave undisturbed water mirror smooth.
    float agitation=smoothstep(.011,.19,hullWave.y+.038*abs(hullWave.x));
    if(agitation>.002){
      vec2 d0=textureLod(foamMap,world.xz*.147+time*vec2(-.017,.009),max(0.,level-2.1)).rb-.5;
      vec2 d1=textureLod(foamMap,world.zx*.553+d0*.102+time*vec2(.029,-.014),max(0.,level-.6)).rb-.5;
      slope+=agitation*(.108*d0+.16*d1);
    }

    float entrained=0.;
    // Wake bends the local normal
    vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
    if(eyeDepth>0.){
      // Below water the interface normal points towards the eye. Beyond
      // Snell's window only the reflected underwater scene is visible.
      vec3 inward=-n;
      float mu=clamp(dot(inward,eye),.0,1.);
      float cosine2=1.-1.333*1.333*(1.-mu*mu);
      float ct=sqrt(max(0.,cosine2));
      float rs=(1.333*mu-ct)/max(.0001,1.333*mu+ct);
      float rp=(mu-1.333*ct)/max(.0001,mu+1.333*ct);
      float transmission=(1.-.5*(rs*rs+rp*rp))*smoothstep(-.012,.045,cosine2);
      vec3 through=refract(-eye,inward,1.333);
      vec3 returned=reflect(-eye,inward);
      float scatter=.37+1.35*(1.-smoothstep(-.82,.04,returned.y));
      vec3 below=(seaTint*scatter+crestTint*(.05+.19*scatter))*(.067+.933*day);
      below*=vec3(.87,.86,1.26);
      vec2 bend=(mat3(viewMatrix)*vec3(-slope.x,0.,-slope.y)).xz;
      if(mirrorOn&&reprojection.w>0.){
        vec2 uv=.5+.5*reprojection.xy/reprojection.w-bend*vec2(.121,.39);
        vec4 hull=textureLod(mirrorMap,uv,0.);
        float weight=insideFrame(uv);
        below=below*(1.-weight*hull.a)+weight*hull.rgb*vec3(.39,.75,.81);
      }
      vec3 light=vec3(0.);
      if(transmission>.001){
        light=skyColor(through);
        if(hasClouds&&!clearSky)light=withClouds(light,through,.65);
        light+=keyRGB*pow(max(0.,dot(through,keyDir)),380.)*1.75;
        if(underOn){
          vec3 ray=mat3(viewMatrix)*through;
          vec2 uv=.5+.5*cameraClip.xy/cameraClip.w+.46*ray.xy/max(cameraClip.w,1.);
          vec4 o=textureLod(underMap,uv,0.);
          float visible=insideFrame(uv)*step(cameraClip.w,hullDistance(uv));
          light=light*(1.-visible*o.a)+visible*o.rgb;
        }
      }
      float shadow=getShadowMask();
      vec3 result=mix(below,light*vec3(.71,.95,1.),transmission);
      result*=.66+.34*shadow;
      float froth=clamp(entrained*(.79+.58*eddies.r),0.,1.);
      result=mix(result,vec3(.24,.56,.64)*(.08+.92*day)*(.5+.5*shadow),froth);
      gl_FragColor=vec4(result,seaTag());
    }else{
    float nv=dot(n,eye);
    // Fine detail on the far face of a wave is hidden by the near face.
    if(nv<.018)n=normalize(n+eye*(.018-nv));
    nv=clamp(dot(n,eye),.001,1.);
    float nl=max(0.,dot(n,keyDir));
    vec3 reflected=reflect(-eye,n);
    float shadow=getShadowMask();
    float highSun=smoothstep(.02,.40,keyDir.y);
    float peak=clamp(.47+waterHeight/(.08+waveHeight+.34*abs(hullWave.x))+.87*waves.b*gain.x+.38*microCrest+1.82*groups.z,.0,1.);
    float sunThrough=pow(max(0.,dot(-eye,keyDir)),4.);
    float crest=smoothstep(.27,1.,peak)*smoothstep(.0,.68,waveHeight+.025*wind);
    float scatter=(.185+.63*sunThrough)*crest*(.32+1.1*max(.0,1.-nl))+
                   .54*max(.0,squeeze)*(.46+.54*crest);
    float beam=.63+.37*highSun;
    float surge=.91+.63*eddies.r+.24*eddies.g;
    vec3 depthTint=seaTint*(.125+nl*.70+.69*peak)*beam*surge+crestTint*scatter;
    depthTint*=vec3(1.,1.-dusk*.17,1.-dusk*.21)*(.057+.943*day);
    // Deep faces stay blue. Forward scattering brightens only the lit
    // edges of crests, including at a low viewing angle.
    float ridge=smoothstep(.33,.96,peak)*smoothstep(.008,.33,squeeze+.085);
    float sheen=(.22+.78*sunThrough)*highSun*(.5+.5*nl);
    float causticLight=day*highSun*(.35+.65*nl);
    depthTint=waterColumnColor(depthTint,eye,n,max(.001,pixel),dist,causticLight);
    depthTint*=vec3(.9,.89,.97)*(.76+.46*peak);
    depthTint+=crestTint*ridge*sheen*day*.53;
    depthTint*=(.29+.71*shadow);
    if(underOn && dist<95.)depthTint=refraction(depthTint,-eye,n);

    // Sky and planar hull reflections are evaluated separately. A ray that
    // hits the next wave face below the horizon returns dark water light.
    vec3 ray=normalize(vec3(reflected.x,max(.009,reflected.y),reflected.z));
    float unresolved=.34*smoothstep(.2,3.8,l2)+.37*smoothstep(.3,4.,l1)+.29*smoothstep(.1,4.,l0);
    float rough=clamp(length(gain)*.61+.28*agitation,.0,1.65);
    vec3 reflection=skyColor(ray);
    if(hasClouds && !clearSky)reflection=withClouds(reflection,ray,.35+1.32*rough+1.42*unresolved);
    float grazing=smoothstep(-.027,.1+.052*rough,reflected.y);
    float interreflection=mix(.086+.13*unresolved,.88,grazing);
    float airy=1.-exp(-dist*mix(.012,.0028,rangeWeight));
    reflection=mix(reflection,vec3(.16,.33,.51)*(.04+.96*day),.33*airy*(1.-dusk));
    reflection*=mix(vec3(.39,.735,.98),vec3(1.,.959,.936),dusk)*interreflection;
    float occlusion=0.;
    if(mirrorOn && reprojection.w>0.){
      vec2 lowSlope=slope-.42*waveletSlope-steep*gain.z*.47*(windDir*capillaries.x+axis*capillaries.y);
      vec2 bend=(mat3(viewMatrix)*vec3(-lowSlope.x,0.,-lowSlope.y)).xz;
      vec2 uv=.5+.5*reprojection.xy/reprojection.w + bend*vec2(.111,.42);
      vec4 image=textureLod(mirrorMap,uv,0.);
      float visible=insideFrame(uv);
      occlusion=visible*image.a;
      reflection=reflection*(1.-occlusion)+image.rgb*visible;
    }
    float fresnel=fresnelWater(nv);
    float masking=1./(1.+rough*(.027+.057*unresolved)/(.073+max(.0,eye.y)));
    vec3 color=mix(depthTint*(1.-.38*occlusion),reflection,fresnel*masking);
    // Resolve the backlit lip and shadowed face together on the distant
    // surface. Limit contrast against the last strip of sky.
    float face=dot(baseSlope,eye.xz);
    float relief=clamp(2.5*groups.z+1.4*face+.83*resolvedCompression,-.52,.62);
    color*=1.+distant*relief*(1.-smoothstep(620.,1800.,dist));
    color+=crestTint*(.21*ridge+.18*max(0.,groups.z))*day*distant;
    // Let less skylight into the hollow behind the transom and brighten
    // the forward faces of the raised shoulders. No change to elevation.
    float shelterWake=smoothstep(.025,.93,-hullWave.x);
    color*=mix(vec3(1.),vec3(.31,.43,.58),shelterWake);
    color+=crestTint*max(0.,hullWave.x)*(.13+.54*nl)*(.03+.97*day)*shadow;
    float alpha=.0048+rough*(.010+.043*unresolved)+.081*sqrt(microVariance);
    alpha+=.013*distant;
    float spec=glitter(n,eye,nv,nl,alpha);
    float glint=spec*(.61+.56*highSun)*smoothstep(.002,.11,nv);
    glint*=shadow*(1.-occlusion)*(.27+.73*day);
    // Preserve specular headroom for the camera's final exposure. Bound
    // subpixel GGX spikes to control fireflies in the shutter integration.
    color+=keyRGB*min(32.,glint);
    float path=pow(max(0.,dot(normalize(keyDir+eye),normalize(vec3(-baseSlope.x,1.,-baseSlope.y)))),56.);
    color+=keyRGB*path*(.004+.052*rough)*(.06+.94*day)*shadow*(1.-occlusion);

    // Horizontal compression locates the active crests. Older, weaker
    // foam remains in the FFT material frame and tears into cellular rafts.
    float seaEnergy=clamp(.81*smoothstep(2.,16.,wind)+.48*smoothstep(.34,3.5,waveHeight)*(.4+choppiness),0.,1.);
    if(capStrength>0. && (seaEnergy>.001 || resolvedCompression>.12)){
      vec2 flow=p+waves.rg*1.6+crossSea.rg*.16;
      vec4 raft=textureLod(foamMap,flow*.056+time*vec2(-.008,.001),max(0.,level-2.2));
      vec4 lace=textureLod(foamMap,flow*.299+raft.rb*.113-time*vec2(.019,.003),max(0.,level+.05));
      // Resolve the thin torn edges in the near field. Keep density
      // at a distance instead of thresholding a grey mip into a white blob.
      vec2 patches=flow*.717+raft.rb*.27+lace.rb*.11-time*vec2(.073,.008);
      vec4 flecks=textureLod(foamMap,patches,max(0.,level+.72));
      vec4 grains=textureLod(foamMap,2.1*patches+flecks.rb*.08,max(0.,level+1.94));
      float residual=textureLod(crestMap,p/41.,l0).r+.36*textureLod(crestMap,middle,l1).g;
      float pockets=.32*raft.r+.21*raft.b+.26*lace.r+.21*flecks.b-.50;
      float white=1.10*resolvedCompression+gain.x*waves.a*.81+gain.y*crossSea.a*.41+1.44*groups.z;
      float activation=white+.08*(peak-.5)+.53*pockets+.132*residual*gain.x;
      float start=.318-.058*seaEnergy-.136*(capStrength-1.);
      float holes=.51*flecks.r+.29*grains.b+.20*grains.a;
      float heads=smoothstep(start-.055,start+.16,activation+(.26+.17*seaEnergy)*(holes-.5));
      float streaks=smoothstep(.15,.83,residual+.79*pockets)*(.7+.30*peak)*min(1.,gain.x);
      float rims=.34*flecks.g+.42*lace.g+.24*grains.g;
      float broken=clamp(.43+1.8*pockets+.48*rims+1.68*(holes-.50),0.,1.);
      float foam=clamp(capStrength*(heads+.44*streaks)*broken*(.17+.87*seaEnergy),0.,.97);
      // Distant whitecaps occupy only a fraction of a pixel. Integrate
      // their coverage from crest compression and the unfiltered band.
      float sprayLine=smoothstep(.11,.34,white+.09*(peak-.5));
      float coverage=clamp(sprayLine*seaEnergy*capStrength*distant,0.,.65);
      foam=max(foam,coverage*(.27+.32*raft.b));
      float foamLight=(.058+.942*day)*(.57+.43*shadow)*(.72+.27*nl)*(.83+.32*grains.r+.17*rims);
      float bubbles=clamp((heads+.69*streaks)*seaEnergy*(.52+.47*holes)*capStrength,0.,1.);
      color=mix(color,crestTint*(.07+.97*day)*(.5+.5*shadow),.53*bubbles);
      vec3 whiteWater=vec3(.86,.95,1.)*foamLight*vec3(1.,1.-.25*dusk,1.-.39*dusk);
      color=mix(color,whiteWater,foam);
    }
    // Distant waves lose contrast through sea spray and atmospheric haze.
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
    float haze=1.-exp(-dist*(.0011+wind*.000062)/(1.+.87*waveReach));
    haze=max(haze,smoothstep(1250.,4000.,dist));
    vec3 horizon=skyColor(normalize(vec3(-eye.x,.035,-eye.z)));
    color=mix(color,horizon*.46,.92*haze);
    gl_FragColor=vec4(max(vec3(0.),color),seaTag());
    }
  }
  #include <colorspace_fragment>
}
`;
}
