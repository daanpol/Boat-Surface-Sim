import {fanDrop,flight,sheetNoise} from './spray-motion.js';
import * as T from 'three';
import {dropVertexGLSL,dropFragmentGLSL} from './spray-droplets.js';
import {sprayVertexGLSL} from './spray-air.js';
import {sprayDepthGLSL,dropMotionGLSL} from './spray-render.js';

const {clamp,smoothstep}=T.MathUtils;
const maxStreams=4096;

// Water leaving the chine forms a dense, broken sheet before it separates
// into the isolated drops and suspended aerosol handled by the other passes.
// Each parcel has a world trajectory. Stretch only along its velocity relative
// to the waterline at launch, so that a turn does not swivel the entire fan.
const vertexShader=/* glsl */`
attribute vec4 parcel,flow,pattern;
attribute float lifted;
attribute vec3 ground;
#ifdef BOW_FAN
  attribute vec3 fineDrift,fineSlip;
#endif
uniform float bufferHeight;
${dropMotionGLSL}
uniform vec3 tint,beam,lightDir;
${sprayVertexGLSL}
varying float dropTransmission;
varying vec2 uvFan,fanTravel;
varying vec3 shape;
varying vec3 light;
${dropVertexGLSL}
// Secondary beads peel away from the simulated sheet. position.z is a
// static copy number, so each seed survives compaction of the particle pool.
uniform int activeSheets;
void bead(){
  vec3 h=random3(pattern.x*177.+position.z*31.);
  vec3 kick=random3(pattern.x*79.+position.z*117.)-.5;
  vec3 tuft=random3(pattern.x*71.+floor((position.z-1.)*.25)*43.);
  // Carry small groups out along different ribs of the same sheet.
  // Separation starts at the source, then decays under linear drag.
  float t=pattern.z;
  float speed=length(flow.xyz);
  float drag=mix(4.5,1.35,h.x);
  float decay=exp(-drag*t);
  float spread=min(9.,.57+.23*speed);
  vec3 dv=(tuft-.5+kick*(.23+.55*tuft.y))*spread+flow.xyz*(h.y-.5)*.24;
  vec3 centre=parcel.xyz+dv*((1.-decay)/drag);
  vec3 velocity=ground+dv*decay;
  #ifdef BOW_FAN
    // Fine beads peel off toward the windborne part of the fan.
    // Use its actual velocity for exposure, including through a turn.
    float entrained=(1.-h.x*h.x)*(.22+.76*tuft.x);
    centre+=fineDrift*entrained;
    velocity+=fineSlip*entrained;
  #endif
  float size=min(.003+.008*h.x*h.x*h.x,parcel.w*(.018+.046*h.x*h.x));
  float alpha=flow.w*smoothstep(.002,.061,t)*(.89+1.11*h.y);
  uvFan=position.xy;fanTravel=vec2(0.);
  shape=vec3(0.,h.z,-1.);
  projectDrop(centre,velocity,size,h.z,uvFan,alpha,shape.x,light);
  light*=.65+.46*lifted;
}
void main(){
  if(position.z>0.){
    // The buffer ends with settling streaks. They shed no new spray.
    if(gl_InstanceID>=activeSheets){gl_Position=vec4(2.,2.,2.,1.);return;}
    bead();
    return;
  }
  vec4 p=modelViewMatrix*vec4(parcel.xyz,1.);
  vec3 v=mat3(modelViewMatrix)*flow.xyz;
  vec2 dir=v.xy-p.xy*(v.z/min(-.1,p.z));
  dir*=inversesqrt(max(.0001,dot(dir,dir)));
  vec2 across=vec2(-dir.y,dir.x);
  float diameter=parcel.w;
  #ifdef BOW_FAN
    diameter*=1.-.33*smoothstep(.07,.69,pattern.y);
  #endif
  fanTravel=vec2(0.);
  if(dropExposure.x>0.){
    vec2 trail=dropTravel(parcel.xyz,ground,p);
    float unitPerPx=max(.00001,-2.*p.z/(bufferHeight*projectionMatrix[1][1]));
    float span=length(trail);
    trail*=min(1.,18.*unitPerPx/max(.0001,span))*smoothstep(.45,1.35,span/unitPerPx);
    float height=diameter+min(pattern.w*length(v),diameter*5.);
    fanTravel=clamp(vec2(dot(trail,across),dot(trail,dir))/vec2(diameter,height),-.65,.65);
  }
  // Make room for both ends of a symmetric exposure. The parcel centre
  // and its water-depth test stay attached to the trajectory.
  uvFan=position.xy*(1.+abs(fanTravel));
  float t=uvFan.y;
  // Do not extend through the boat when a parcel has just been released.
  float duration=min(pattern.w,diameter*5./max(.1,length(v)));
  #ifdef BOW_FAN
    duration*=mix(.94,.38,smoothstep(.02,.36,pattern.z))*(.74+.30*pattern.x);
  #endif
  p.xyz+=v*mix(-min(.58*duration,pattern.z),.42*duration,.5+.5*t);
  p.xy+=.5*diameter*(across*uvFan.x+dir*t);
  shape=vec3(flow.w*smoothstep(.35,1.3,-p.z),pattern.xy);
  float mu=max(0.,dot(normalize(parcel.xyz-cameraPosition),lightDir));
  float sun=mu*mu*mu*mu;
  float seed=pattern.x;
  vec3 sky=tint*mix(vec3(.32,.54,.81),vec3(.94,1.12,1.36),lifted);
  float exposed=dropSun(parcel.xyz);
  light=sky*(.56+.58*seed)*mix(vec3(.57,.72,.90),vec3(1.),exposed)
       +beam*(.035+lifted*(.17+.28*seed+.49*sun+.72*sun*sun))*(.15+.85*exposed);
  dropTransmission=sprayAir.x<0.?-1.:sprayTransmission(cameraPosition,parcel.xyz,length(p.xyz));
  gl_Position=projectSpray(p);
}`;

const fragmentShader=/* glsl */`
varying vec2 uvFan,fanTravel;
varying vec3 shape;
varying vec3 light;
uniform sampler2D fibres;
${sprayDepthGLSL}
${dropFragmentGLSL}
vec2 sampleFan(vec2 q){
  float along=q.y;
  float seed=shape.y,age=shape.z;
  float x=q.x+(.10+.13*age)*(1.-along*along)*(seed*2.-1.);
  // Two scales of flow-aligned fibres. The same coordinates advect with
  // each parcel through both the reflection and the main camera.
  vec2 uv=vec2(x,along)+vec2(0.,-.48*age);
  vec2 coarse=texture2D(fibres,uv*vec2(.032,.014)+seed*31.).rg;
  uv+=vec2(.13,.21)*(coarse-.5);
  vec2 wisps=texture2D(fibres,uv*vec2(.118,.081)+seed*19.,-.65).rg;
  // Break the oval outline into fingers correlated with the local flow.
  vec2 edgeUV=vec2(x,along)+(.13+.24*age)*(coarse+.47*wisps-.735);
  float r=max(dot(edgeUV,edgeUV),dot(q,q)*.68);
  float grain=texture2D(fibres,uv*vec2(.22,.41)+seed*41.,-1.).r;
  float noise=dot(coarse,vec2(.27,.12))+dot(wisps,vec2(.25,.16))+.20*grain;
  float edge=sqrt(max(0.,1.-r));
  float front=mix(.44,.69,age*age)+.28*(1.-edge);
  float torn=smoothstep(front-.105,front+.11,noise+.08*edge);
  // The leading edge separates into porous, uneven threads before the
  // free beads take over. Advect both scales in material coordinates.
  vec2 drops=texture2D(fibres,uv*vec2(.34,.57)+wisps*.024+seed*23.,-.35).rg;
  float bits=.42*drops.x+.30*drops.y+.28*grain;
  float erosion=smoothstep(.01,.46,age+.36*(1.-edge));
  torn*=mix(1.,smoothstep(.38,.75,bits+.12*noise),erosion);
  grain=mix(grain,bits,.66);
  float opacity=shape.x*edge*torn*smoothstep(0.,.30,1.-r)*(1.-.57*erosion);
  return vec2(opacity,opacity*(.06+.63*noise+.44*wisps.y+.72*grain));
}
void main(){
  testDropDepth();
  if(shape.z<0.){
    vec3 colour=light;
    float a=shape.x*dropSurface(uvFan,colour);
    if(a<.003)discard;
    gl_FragColor=vec4(colour,min(a,.95)*dropWeight());
    #include <colorspace_fragment>
    return;
  }
  vec2 sampleSum=sampleFan(uvFan);
  if(dot(fanTravel,fanTravel)>.00001){
    vec2 shift=fanTravel*(2./3.);
    sampleSum=(sampleSum+sampleFan(uvFan-shift)+sampleFan(uvFan+shift))/3.;
  }
  if(sampleSum.x<.003)discard;
  gl_FragColor=vec4(light*(sampleSum.y/sampleSum.x),min(.94,sampleSum.x)*dropWeight());
  #include <colorspace_fragment>
}`;

// A repeating, mipmapped two-channel noise tile keeps distant spray
// filtered. A separate seed leaves KEEL's physical particle stream intact.
function texture(){
  const data=new Uint8Array(128*128*2);
  let seed=41429;
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    data[i]=seed>>>24;
  }
  const tile=new T.DataTexture(data,128,128,T.RGFormat);
  tile.wrapS=tile.wrapT=T.RepeatWrapping;
  tile.magFilter=T.LinearFilter;
  tile.minFilter=T.LinearMipmapLinearFilter;
  tile.generateMipmaps=true;
  tile.needsUpdate=true;
  return tile;
}

export class SprayFans{
  constructor(parent,settling,bow=false){
    this.settling=settling;
    this.drops=[];
    this.reset();
    const geometry=new T.InstancedBufferGeometry();
    // One sheet plus six groups of four beads per instance. The backing
    // buffer, update range, depth mask and draw count stay shared.
    const positions=[],indices=[];
    for(let i=0;i<=24;i++){
      const n=4*i;
      positions.push(-1,-1,i,1,-1,i,1,1,i,-1,1,i);
      indices.push(n,n+1,n+2,n,n+2,n+3);
    }
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setIndex(indices);
    const stride=bow?22:16;
    const buffer=this.buffer=new T.InstancedInterleavedBuffer(new Float32Array(maxStreams*stride),stride).setUsage(T.DynamicDrawUsage);
    if(bow){
      geometry.setAttribute('fineDrift',new T.InterleavedBufferAttribute(buffer,3,16));
      geometry.setAttribute('fineSlip',new T.InterleavedBufferAttribute(buffer,3,19));
    }
    geometry.setAttribute('ground',new T.InterleavedBufferAttribute(buffer,3,13));
    geometry.setAttribute('lifted',new T.InterleavedBufferAttribute(buffer,1,12));
    for(const [i,name] of ['parcel','flow','pattern'].entries()){
      geometry.setAttribute(name,new T.InterleavedBufferAttribute(buffer,4,i*4));
    }
    const material=new T.ShaderMaterial({
      name:'Breaking water fans',vertexShader,fragmentShader,defines:bow?{BOW_FAN:1}:{},
      uniforms:{...parent.material.uniforms,fibres:{value:texture()},activeSheets:{value:0}},
      transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
      side:T.DoubleSide,forceSinglePass:true,
      blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
    });
    this.mesh=new T.Mesh(geometry,material);
    this.mesh.name=parent.name+' fans';
    this.mesh.renderOrder=5;
    this.mesh.frustumCulled=false;
    geometry.instanceCount=0;
    parent.add(this.mesh);
  }

  reset(){
    this.seed=0x5bad1982;
    this.count=this.clock=0;
    if(this.mesh)this.mesh.geometry.instanceCount=0;
  }
  random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }

  allocate(){
    const i=this.count++;
    return this.drops[i]??=fanDrop();
  }

  advance(dt,sea,env,windX,windZ,advanceDrop){
    this.clock+=dt;
    let live=0;
    const drops=this.drops;
    const depth=(sea.state?.wave??env.wave??0)*.62+.055;
    for(let i=0;i<this.count;i++){
      const d=drops[i];
      d.age+=dt;
      if(d.age>=d.life)continue;
      advanceDrop(d,dt,windX,windZ);
      if(d.fine)advanceDrop(d.fine,dt,windX,windZ);
      if(d.vy<0&&d.y<d.mean+depth){
        sea.sample(d.x,d.z,this.water??={});
        if(d.y<=this.water.h)continue;
      }
      if(live!==i){drops[i]=drops[live];drops[live]=d}
      live++;
    }
    this.count=live;
  }

  // When the bow lifts, follow the front of the wetted aft pad on this
  // side. A dry side has no substitute emitter at the transom.
  aftEdge(body,side,fx,fz,root,scale){
    let best=null,high=0;
    for(let i=0;i<body.aftCount;i++){
      const c=body.aftContacts[i];
      const x=.5*side*(c.ax+c.bx);
      if(x<=0||c.normalX*side<=0)continue;
      const forward=c.vx*fx+c.vz*fz;
      if(forward<5*root)continue;
      const reach=1-smoothstep(Math.min(c.az,c.bz)/body.length,.10,.46);
      const score=x/scale*smoothstep(c.impact/root,.04,1.45)*reach;
      if(score<=high)continue;
      high=score;
      best=this.pad??={};
      const k=c.offset,line=body.waterline;
      best.c=c;best.a=0;best.z=1;
      best.dx=line[k+3]-line[k];best.dy=line[k+4]-line[k+1];best.dz=line[k+5]-line[k+2];
      best.forward=forward;
      best.push=.26*forward+.78*c.impact;
      best.up=.15*forward+.65*c.impact;
      best.score=score;
    }
    return best;
  }

  // Both the exposed drive and the loaded chine feed the same opaque,
  // stretched core. A thin frayed rim peels off the sides at higher speed.
  curtain(d,root,scale,strength,shade){
    const seed=d.seed;
    d.drag=(.22+.29*seed)/root;
    d.life=Math.min(1.63,.43*root+.094*Math.max(0,d.vy))*(.79+.31*seed);
    d.size=scale*(.43+.50*seed);
    d.alpha=strength*.72*(.76+.41*seed);
    d.span=(.053+.044*seed)*root;
    d.shade=shade;
  }

  // At planing speed a thin ribbon leaves the outside of each sponson.
  // Choose the outboard wetted edge, so a tunnel never shoots through
  // the cockpit. The active station shifts with pitch, heel and impact.
  chines(body,edges,count,fx,fz,scale,root,intensity,dt){
    const line=body.waterline;
    for(const side of [-1,1]){
      let edge=null,score=0;
      for(let j=0;j<count;j++){
        const e=edges[j],c=e.c;
        const x=side*(c.ax+c.bx)*.5;
        if(x<=0||side*c.normalX<-.08||e.forward<5*root)continue;
        const force=smoothstep(c.impact/root,.04,1.45);
        const s=(.08+x/scale)*force*(.74+.26*Math.min(1,e.run*8));
        if(s>score){edge=e;score=s}
      }
      if(score<.12&&body.aftCount){
        const pad=this.aftEdge(body,side,fx,fz,root,scale);
        if(pad&&pad.score>score){edge=pad;score=pad.score}
      }
      if(!edge)continue;
      const {c,a,z,dx,dy,dz,forward,push,up}=edge;
      const speed=forward/root;
      const load=smoothstep(speed,5,21)*Math.min(1,score*3);
      if(load<=.01)continue;
      const n=Math.min(56,Math.ceil(dt*(360+1860*load)/root));
      const phase=this.clock/root;
      const bank=side*47;
      const lip=.78+.26*sheetNoise(bank,phase*6)+.14*sheetNoise(bank+2,phase*17);
      for(let j=0;j<n&&this.count<maxStreams;j++){
        const d=this.allocate(),u=(j+this.random())/n;
        const i=c.offset,t=a+(z-a)*this.random(),seed=this.random();
        const spike=this.random(),rim=spike>.84;
        // Correlate nearby packets in time and across the wetted edge.
        // Leave gaps between the dense fingers where the sheet drains.
        const swell=sheetNoise(bank+6*u,phase*8);
        const grit=sheetNoise(bank+22*u+1.6*swell,phase*21);
        const pulse=smoothstep(.66*swell+.34*grit,.22,.79);
        const sweep=-.08+1.15*u+.13*(this.random()-.5)+.095*(grit-.5);
        const radial=(1.05-.57*u+.22*(seed-.5))*(rim?1.19:1)*(.71+.34*pulse+.10*grit);
        const lateral=side*Math.min(17*root,(.48*push+.22*forward)*radial*lip);
        const lift=(.15+.40*this.random()+.19*grit+.09*intensity)*Math.min(12*root,up)*lip;
        const slip=.97-sweep;
        d.sx=c.vx+c.wx;d.sy=c.vy+c.wy;d.sz=c.vz+c.wz;
        d.vx=c.wx+fx*slip*forward-fz*lateral;
        d.vz=c.wz+fz*slip*forward+fx*lateral;
        d.vy=c.wy+lift;
        d.age=dt*this.random();
        d.mean=line[i+1]+dy*t;
        d.x=line[i]+t*dx+(d.vx-d.sx)*d.age-fz*side*.035*scale;
        d.z=line[i+2]+t*dz+(d.vz-d.sz)*d.age+fx*side*.035*scale;
        d.y=d.mean+.025*scale+d.vy*d.age;
        d.seed=seed;
        const breakup=this.random();
        if(rim){
          d.drag=(.64+.52*seed)/root;
          d.life=(.245+.145*breakup+.13*u+.08*intensity)*1.24*root;
          d.size=scale*(.16+.16*seed)*(.6+.4*load);
          d.alpha=load*.57*(.72+.48*seed);
          d.span=.032*root;
          d.shade=.62*scale;
        }else{
          const bodyWidth=scale*(.45+.30*load)*(.64+.36*u)*(.61+.39*pulse);
          this.curtain(d,root,bodyWidth,load*(.38+.62*pulse),Math.max(.5*scale,lift*lift*.055));
          d.life*=.72+.16*pulse;
        }
        // The narrow rim and the torn surface of the jet lose forward
        // momentum sooner than its liquid core. A second trajectory
        // carries the fine edge, including when only the aft pad is wet.
        d.aero=rim?.072-.029*seed:.043-.021*seed;
        const fine=d.fine??=flight();
        fine.x=d.x;fine.y=d.y;fine.z=d.z;
        fine.vx=d.vx;fine.vz=d.vz;
        fine.vy=d.vy+lift*load*(.23+.46*pulse);
        fine.drag=(1.34+.87*seed)/root;
        fine.aero=.112+.052*seed;
        this.settling.release(d,true);
      }
    }
  }

  // The aft wash spreads close to the surface. Only the exposed blade
  // launches the higher curtain, following the turning drive at release.
  stern(s,index,dt,units){
    const {point:p,velocity:v,axis:a,right:r,water:w,scale,speed,reverse,power,jet}=s;
    const root=Math.sqrt(scale),load=smoothstep(power,.16,.79)*(1-reverse);
    const strength=load*smoothstep(speed/root,4,19);
    if(!(strength>.01))return;
    const fan=s.chop>0&&s.upRate>0;
    const rate=Math.min(3300/units,(jet?730:fan?1740:940)/root);
    const n=Math.ceil(dt*rate*(.3+.7*strength));
    const time=this.clock/root;
    const phase=18*time+index*1.35;
    const pulse=.97+.095*Math.sin(phase)+.055*Math.sin(phase*2.7+index);
    for(let i=0;i<n&&this.count<maxStreams;i++){
      const d=this.allocate(),seed=this.random(),u=(i+this.random())/n;
      const blade=fan&&u>.30,radial=2*this.random()-1;
      const height=blade?(u-.30)/.70:fan?u/.30:u;
      const core=this.random();
      const broad=jet?.055:blade?.09+.075*(1-height):.275;
      const along=speed*(jet?.93:blade?.65-.14*height+.39*core:.66+.32*core);
      const side=speed*radial*broad;
      const lift=jet?(.10+.24*height)*s.shear:
        blade?s.throwSpeed*(.24+(1.21-.38*smoothstep(speed/root,28,52))*height)*pulse*(1-.17*radial*radial):
        speed*s.lift*(.035+.15*height)*pulse;
      const offset=radial*scale*(jet?.082:.15);
      d.sx=v.x;d.sy=v.y;d.sz=v.z;
      d.vx=v.x+a.x*along+r.x*side+s.up.x*lift;
      d.vz=v.z+a.z*along+r.z*side+s.up.z*lift;
      d.vy=clamp(.45*(v.y+w.vy)+a.y*along+r.y*side+s.up.y*lift,jet?-30*root:.24*root,30*root);
      d.age=dt*this.random();
      d.mean=w.h;
      d.x=p.x+(blade?s.exitX:s.reach*a.x)+r.x*offset+(d.vx-v.x)*d.age;
      d.z=p.z+(blade?s.exitZ:s.reach*a.z)+r.z*offset+(d.vz-v.z)*d.age;
      d.y=(blade?w.h:Math.max(w.h,p.y+s.reach*a.y))+.038*scale+(d.vy-v.y)*d.age;
      d.seed=seed;
      const shade=jet?.38*scale:Math.max(.5*scale,s.throwSpeed**2*.061);
      if(blade)this.curtain(d,root,scale*s.size,strength,shade);
      else{
        d.drag=(jet?.41:.63+.47*seed)/root;
        d.life=(.37+.39*seed)*root;
        d.size=scale*s.size*(jet?.12+.11*seed:.29+.28*seed);
        d.alpha=strength*(jet?.56:.54)*(.76+.41*seed);
        d.span=.036*root;
        d.shade=shade;
      }
      this.settling.release(d,true);
    }
  }

  draw(gain){
    const geometry=this.mesh.geometry,b=this.buffer.array;
    if(!gain){geometry.instanceCount=0;return}
    const size=Math.sqrt(gain),stride=this.buffer.stride;
    for(let i=0,k=0;i<this.count;i++,k+=stride){
      const d=this.drops[i],u=d.age/d.life;
      b[k]=d.x;b[k+1]=d.y;b[k+2]=d.z;
      b[k+13]=d.vx;b[k+14]=d.vy;b[k+15]=d.vz;
      b[k+3]=size*d.size*(.38+.76*smoothstep(d.age,0,.24)+.36*u);
      b[k+4]=d.vx-d.sx;b[k+5]=d.vy-d.sy;b[k+6]=d.vz-d.sz;
      b[k+7]=gain*d.alpha*(1-smoothstep(u,.36,1));
      b[k+8]=d.seed;b[k+9]=u;b[k+10]=d.age;b[k+11]=d.span;
      b[k+12]=.18+.82*smoothstep(d.y-d.mean,0,d.shade);
      if(d.fine){
        const f=d.fine;
        b[k+16]=f.x-d.x;b[k+17]=f.y-d.y;b[k+18]=f.z-d.z;
        b[k+19]=f.vx-d.vx;b[k+20]=f.vy-d.vy;b[k+21]=f.vz-d.vz;
      }
    }
    // Fade from the dense sheets into thinner, downward streaks. Keep
    // using the same instance buffer and water depth test for both.
    let live=this.count;
    this.mesh.material.uniforms.activeSheets.value=live;
    for(let i=0;i<this.settling.count&&live<maxStreams;i++){
      const d=this.settling.air[i];
      if(d.vy>=0||d.age<.59*d.life)continue;
      const fade=smoothstep(d.age/d.life,.59,.97);
      const k=live++*stride;
      b[k]=d.x;b[k+1]=d.y;b[k+2]=d.z;
      b[k+13]=d.vx;b[k+14]=d.vy;b[k+15]=d.vz;
      b[k+3]=size*(.11+.93*d.size);
      b[k+4]=d.vx;b[k+5]=d.vy;b[k+6]=d.vz;
      b[k+7]=gain*.235*d.load*fade;
      b[k+8]=d.seed;b[k+9]=.65+.14*d.seed;
      b[k+10]=d.age;b[k+11]=.058;
      b[k+12]=.32+.51*smoothstep(d.y-d.mean,0,1.8);
    }
    geometry.instanceCount=live;
    if(!live)return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0,stride*live);
    this.buffer.needsUpdate=true;
  }
  dispose(){
    this.mesh.geometry.dispose();
    this.mesh.material.uniforms.fibres.value.dispose();
    this.mesh.material.dispose();
  }
}
