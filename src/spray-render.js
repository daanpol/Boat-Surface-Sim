import {flight} from './spray-motion.js';
import {seaState} from './wave-settings.js';
import * as T from 'three';
import {sprayAirGLSL} from './spray-air.js';

// The particle layer is resolved at the same size as the scene. The
// geometry is translucent and never changes the ocean/hull depth.
export const sprayDepthGLSL=/* glsl */`
uniform sampler2D sprayDepth;
varying float dropTransmission;
void testDropDepth(){
  if(dropTransmission>=0. && gl_FragCoord.z>texelFetch(sprayDepth,ivec2(gl_FragCoord.xy),0).r)discard;
}
float dropWeight(){
  return dropTransmission<0.?1.:dropTransmission;
}`;

// Apparent travel in camera-plane metres over the shutter interval.
export const dropMotionGLSL=/* glsl */`
uniform mat4 dropPrior;
uniform vec4 dropExposure; // shutter seconds, camera frame fraction, TAA jitter
vec2 dropTravel(vec3 centre,vec3 velocity,vec4 p){
  vec4 old=dropPrior*vec4(centre,1.);
  vec4 now=projectionMatrix*p;
  vec3 travel=mat3(modelViewMatrix)*velocity*dropExposure.x;
  vec2 motion=travel.xy-p.xy*(travel.z/min(-.1,p.z));
  if(old.w>.1 && now.w>.1){
    vec2 camera=.5*(now.xy/now.w-old.xy/old.w)+dropExposure.zw;
    motion+=camera*dropExposure.y*(-2.*p.z)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  }
  return motion;
}
vec3 random3(float seed){
  vec3 p=fract(vec3(seed)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}`;

// originSize      centre of a liquid parcel, diameter (m)
// velocityMist    ground velocity (m/s), 0 drop / 1 mist / 2 sheet / 3 blade streak
// opacitySeed     optical weight, stable random seed
// release         velocity of the emitting part of the hull (m/s), age (s)
// breakup         displacement of finer spray relative to the parcel (m),
//                 fraction of lifetime elapsed
const vertexShader=/* glsl */`
attribute vec4 originSize,velocityMist;
attribute vec2 opacitySeed;
#ifndef SPINDRIFT
  attribute vec4 release,breakup;
#endif
uniform float bufferHeight;
${dropMotionGLSL}
${sprayAirGLSL}
varying float dropTransmission;
uniform bool volumeMist;
uniform vec3 tint,beam,lightDir;
varying vec2 coord;
varying vec4 style;
varying vec3 radiance;

void main(){
  vec3 centre=originSize.xyz;
  vec3 velocity=velocityMist.xyz;
  float diameter=originSize.w,mode=velocityMist.w;
  float seed=opacitySeed.y,alpha=opacitySeed.x,age=0.;
  // The axis of a stream is the velocity relative to its moving source.
  // Using ground speed here makes ribbons point forward through the bow.
  vec3 axis=velocity;
  #ifndef SPINDRIFT
    age=breakup.w;
    vec3 stream=velocity-release.xyz;
    if(mode>.5)axis=mix(stream,velocity,mode>1.5 ? 0. : smoothstep(.10,.74,age));
  #endif
  #ifdef FINES
    // Each copy samples a different fraction of the finer trajectory.
    // The tiny velocity spread widens the fan with flight time. All
    // variation is in world space and follows the simulation clock.
    vec3 h=random3(seed*179.+position.z*29.);
    vec3 kick=random3(seed*47.+position.z*101.)-.5;
    float spread=min(.62,release.w)*(.35+.18*min(16.,length(stream)));
    #ifdef BOW_SPRAY
      spread*=1.24+.55*h.y;
    #endif
    centre+=breakup.xyz*(.16+.84*h.z)+kick*spread;
    axis=velocity+kick*(spread/max(.01,release.w));
    diameter*=mode<.5 ? .27+.56*h.x : mode>1.5 ? .058+.102*h.x : .015+.026*h.x;
    float torn=smoothstep(.04,.31,age);
    alpha*=mode<.5 ? .65 : mode>1.5 ? .46+.79*torn : .71+1.40*torn;
    #ifdef BOW_SPRAY
      diameter*=.36+.56*h.y*h.y;
      alpha*=1.24;
    #endif
    alpha*=.50+.67*h.z;
    seed=h.y;
    mode=0.;
  #endif
  #if !defined(FINES) && !defined(SPINDRIFT)
    // The volume takes over the mist. Leave resolved ribbons and
    // individual droplets in the main depth-tested geometry pass.
    if(volumeMist && mode>.5 && mode<1.5){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
  #endif
  vec4 p=modelViewMatrix*vec4(centre,1.);
  vec3 v=mat3(modelViewMatrix)*axis;
  vec2 flow=v.xy-p.xy*(v.z/min(-.1,p.z));
  float speed=length(flow);
  vec2 along=speed>.001 ? flow/speed : vec2(0.,1.);
  vec2 across=vec2(-along.y,along.x);
  float unitPerPx=max(.00001,-2.*p.z/(bufferHeight*projectionMatrix[1][1]));
  float width=max(1.38*unitPerPx,diameter);
  coord=2.*position.xy;
  float streak=min(3.9*width,speed*.0045);
  #ifdef FINES
    streak=min(4.5*width,speed*.006);
  #endif
  #ifndef SPINDRIFT
    // At race speed the resolved fans carry the white core. Shorten the
    // individual glints and let loose droplets lose contrast in flight.
    float racing=smoothstep(8.,23.,length(release.xyz));
    if(mode<.5){
      alpha*=1.-racing*(.49+.42*smoothstep(.04,.44,release.w));
      streak*=1.-.75*racing;
    }else if(mode>1.5){
      alpha*=1.-.51*racing;
    }
  #endif
  #ifdef SPINDRIFT
    if(mode>.5){
      streak=min(6.7*width,speed*.245);
      if(volumeMist)alpha*=.52+.48*smoothstep(20.,36.,distance(centre,cameraPosition));
    }
  #else
    if(mode>1.5){
      // Extend the strip in 3D along its local trajectory. Its near end
      // cannot reach upstream past the point of emission. The corners
      // retain separate depth values against the sea and the hull.
      float span=min(5.*width/max(.01,length(v)),.047+.027*seed);
      span*=1.-.84*smoothstep(.04,.44,release.w);
      if(mode>2.5)span=min(8.*width/max(.01,length(v)),.066+.093*seed)*(1.-.62*age);
      #ifdef BOW_SPRAY
        span*=.42+.41*seed;
      #endif
      float head=span*.38,tail=min(release.w,span*.62);
      p.xyz+=v*mix(-tail,head,.5+.5*coord.y);
      streak=0.;
    }else if(mode>.5){
      streak=min(1.86*width,speed*.059)*(1.-.73*smoothstep(.03,.46,release.w));
    }
    alpha*=smoothstep(.2,1.3,-p.z);
  #endif
  // Integrate small airborne droplets in the plane of the sensor. Camera
  // tracking can cancel a fast droplet's ground speed or amplify it.
  if(mode<.5 && dropExposure.x>0.){
    vec2 motion=dropTravel(centre,velocity,p);
    float span=length(motion);
    if(span>.001){
      along=motion/span;
      across=vec2(-along.y,along.x);
      float extent=min(20.*unitPerPx,span);
      alpha*=min(1.,(width+streak)/(width+extent));
      streak=extent;
    }
  }
  p.xy+=.5*(across*width*coord.x+along*(width+streak)*coord.y);
  float coverage=clamp(diameter/width,0.,1.);
  style=vec4(alpha*coverage,seed,mode,age);

  // Bright forward scattering when looking into the light, a cool sky
  // fill in shadow, and isolated sunlit facets on the heavy droplets.
  float mu=max(0.,dot(normalize(centre-cameraPosition),lightDir));
  float edge=mu*mu*mu*mu;
  float silver=edge*edge;
  float sparkle=mode<.5 ? 6.4*pow(seed,10.) : 0.;
  #ifdef BOW_SPRAY
    sparkle*=.48;
  #endif
  radiance=tint*(.73+.37*seed)+beam*(.34+.42*edge+1.65*silver+sparkle);
  dropTransmission=sprayAir.x<0.?-1.:sprayTransmission(cameraPosition,centre,length(p.xyz));
  // Dark refracted facets separate the occasional sun glints from a
  // bright cloud backdrop. A parcel keeps its seed across frames.
  if(mode<.5)radiance*=.18+1.04*smoothstep(.06,.68,seed);
  gl_Position=projectionMatrix*p;
}`;

const sheetNoise=/* glsl */`
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise2(vec2 p){
  vec2 f=fract(p),k=floor(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(k),hash(k+vec2(1.,0.)),f.x),
             mix(hash(k+vec2(0.,1.)),hash(k+1.),f.x),f.y);
}
`;

const fragmentShader=/* glsl */`
varying vec2 coord;
varying vec4 style;
varying vec3 radiance;
${sprayDepthGLSL}
${sheetNoise}
void main(){
  testDropDepth();
  float r2=dot(coord,coord);
  if(r2>=1.)discard;
  float opacity;
  vec3 light=radiance;
  #ifndef FINES
  if(style.z>1.5){
    // Long wet ribs, holes in the leading edge and finer ligaments as
    // the sheet tears. Erosion moves through the material as it ages.
    float t=.5+.5*coord.y,age=style.w;
    float bend=(.21*coord.y+.28*(1.-coord.y*coord.y))*(style.y-.5);
    float x=(coord.x+bend)/(.42+.58*t);
    vec2 p=vec2(x*5.,t*1.6-age*.85)+style.y*61.;
    float rib=.67*noise2(p)+.33*noise2(p*2.7);
    float holes=noise2(p*vec2(2.7,5.4)+age);
    float wet=.60*rib+.40*holes+.15*(1.-t)-.29*age;
    float mask=(1.-smoothstep(.46,1.,abs(x)))*(1.-smoothstep(.42,1.,r2));
    opacity=mask*smoothstep(.30,.61,wet);
    if(style.z>2.5)opacity=mask*smoothstep(.13,.51,wet+.15*age);
    #ifdef BOW_SPRAY
      // Thin strands between connected water and the free spray. Filter
      // them back to mean coverage when they no longer span a pixel.
      vec2 uv=vec2(23.*x+3.1*holes,8.*t-5.*age)+style.y*71.;
      float detail=1.-smoothstep(.42,1.3,length(fwidth(uv)));
      float fleck=noise2(uv);
      opacity*=mix(.78,smoothstep(.22,.62,fleck+.20*wet),detail);
      light*=1.+detail*.75*(fleck-.5);
    #endif
    light*=mix(vec3(.48,.75,.86),vec3(1.36),smoothstep(.32,.68,rib));
  }else if(style.z>.5){
    vec2 p=coord*3.1+style.y*177.;
    float cloud=.58*noise2(p)+.29*noise2(p*2.7)+.13*noise2(p*6.4);
    #ifdef SPINDRIFT
      // Taper at the crest, then tear the downwind edge into filaments.
      float rib=(coord.x+.29*(cloud-.5))/(.70+.29*coord.y);
      vec2 q=vec2(12.*rib,2.4*coord.y)+style.y*40.;
      float strands=.65*noise2(q)+.35*noise2(q*2.85);
      float mask=max(0.,1.-rib*rib-coord.y*coord.y);
      opacity=mask*smoothstep(.26,.72,cloud*.49+.51*strands);
      light*=.66+.73*strands;
    #else
      float rib=(coord.x+.23*(cloud-.5))/(.76+.23*coord.y);
      vec2 q=vec2(rib*12.,coord.y*2.3-style.w)+style.y*50.;
      float strands=.64*noise2(q)+.36*noise2(q*2.83);
      float mask=max(0.,1.-rib*rib-coord.y*coord.y);
      opacity=mask*smoothstep(.32,.75,.55*cloud+.45*strands);
      light*=.60+.68*strands;
    #endif
  }else
  #endif
  {
    // Smooth, short, tapered droplet highlights, with subpixel coverage
    // handled by the vertex shader. No thresholded sparkle or lens stars.
    opacity=(1.-smoothstep(.05,.96,r2))*(.80+.20*coord.y);
    light*=.80+.45*max(0.,1.-r2);
  }
  float a=opacity*style.x;
  if(a<.003)discard;
  gl_FragColor=vec4(light,min(a,1.)*dropWeight());
  #include <colorspace_fragment>
}`;

// Both draws share all per-instance data. The fine spray adds small
// quads per parcel without more CPU pools or water-intersection tests.
export function makeSprayMesh(name,capacity,vessel,bow=false){
  const dynamic=n=>new T.InstancedInterleavedBuffer(new Float32Array(capacity*n),n)
    .setUsage(T.DynamicDrawUsage);
  const buffer=dynamic(10),flight=vessel?dynamic(8):null;
  const uniforms={dropPrior:{value:new T.Matrix4()},dropExposure:{value:new T.Vector4(0,0,0,0)},
    sprayDepth:{value:null},sprayAir:{value:new T.Vector3(-1,0,1)},
    volumeMist:{value:false},tint:{value:new T.Vector3()},lightDir:{value:new T.Vector3(0,1,0)},
    beam:{value:new T.Vector3()},bufferHeight:{value:720}};
  function layer(copies){
    const geometry=new T.InstancedBufferGeometry();
    const positions=[],indices=[];
    for(let i=0;i<copies;i++){
      const n=4*i;
      positions.push(-.5,.5,i, .5,.5,i, -.5,-.5,i, .5,-.5,i);
      indices.push(n,n+2,n+1,n+2,n+3,n+1);
    }
    geometry.setIndex(indices);
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('originSize',new T.InterleavedBufferAttribute(buffer,4,0));
    geometry.setAttribute('velocityMist',new T.InterleavedBufferAttribute(buffer,4,4));
    geometry.setAttribute('opacitySeed',new T.InterleavedBufferAttribute(buffer,2,8));
    if(flight){
      geometry.setAttribute('release',new T.InterleavedBufferAttribute(flight,4,0));
      geometry.setAttribute('breakup',new T.InterleavedBufferAttribute(flight,4,4));
    }
    geometry.instanceCount=0;
    const material=new T.ShaderMaterial({vertexShader,fragmentShader,uniforms,
      defines:copies>1?{FINES:1}:{},
      transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
      side:T.DoubleSide,forceSinglePass:true,
      // Preserve the motion classification stored in the scene alpha.
      blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor});
    const mesh=new T.Mesh(geometry,material);
    mesh.name=name+(copies>1?' droplets':'');
    mesh.frustumCulled=false;mesh.renderOrder=copies>1?6:5;
    return mesh;
  }
  const mesh=layer(1),fines=vessel?layer(bow?8:4):null;
  if(bow&&fines){
    mesh.material.defines.BOW_SPRAY=1;
    fines.material.defines.BOW_SPRAY=1;
  }
  if(fines)mesh.add(fines);
  return {mesh,fines,buffer,flight};
}

// A young spray sheet is connected water. Keep short rows of material
// points emitted by one wetted edge or one outlet. Only neighbours emitted
// on consecutive simulation steps form a surface. Each row moves freely in
// the world, so steering can bend the sheet without moving its old end.
const columns=9;
const adjacent=(a,b,limit2)=>(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2<limit2;
export class SprayFilm{
  constructor(parent,limit,rows=32){
    this.rows=rows;
    this.limit=limit;
    this.lanes=[];
    const total=limit*rows*columns;
    const geo=new T.BufferGeometry();
    this.vertices=new T.InterleavedBuffer(new Float32Array(total*7),7).setUsage(T.DynamicDrawUsage);
    geo.setAttribute('position',new T.InterleavedBufferAttribute(this.vertices,3,0));
    geo.setAttribute('film',new T.InterleavedBufferAttribute(this.vertices,4,3));
    geo.setIndex(new T.BufferAttribute(new Uint16Array(total*6),1).setUsage(T.DynamicDrawUsage));
    const material=new T.ShaderMaterial({
      name:'Aerated water sheets',uniforms:parent.material.uniforms,
      defines:parent.material.defines.BOW_SPRAY?{BOW_SPRAY:1}:{},
      transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
      side:T.DoubleSide,forceSinglePass:true,
      blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,
      vertexShader:`
        ${sprayAirGLSL}
        varying float dropTransmission;
        attribute vec4 film;
        varying vec4 vFilm;
        varying vec3 eye;
        void main(){
          vFilm=film;
          eye=cameraPosition-position;
          dropTransmission=sprayAir.x<0.?-1.:sprayTransmission(cameraPosition,position,length(eye));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec4 vFilm;
        varying vec3 eye;
        uniform vec3 tint,beam,lightDir;
        ${sprayDepthGLSL}
        ${sheetNoise}
        void main(){
          // The texture follows the launch coordinates, independent of
          // view or vessel motion. Thin liquid tears first between ribs.
          vec2 uv=vFilm.xy;
          // A loaded propeller throws a dense core. Its upper lip
          // breaks apart into long strands before the free mist takes over.
          bool dense=vFilm.z>=2.;
          float age=dense?vFilm.z-2.:vFilm.z;
          if(dense)uv.y*=.76;
          float fine=1.-smoothstep(.15,.55,length(fwidth(uv)));
          float warp=noise2(uv*vec2(4.,.75));
          vec2 q=vec2(uv.x*21.+1.7*warp,uv.y);
          float strands=noise2(q);
          float holes=noise2(q*vec2(.72,2.4)+strands*.44);
          float grain=mix(.5,noise2(q*vec2(2.94,5.1)),fine);
          float web=.35*strands+.40*holes+.25*grain;
          float remain=web-.08-.64*age;
          float width=.065+min(.23,fwidth(remain)*.65);
          float mask=smoothstep(-width,width,remain);
          float border=smoothstep(0.,.11,min(uv.x,1.-uv.x));
          float alpha=vFilm.w*border*mask*(1.-smoothstep(.46,1.,age));
          #ifdef BOW_SPRAY
            vec2 threads=vec2(uv.x*93.+4.*warp+1.9*holes,uv.y*4.);
            float flake=noise2(threads);
            float resolved=1.-smoothstep(.45,1.1,length(fwidth(threads)));
            float split=smoothstep(.05,.46,age)*resolved;
            alpha*=mix(1.,smoothstep(.21,.60,flake+.19*web),split);
            grain=mix(grain,flake,.65*split);
          #endif
          if(dense){
            float breakup=smoothstep(.08,.92,age);
            float ribs=noise2(vec2(uv.x*72.+warp*3.,uv.y*1.35));
            float coverage=smoothstep(.025,.19,min(uv.x,1.-uv.x)+.24*(ribs-.5));
            float tear=smoothstep(.12,.42,.52*ribs+.48*web-.44*breakup);
            alpha=vFilm.w*coverage*tear*(1.-smoothstep(.20,1.,age));
            grain=.55*grain+.45*ribs;
          }
          vec3 n=cross(dFdx(eye),dFdy(eye));
          n*=inversesqrt(max(dot(n,n),1.e-16));
          vec3 view=normalize(eye);
          float edge=pow(1.-clamp(abs(dot(view,n)),0.,1.),3.);
          float rim=1.-smoothstep(width,width+.15,abs(remain));
          float back=pow(max(0.,dot(-view,lightDir)),5.);
          float glint=pow(max(0.,dot(reflect(-view,n),lightDir)),28.);
          vec3 water=tint*vec3(.39,.66,.76);
          vec3 froth=tint*(.70+.39*grain)+beam*(.17+.54*edge+.7*back);
          vec3 color=mix(water,froth,clamp(.06+strands*.8+rim*.58+age*.47,0.,1.));
          if(dense)color=mix(color,froth,.78);
          color+=beam*(5.2*glint+.72*rim*grain);
          alpha*=smoothstep(.18,.86,length(eye))*(dense?1.12:.48+.38*strands+.30*rim+.25*edge);
          if(alpha<.004)discard;
          testDropDepth();
          gl_FragColor=vec4(color,min(.93,alpha)*dropWeight());
          #include <colorspace_fragment>
        }`
    });
    this.mesh=new T.Mesh(geo,material);
    this.mesh.name=parent.name+' sheets';
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=4;
    parent.add(this.mesh);
    this.reset();
  }

  reset(){
    this.clock=this.tick=0;
    this.mesh.geometry.setDrawRange(0,0);
    for(const lane of this.lanes)if(lane)lane.count=lane.head=0;
  }

  // A bounded number of connected fans shares one draw. Additional drive
  // units retain the independent particle and volumetric transport passes.
  emit(id,life,scale,dense=false){
    const rows=this.rows;
    if(id>=this.limit)return;
    const lane=this.lanes[id]??={head:0,count:0,history:[]};
    const row=lane.history[lane.head]??={points:Array.from({length:columns},flight)};
    lane.head=(lane.head+1)%rows;
    lane.count=Math.min(rows,lane.count+1);
    row.birth=this.clock;
    row.tick=this.tick;
    row.dense=dense;
    row.life=Math.min(rows/60,life);
    row.scale=scale;
    for(const p of row.points)p.alpha=0;
    return row.points;
  }

  advance(dt,sea,env,windX,windZ,advanceDrop){
    const height=sea.state?.wave??seaState(env).wave;
    const rows=this.rows;
    this.clock+=dt;this.tick++;
    for(const lane of this.lanes){
      if(!lane)continue;
      for(let j=0;j<lane.count;j++){
        const row=lane.history[(lane.head-1-j+rows)%rows];
        if(this.clock-row.birth>=row.life){
          // An older, more energetic row can have a longer lifetime.
          if(this.clock-row.birth>=rows/60){lane.count=j;break}
          continue;
        }
        for(const p of row.points){
          if(!p.alpha)continue;
          advanceDrop(p,dt,windX,windZ);
          if(p.vy<0&&p.y<p.waterY+.5*(height)+.04){
            sea.sample(p.x,p.z,this.water??={});
            if(p.y<=this.water.h)p.alpha=0;
          }
        }
      }
    }
  }

  draw(gain){
    const rows=this.rows;
    const geometry=this.mesh.geometry,data=this.vertices.array,indices=geometry.index.array;
    if(!gain){geometry.setDrawRange(0,0);return}
    let n=0,k=0;
    for(let id=0;id<this.lanes.length;id++){
      const lane=this.lanes[id];
      if(!lane)continue;
      let previous=null;
      for(let j=0;j<lane.count;j++){
        const row=lane.history[(lane.head-1-j+rows)%rows];
        const age=(this.clock-row.birth)/row.life;
        if(age>=1){previous=null;continue}
        const join=previous&&row.tick===previous.tick-1;
        const maxGap2=((row.dense?1.58+.95*(this.clock-row.birth):1.03)*row.scale)**2;
        let left=false;
        for(let i=0;i<columns;i++,n++){
          const p=row.points[i];
          if(!p.alpha){left=false;continue}
          const offset=n*7;
          data[offset]=p.x;data[offset+1]=p.y;data[offset+2]=p.z;
          data[offset+3]=i/(columns-1);data[offset+4]=row.birth*13+id*57;
          data[offset+5]=age+(row.dense?2:0);data[offset+6]=p.alpha*gain;
          if(!join)continue;
          const q=previous.points[i];
          const connected=q.alpha&&adjacent(p,q,maxGap2);
          if(connected&&left&&adjacent(p,row.points[i-1],maxGap2)&&adjacent(q,previous.points[i-1],maxGap2)){
            indices[k++]=n-1;indices[k++]=n;indices[k++]=n-columns;
            indices[k++]=n-1;indices[k++]=n-columns;indices[k++]=n-columns-1;
          }
          left=connected;
        }
        previous=row;
      }
    }
    geometry.setDrawRange(0,k);
    if(k){
      for(const field of [this.vertices,geometry.index]){
        field.clearUpdateRanges();
        field.addUpdateRange(0,field===this.vertices?n*7:k);
        field.needsUpdate=true;
      }
    }
  }

  dispose(){
    this.mesh.geometry.dispose();this.mesh.material.dispose();
  }
}
