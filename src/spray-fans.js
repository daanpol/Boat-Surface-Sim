import {fanDrop} from './spray-motion.js';
import * as T from 'three';
import {sprayAirGLSL} from './spray-air.js';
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
uniform float bufferHeight;
${dropMotionGLSL}
uniform vec3 tint,beam,lightDir;
${sprayAirGLSL}
varying float dropTransmission;
varying vec2 uvFan,fanTravel;
varying vec3 shape;
varying vec3 light;
void main(){
  vec4 p=modelViewMatrix*vec4(parcel.xyz,1.);
  vec3 v=mat3(modelViewMatrix)*flow.xyz;
  vec2 dir=v.xy-p.xy*(v.z/min(-.1,p.z));
  dir*=inversesqrt(max(.0001,dot(dir,dir)));
  vec2 across=vec2(-dir.y,dir.x);
  float diameter=parcel.w;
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
  p.xyz+=v*mix(-min(.58*duration,pattern.z),.42*duration,.5+.5*t);
  p.xy+=.5*diameter*(across*uvFan.x+dir*t);
  shape=vec3(flow.w*smoothstep(.35,1.3,-p.z),pattern.xy);
  float mu=max(0.,dot(normalize(parcel.xyz-cameraPosition),lightDir));
  float sun=mu*mu*mu*mu;
  float seed=pattern.x;
  vec3 sky=tint*mix(vec3(.32,.54,.81),vec3(.94,1.12,1.36),lifted);
  light=sky*(.56+.58*seed)+beam*(.035+lifted*(.17+.28*seed+.49*sun+.72*sun*sun));
  dropTransmission=sprayAir.x<0.?-1.:sprayTransmission(cameraPosition,parcel.xyz,length(p.xyz));
  gl_Position=projectionMatrix*p;
}`;

const fragmentShader=/* glsl */`
varying vec2 uvFan,fanTravel;
varying vec3 shape;
varying vec3 light;
uniform sampler2D fibres;
${sprayDepthGLSL}
vec2 sampleFan(vec2 q){
  float along=q.y;
  float seed=shape.y,age=shape.z;
  float x=q.x+(.10+.13*age)*(1.-along*along)*(seed*2.-1.);
  float r=x*x+along*along;
  // Two scales of flow-aligned fibres. The same coordinates advect with
  // each parcel through both the reflection and the main camera.
  vec2 uv=vec2(x,along)+vec2(0.,-.48*age);
  vec2 coarse=texture2D(fibres,uv*vec2(.032,.014)+seed*31.).rg;
  vec2 wisps=texture2D(fibres,uv*vec2(.118,.081)+coarse*.012+seed*19.,-.65).rg;
  float grain=texture2D(fibres,uv*vec2(.22,.41)+seed*41.,-1.).r;
  float noise=dot(coarse,vec2(.27,.12))+dot(wisps,vec2(.25,.16))+.20*grain;
  float edge=sqrt(max(0.,1.-r));
  float front=mix(.44,.69,age*age)+.28*(1.-edge);
  float torn=smoothstep(front-.105,front+.11,noise+.08*edge);
  float opacity=shape.x*edge*torn*smoothstep(0.,.20,1.-r);
  return vec2(opacity,opacity*(.23+.72*noise+.36*wisps.y+.47*grain));
}
void main(){
  testDropDepth();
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
  constructor(parent,settling){
    this.settling=settling;
    this.drops=[];
    this.reset();
    const geometry=new T.InstancedBufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
    geometry.setIndex([0,1,2,0,2,3]);
    const buffer=this.buffer=new T.InstancedInterleavedBuffer(new Float32Array(maxStreams*16),16).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('ground',new T.InterleavedBufferAttribute(buffer,3,13));
    geometry.setAttribute('lifted',new T.InterleavedBufferAttribute(buffer,1,12));
    for(const [i,name] of ['parcel','flow','pattern'].entries()){
      geometry.setAttribute(name,new T.InterleavedBufferAttribute(buffer,4,i*4));
    }
    const material=new T.ShaderMaterial({
      name:'Breaking water fans',vertexShader,fragmentShader,
      uniforms:{...parent.material.uniforms,fibres:{value:texture()}},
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
      const lip=.95+.10*Math.sin(29*phase+side)+.085*Math.sin(61*phase+side*2);
      for(let j=0;j<n&&this.count<maxStreams;j++){
        const d=this.allocate(),u=(j+this.random())/n;
        const i=c.offset,t=a+(z-a)*this.random(),seed=this.random();
        const spike=this.random(),rim=spike>.84;
        const sweep=-.21+1.29*u+.19*(this.random()-.5);
        const radial=(1.14-.62*u+.26*(seed-.5))*(rim?1.23:1);
        const lateral=side*Math.min(17*root,(.48*push+.22*forward)*radial*lip);
        const lift=(.20+.46*this.random()+.09*intensity)*Math.min(12*root,up)*lip;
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
        d.drag=(.64+.52*seed)/root;
        d.life=(.245+.145*this.random()+.13*u+.08*intensity)*(rim?1.24:1)*root;
        d.size=scale*(rim?.16+.16*seed:.33+.26*seed)*(.6+.4*load);
        d.alpha=load*(rim?.57:.70)*(.72+.48*seed);
        d.seed=seed;d.span=(rim?.032:.019)*root;
        d.shade=.62*scale;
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
      d.drag=(blade?.22+.29*seed:jet?.41:.63+.47*seed)/root;
      d.life=blade?Math.min(1.63,.43*root+.094*d.vy)*(.79+.31*seed):(.37+.39*seed)*root;
      d.size=scale*s.size*(jet?.12+.11*seed:blade?.43+.50*seed:.29+.28*seed);
      d.alpha=strength*(blade?.72:jet?.56:.54)*(.76+.41*seed);
      d.seed=seed;d.span=(blade?.053+.044*seed:.036)*root;
      d.shade=jet?.38*scale:Math.max(.5*scale,s.throwSpeed**2*.061);
      this.settling.release(d,true);
    }
  }

  draw(gain){
    const geometry=this.mesh.geometry,b=this.buffer.array;
    if(!gain){geometry.instanceCount=0;return}
    const size=Math.sqrt(gain);
    for(let i=0,k=0;i<this.count;i++,k+=16){
      const d=this.drops[i],u=d.age/d.life;
      b[k]=d.x;b[k+1]=d.y;b[k+2]=d.z;
      b[k+13]=d.vx;b[k+14]=d.vy;b[k+15]=d.vz;
      b[k+3]=size*d.size*(.38+.76*smoothstep(d.age,0,.24)+.36*u);
      b[k+4]=d.vx-d.sx;b[k+5]=d.vy-d.sy;b[k+6]=d.vz-d.sz;
      b[k+7]=gain*d.alpha*(1-smoothstep(u,.36,1));
      b[k+8]=d.seed;b[k+9]=u;b[k+10]=d.age;b[k+11]=d.span;
      b[k+12]=.18+.82*smoothstep(d.y-d.mean,0,d.shade);
    }
    // Fade from the dense sheets into thinner, downward streaks. Keep
    // using the same instance buffer and water depth test for both.
    let live=this.count;
    for(let i=0;i<this.settling.count&&live<maxStreams;i++){
      const d=this.settling.air[i];
      if(d.vy>=0||d.age<.59*d.life)continue;
      const fade=smoothstep(d.age/d.life,.59,.97);
      const k=live++*16;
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
    this.buffer.addUpdateRange(0,16*live);
    this.buffer.needsUpdate=true;
  }
  dispose(){
    this.mesh.geometry.dispose();
    this.mesh.material.uniforms.fibres.value.dispose();
    this.mesh.material.dispose();
  }
}
