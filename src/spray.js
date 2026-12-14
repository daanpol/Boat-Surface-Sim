import * as T from 'three';

const { clamp, smoothstep }=T.MathUtils;
const g=9.80665;
const limit=3072;

// Vincent et al., Fluid dynamics of diving wedges, §4.1, Fig. 8 and
// Eqs. 2 and 6. https://arxiv.org/html/1707.09420v2
// For vertical entry of a symmetric wedge, the tip travels faster than
// the horizontal jet root. S is a speed in the local water frame. It is
// not the vertical launch velocity or the velocity of the whole sheet.
export function splashTip(entry,deadrise,out={}){
  const W=Number.isFinite(entry)?Math.max(0,entry):0;
  const beta=clamp(Number.isFinite(deadrise)?deadrise:Math.PI/4,Math.PI/6,Math.PI/3);
  const rootRatio=.5*Math.PI/Math.tan(beta);
  const speedRatio=1.55*rootRatio;
  // Intersection with the descending face requires
  // S sin(theta) + W = S cos(theta) tan(beta).
  const theta=beta-Math.asin(Math.cos(beta)/speedRatio);
  out.rootSpeed=W*rootRatio;out.speed=W*speedRatio;
  out.angle=theta;
  out.lateral=out.speed*Math.cos(theta);
  out.vertical=out.speed*Math.sin(theta);
  return out;
}

// One draw for the spray sheet, fine droplets and wind-blown mist.
// Project velocity into the image plane so fast drops leave short streaks.
// These are world-space particles, independent of subsequent hull motion.
const vertexShader=/* glsl */`
attribute vec4 originSize;
attribute vec4 velocityMist;
attribute vec2 opacitySeed;
varying vec2 coord;
varying vec3 style;
uniform float bufferHeight;
void main(){
  vec4 p=modelViewMatrix*vec4(originSize.xyz,1.);
  vec3 v=mat3(modelViewMatrix)*velocityMist.xyz;
  vec2 flow=v.xy-p.xy*(v.z/min(-.1,p.z));
  float speed=length(flow);
  vec2 along=speed>.001 ? flow/speed : vec2(0.,1.);
  vec2 across=vec2(-along.y,along.x);
  float unitPerPx=max(.00001,-2.*p.z/(bufferHeight*projectionMatrix[1][1]));
  float width=max(1.65*unitPerPx,originSize.w);
  float streak=velocityMist.w<.5 ? min(3.6*width,speed*.008) : 0.;
  // Thin sheets open along the projected ejection direction. When seen
  // end on they foreshorten into patches of aerated water.
  #ifdef DRIVE_SPRAY
    if(velocityMist.w>1.5)streak=min(1.2*width,speed*.033);
  #else
    if(velocityMist.w>1.5)streak=min(2.6*width,speed*.059);
  #endif
  #ifdef SPINDRIFT
    // Stretch a soft tuft along the projected wind. Viewed end-on, the
    // same plume foreshortens to a patch instead of a horizontal streak.
    if(velocityMist.w>.5)streak=min(6.7*width,speed*.245);
  #endif
  float stretch=width+streak;
  coord=2.*position.xy;
  p.xy+=.5*(across*width*coord.x+along*stretch*coord.y);
  float fade=clamp(originSize.w/width,.095,1.);
  style=vec3(opacitySeed.x*fade,opacitySeed.y,velocityMist.w);
  gl_Position=projectionMatrix*p;
}`;
const fragmentShader=/* glsl */`
varying vec2 coord;
varying vec3 style;
uniform vec3 tint;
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
void main(){
  float r2=dot(coord,coord);
  if(r2>=1.)discard;
  float opacity;
  if(style.z>1.5){
    // Narrow streams break into ribs as the sheet fans out. The pattern
    // is fixed to each parcel so noise does not flicker between frames.
    float t=.5+.5*coord.y;
    float x=(coord.x+.13*coord.y*(style.y-.5))/(.42+.58*t);
    vec2 p=vec2(4.3*x,1.3*t)+style.y*61.;
    float jets=.62*noise2(p)+.38*noise2(2.7*p);
    float mask=(1.-smoothstep(.15,1.,abs(x)))*(1.-r2);
    #ifdef DRIVE_SPRAY
      // The coherent stream frays into filaments and diffuse droplets.
      vec2 fine=vec2(12.,7.)*coord+style.y*75.;
      float scatter=noise2(fine)*.6+noise2(fine*2.7)*.4;
      opacity=mask*(.16+.84*smoothstep(.2,.72,jets))*smoothstep(.13,.60,scatter);
    #else
      opacity=mask*(.28+.72*smoothstep(.22,.62,jets));
    #endif
  }else if(style.z>.5){
    vec2 p=coord*3.1+style.y*177.;
    float cloud=.58*noise2(p)+.29*noise2(p*2.7)+.13*noise2(p*6.4);
    #ifdef SPINDRIFT
      // Taper the upwind end and fray the spray downwind.
      float rib=coord.x/(.76+.24*coord.y);
      float filaments=noise2(vec2(rib*10.,coord.y*2.7)+style.y*40.);
      r2=min(1.,rib*rib+coord.y*coord.y);
      opacity=(1.-r2)*smoothstep(.31,.77,cloud*.58+.42*filaments);
    #else
      opacity=(1.-r2)*(1.-r2)*smoothstep(.17,.70,cloud);
    #endif
  }else{
    opacity=1.-smoothstep(.12,1.,r2);
  }
  float a=opacity*style.x;
  if(a<.003)discard;
  gl_FragColor=vec4(tint*(.77+.40*style.y),min(a,1.));
  #include <colorspace_fragment>
}`;

function makeMesh(name,capacity){
  const geo=new T.InstancedBufferGeometry();
  const plane=new T.PlaneGeometry(1,1);
  geo.setIndex(plane.index);geo.setAttribute('position',plane.attributes.position);
  const buffer=new T.InstancedInterleavedBuffer(new Float32Array(capacity*10),10);
  buffer.setUsage(T.DynamicDrawUsage);
  geo.setAttribute('originSize',new T.InterleavedBufferAttribute(buffer,4,0));
  geo.setAttribute('velocityMist',new T.InterleavedBufferAttribute(buffer,4,4));
  geo.setAttribute('opacitySeed',new T.InterleavedBufferAttribute(buffer,2,8));
  geo.instanceCount=0;
  const mat=new T.ShaderMaterial({vertexShader,fragmentShader,
    uniforms:{tint:{value:new T.Vector3(1,1,1)},bufferHeight:{value:720}},
    transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
    side:T.DoubleSide,forceSinglePass:true});
  const mesh=new T.Mesh(geo,mat);
  mesh.name=name;
  mesh.frustumCulled=false;mesh.renderOrder=5;
  return {mesh,buffer};
}

export class SprayPool{
  constructor(scene,name,capacity){
    const {mesh,buffer}=makeMesh(name,capacity);
    this.mesh=mesh;this.buffer=buffer;
    scene.add(mesh);
    this.particles=Array.from({length:capacity},()=>({}));
    this.retired=[];
    this.water={};
    this.clearPool();
  }

  clearPool(){
    this.seed=0x5badbeef;
    this.count=this.credit=this.emissions=0;
    this.pulse=this.intensity=0;
    this.mesh.geometry.instanceCount=0;
    this.mesh.visible=false;
  }

  // Local random stream keeps the same trial repeatable at different frame rates.
  random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }

  reserve(count){
    const excess=this.count+count-this.particles.length;
    if(excess>0){
      const pool=this.particles;
      for(let i=0;i<excess;i++)this.retired[i]=pool[i];
      pool.copyWithin(0,excess,this.count);
      this.count-=excess;
      for(let i=0;i<excess;i++)pool[this.count+i]=this.retired[i];
    }
  }

  _advance(dt,sea,env){
    const angle=(env.windDirection??env.direction??0)*Math.PI/180;
    const windX=Math.sin(angle)*(env.wind??0),windZ=-Math.cos(angle)*(env.wind??0);
    const drops=this.particles;
    let live=0;
    for(let i=0;i<this.count;i++){
      const d=drops[i];
      d.age+=dt;
      if(d.age>=d.life)continue;
      // Exact step for gravity and linear drag toward ground-frame wind.
      // Mist entrains quickly while heavy drops keep their launch speed.
      const drag=1-Math.exp(-d.drag*dt),travel=drag/d.drag;
      d.x+=d.vx*travel+windX*(dt-travel);
      d.z+=d.vz*travel+windZ*(dt-travel);
      d.y+=d.vy*travel-g*(dt-travel)/d.drag;
      d.vx+=(windX-d.vx)*drag;d.vz+=(windZ-d.vz)*drag;
      d.vy-=d.vy*drag+g*travel;
      // Retire descending drops as they hit the moving water. The sea depth
      // buffer also hides particles overtaken by a crest during ascent.
      if(d.vy<0 && d.y<d.waterY+.5*(env.wave??0)+.04){
        sea.sample(d.x,d.z,this.water);
        if(d.y<=this.water.h){this.onHit?.(d);continue}
      }
      if(live!==i){drops[i]=drops[live];drops[live]=d}
      live++;
    }
    this.count=live;
  }

  draw(sea,height,xray,gain=1){
    gain=clamp(gain,0,2);
    this.mesh.visible=!xray && this.count>0 && gain>0;
    this.mesh.geometry.instanceCount=this.mesh.visible?this.count:0;
    if(!this.mesh.visible)return;
    const uniforms=this.mesh.material.uniforms;
    const day=sea.uniforms.day.value,dusk=sea.uniforms.dusk.value;
    uniforms.tint.value.set(.94,.988,1).multiplyScalar(.056+.98*day)
      .lerp(sunset,dusk*.69);
    uniforms.bufferHeight.value=height;
    const out=this.buffer.array,size=Math.sqrt(gain);
    for(let j=0,i=0;j<this.count;j++,i+=10){
      const d=this.particles[j],age=d.age/d.life;
      out[i]=d.x;out[i+1]=d.y;out[i+2]=d.z;
      out[i+3]=d.diameter*(d.mist ? .72+age*1.48 : d.sheet ? .75+age : 1-.34*age)*size;
      out[i+4]=d.vx;out[i+5]=d.vy;out[i+6]=d.vz;out[i+7]=d.sheet?2:d.mist;
      out[i+8]=gain*d.alpha*(1-smoothstep(age,d.mist ? .10 : d.sheet ? .18 : .52,1));out[i+9]=d.seed;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0,10*this.count);
    this.buffer.needsUpdate=true;
  }

  dispose(){
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();this.mesh.material.dispose();
    this.reset();
  }
}

export class BowSpray extends SprayPool{
  constructor(scene){
    super(scene,'Bow spray',limit);
    this.forward=new T.Vector3();
    this.edges=[];
    this.jet={};
  }
  reset(){this.clearPool()}

  // Keep the full set of wet edges in the distribution even for a very
  // detailed hull. The finite particle budget is shared among both sides.
  _sources(body,boat,fx,fz,root,front,dt){
    const end=Math.min(0,front+.245*boat.length),line=body.waterline;
    let count=0,running=0,wet=0,impulse=0,newArea=0;
    for(let k=0;k<body.bowCount;k++){
      const c=body.bowContacts[k],i=c.offset;
      if(Math.min(c.az,c.bz)>=end)continue;
      const a=c.az<=end?0:(end-c.az)/(c.bz-c.az);
      const z=c.bz<=end?1:(end-c.az)/(c.bz-c.az);
      if(z<=a)continue;
      const dx=line[i+3]-line[i],dy=line[i+4]-line[i+1],dz=line[i+5]-line[i+2];
      const edge=(z-a)*Math.hypot(dx,dy,dz);
      if(edge<1e-8)continue;
      const u=(c.az+(c.bz-c.az)*.5*(a+z)-front)/(end-front);
      const weight=(1-.92*smoothstep(u,.22,1))*edge/boat.beam;
      const forward=Math.max(0,c.vx*fx+c.vz*fz);
      const entry=Math.max(0,-c.vy);
      const verticalNormal=Number.isFinite(c.normalY)?clamp(-c.normalY,0,1):
        Math.cos(clamp(Number.isFinite(c.deadrise)?c.deadrise:Math.PI/4,0,Math.PI/2));
      // Plunging parallel to a vertical wall has no wedge impact.
      const plunge=entry*smoothstep(verticalNormal,0,.2);
      const advance=smoothstep(forward/root,.8,8.5);
      const squeeze=smoothstep(c.impact/root,.06,1.75);
      const slam=smoothstep(plunge/root,.30,2.4);
      const force=.92*advance*squeeze+slam*(.31+.93*squeeze);
      const J=Math.max(0,c.slamImpulse??(c.slamN??0)*dt)*(z-a);
      const added=Math.max(0,c.entryArea??0)*(z-a);
      if(force<.003&&!J&&!added)continue;
      const e=this.edges[count++]??={};
      e.c=c;e.a=a;e.z=z;e.dx=dx;e.dy=dy;e.dz=dz;
      e.forward=forward;e.entry=plunge;
      e.horizontalImpact=Math.max(0,c.impact-entry*verticalNormal);
      e.run=weight*force;e.J=J;e.added=added;
      e.wet=weight*(.08+.54*squeeze+.38*slam);
      running+=e.run;wet+=e.wet;impulse+=J;newArea+=added;
    }
    this.edgeCount=count;this.running=running;this.wet=wet;
    this.impulse=impulse;this.newArea=newArea;
  }

  _launch(e,n,line,fx,fz,scale,root,strength){
    const {c,a,z,dx,dy,dz,forward,entry}=e,i=c.offset;
    const tip=splashTip(entry,c.deadrise,this.jet);
    // The entry term was removed from panel approach before estimating
    // the separate running spray. Pressure changes how much of the
    // horizontal flow turns upward. The running spray is heuristic.
    const horizontal=e.horizontalImpact;
    const running=root*smoothstep(forward/root,.05,1);
    const push=(.29*forward+.87*horizontal+.48*running)*(1+.85*strength);
    const up=(.20*forward+.77*horizontal+.37*running)*(1+1.55*strength);
    const maxSpread=Math.max(15,17*root),maxRise=Math.max(5,14*root);
    const taper=1/(1+strength);
    for(let j=0;j<n;j++){
      const d=this.particles[this.count++];
      const t=a+(z-a)*(j+this.random())/n;
      const x=c.ax+t*(c.bx-c.ax);
      const side=Math.sign(Math.abs(c.normalX)>.18?c.normalX:x)||(this.random()>.5?1:-1);
      const mode=this.random();
      const mist=mode<.29,sheet=!mist&&mode<.50;
      // Faster, heavier drops fly past a lower fan of spray. Mist rises
      // between the two and separates into the wind as the fan collapses.
      // Resolve the wedge vector using the same speed fraction on both
      // axes. Combine independent running and entry energies, then limit
      // extreme extrapolations for imported hulls and rough water.
      const packet=.34+.66*Math.pow(this.random(),taper);
      const spread=Math.min(maxSpread,Math.hypot((.57+.74*this.random())*push,packet*tip.lateral));
      const speed=(.36+.36*this.random())*forward;
      const out=side*(.018+.09*this.random())*scale;
      d.x=line[i]+t*dx-fz*out;d.z=line[i+2]+t*dz+fx*out;
      d.waterY=line[i+1]+t*dy;
      d.y=d.waterY+(.016+.065*this.random())*scale;
      d.vx=c.wx+fx*speed-fz*side*spread+.15*c.vx;
      d.vz=c.wz+fz*speed+fx*side*spread+.15*c.vz;
      const rise=up*(mist ? .35+.64*this.random() : sheet ? .38+.48*this.random() : .28+.89*this.random());
      d.vy=c.wy+Math.min(maxRise,Math.hypot(rise,packet*tip.vertical));
      d.mist=mist?1:0;d.sheet=sheet?1:0;d.seed=this.random();
      d.drag=(mist ? 2.45+1.65*d.seed : sheet ? .72+.32*d.seed : .40+.31*d.seed)/root;
      const diameter=mist ? .32+.50*this.random() : sheet ? .10+.15*this.random() : .014+.031*this.random()**2;
      d.diameter=scale*diameter*(1+(mist ? .78 : sheet ? .57 : .27)*strength);
      d.alpha=mist ? .34+.23*d.seed : sheet ? .53+.29*d.seed : .74+.25*d.seed;
      const life=mist ? (.32+.31*this.random())*(1+.56*strength) : sheet ? .11+.12*this.random()+.12*strength : .27+1.8*d.vy/(g*root);
      d.life=clamp(life*root,.08,2.5);
      d.age=0;
    }
  }

  step(dt,body,sea,boat,env){
    if(!(dt>0))return;
    if(this.count)this._advance(dt,sea,env);
    const scale=clamp(boat.beam/3.5,.13,4),root=Math.sqrt(scale);
    const stats=body.stats,front=stats.forwardContactZ;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const flat=Math.hypot(f.x,f.z);
    const wet=front!=null&&front<0&&body.bowCount&&flat>=.25;
    if(wet)this._sources(body,boat,f.x/flat,f.z/flat,root,front,dt);
    // Compare the integrated bow impulse with a step of vessel weight.
    // Power distinguishes a quick re-entry from a similar, slower load.
    // A short time constant carries a hard hit across rendering frames.
    const weight=Math.max(1,(body.mass??boat.mass)*g);
    const mean=(stats.bowImpulse??(wet?this.impulse:0))/dt;
    const peak=stats.bowImpactN??mean;
    const power=(stats.bowImpactPower??0)/(3*root);
    const load=Math.max(0,(.58*mean+.19*peak+.23*power)/weight);
    this.pulse+=(load-this.pulse)*(1-Math.exp(-dt/(.085*root)));
    this.intensity=1-Math.exp(-6.3*(.43*load+.57*this.pulse));
    if(!wet||!this.edgeCount){this.credit=0;return}

    const severity=this.intensity;
    // Restrict total work but protect new bursts when the pool is full.
    // Live particles remain ordered by birth after each compaction.
    const crowding=smoothstep(this.count/limit,.58,.96);
    const run=Math.min(1.42,this.running)*3160*(1-.38*crowding);
    const burst=severity*7000*(1-.23*crowding);
    this.credit+=(run+burst)*dt/root;
    const count=Math.min(208,Math.floor(this.credit));
    this.credit-=Math.floor(this.credit);
    if(!count)return;
    this.reserve(count);
    // Stratified sampling. Include fully wetted panel loads by spreading
    // their burst across the active edges. Bias toward individual edges
    // with a high local impulse or newly immersed area.
    const phase=this.random();
    let launched=0,acc=0;
    for(let i=0;i<this.edgeCount;i++){
      const e=this.edges[i];
      const base=e.wet/this.wet;
      const share=.48*base+.36*(this.impulse?e.J/this.impulse:base)+.16*(this.newArea?e.added/this.newArea:base);
      const fraction=((this.running?run*e.run/this.running:0)+burst*share)/(run+burst);
      acc+=fraction*count;
      const target=i===this.edgeCount-1?count:Math.min(count,Math.ceil(acc-phase));
      const n=target-launched;
      if(!n)continue;
      launched=target;this.emissions+=n;
      const strength=severity*Math.min(1.20,.62+.38*Math.sqrt(share/base));
      this._launch(e,n,body.waterline,f.x/flat,f.z/flat,scale,root,strength);
    }
  }

}
const sunset=new T.Vector3(.97,.64,.41);
