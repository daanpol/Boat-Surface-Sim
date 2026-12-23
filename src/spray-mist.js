import * as T from 'three';
import {sprayVertexGLSL} from './spray-air.js';
import {sprayDepthGLSL} from './spray-render.js';

// Fine spray detaches as the sheet rolls over. It loses its ballistic speed
// to the air in a fraction of a second, then drifts for tens of seconds.
// Keep this separate from the liquid budget and the near-field volume.
const capacity=1536;
const {clamp,smoothstep}=T.MathUtils;
const vertexShader=/* glsl */`
attribute vec4 aerosol,shape,flow;
uniform vec3 tint,beam,lightDir;
${sprayVertexGLSL}
varying float dropTransmission;
varying vec3 radiance;
varying vec2 coord;
varying vec4 style;
void main(){
  vec4 p=modelViewMatrix*vec4(aerosol.xyz,1.);
  vec3 axis=mat3(modelViewMatrix)*vec3(flow.x,0.,flow.y);
  // A soft ellipsoid broadside, with no end-on billboard stretching.
  vec2 dir=axis.xy*inversesqrt(max(1.e-6,dot(axis.xy,axis.xy)));
  vec2 q=position.xy;
  p.xy+=aerosol.w*(q+dir*dot(q,dir)*flow.z*length(axis.xy));
  coord=q;
  style=shape;
  style.x*=smoothstep(.2,2.1,-p.z);
  float glare=pow(max(0.,dot(normalize(aerosol.xyz-cameraPosition),lightDir)),5.);
  radiance=tint*vec3(.95,1.04,1.13)+beam*(.14+.52*glare);
  dropTransmission=sprayAir.x<0.?-1.:sprayTransmission(cameraPosition,aerosol.xyz,length(p.xyz));
  gl_Position=projectSpray(p);
}`;
const fragmentShader=/* glsl */`
uniform sampler2D fibres;
${sprayDepthGLSL}
varying vec3 radiance;
varying vec2 coord;
varying vec4 style;
void main(){
  testDropDepth();
  float r=dot(coord,coord);
  if(r>=1.)discard;
  vec2 uv=coord*vec2(.055,.085)+style.y*17.+style.z*vec2(-.008,.003);
  vec2 eddy=texture2D(fibres,uv,1.6).rg-.5;
  float veil=texture2D(fibres,uv*2.7+.05*eddy).g;
  float density=clamp(.65+eddy.x+eddy.y+.56*(veil-.5),0.,1.35);
  float edge=1.-r;
  float alpha=style.x*edge*edge*density*dropWeight();
  if(alpha<.0019)discard;
  gl_FragColor=vec4(radiance,alpha);
  #include <colorspace_fragment>
}`;

export class SprayMist{
  constructor(parent){
    this.particles=[];
    const quad=new T.InstancedBufferGeometry();
    quad.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
    quad.setIndex([0,1,2,0,2,3]);
    const b=this.buffer=new T.InstancedInterleavedBuffer(new Float32Array(12*capacity),12).setUsage(T.DynamicDrawUsage);
    for(const [i,name] of ['aerosol','shape','flow'].entries())
      quad.setAttribute(name,new T.InterleavedBufferAttribute(b,4,i*4));
    const material=new T.ShaderMaterial({
      name:'Windborne spray',uniforms:parent.material.uniforms,vertexShader,fragmentShader,
      transparent:true,depthWrite:false,toneMapped:false,blending:T.CustomBlending,
      blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
    });
    this.mesh=new T.Mesh(quad,material);
    this.mesh.renderOrder=4;this.mesh.frustumCulled=false;
    parent.add(this.mesh);
    this.reset();
  }

  reset(){
    this.mesh.geometry.instanceCount=this.count=0;
    this.credit=1;
  }

  emit(d){
    if(this.credit<1||this.count===capacity)return;
    const rise=d.y-d.mean;
    if(rise<.12||d.load<.1)return;
    this.credit--;
    const p=this.particles[this.count++]??={};
    p.x=d.x;p.y=d.y;p.z=d.z;p.base=d.mean;
    p.fx=d.fx;p.fz=d.fz;p.seed=d.seed;
    p.vx=d.vx*.48;p.vz=d.vz*.48;
    p.age=0;p.life=26+5*d.seed;
    p.size=clamp(.24+d.size+.13*rise,.32,2.8);
    p.density=d.load*(.18+.32*smoothstep(rise,.12,3.8));
    p.turbulence=.25+.68*d.seed;
  }

  advance(dt,windX,windZ){
    this.credit=Math.min(2,this.credit+dt*46);
    const drag=1-Math.exp(-dt*2.6);
    let live=0;
    for(let i=0;i<this.count;i++){
      const p=this.particles[i];
      p.age+=dt;
      if(p.age>=p.life)continue;
      const t=p.age,pulse=p.seed*25;
      p.vx+=drag*(windX*(.72+.25*p.seed)+p.turbulence*Math.sin(.82*t+pulse)-p.vx);
      p.vz+=drag*(windZ*(.72+.25*p.seed)+p.turbulence*Math.cos(.64*t+pulse)-p.vz);
      p.x+=dt*p.vx;p.z+=dt*p.vz;
      if(live!==i){this.particles[i]=this.particles[live];this.particles[live]=p}
      live++;
    }
    this.count=live;
  }

  draw(gain){
    const geometry=this.mesh.geometry,b=this.buffer.array;
    geometry.instanceCount=gain>0?this.count:0;
    if(!geometry.instanceCount)return;
    for(let i=0,k=0;i<this.count;i++,k+=12){
      const p=this.particles[i],age=p.age,u=age/p.life;
      const lift=p.size*(1-Math.exp(-1.6*age));
      const drift=.27*p.turbulence*Math.sin(age*.91+22*p.seed);
      const radius=p.size*(.74+.66*Math.sqrt(age))+.065*age;
      const fade=smoothstep(age,0,.62)*(1-smoothstep(u,.42,1));
      b[k]=p.x;b[k+1]=p.base+(p.y-p.base+lift+drift)*(1-.83*u);b[k+2]=p.z;
      b[k+3]=radius;
      b[k+4]=gain*p.density*fade/(1+.24*age);
      b[k+5]=p.seed;b[k+6]=age;b[k+7]=0;
      b[k+8]=p.fx;b[k+9]=p.fz;b[k+10]=1.8-.85*u;b[k+11]=0;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0,12*this.count);
    this.buffer.needsUpdate=true;
  }

  dispose(){
    this.mesh.geometry.dispose();this.mesh.material.dispose();
  }
}
