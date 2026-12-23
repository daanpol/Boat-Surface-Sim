// The boat to beat: a hull like the player's, thin as glass, with a pale trail
// on the water where it has been. It shares geometry with the real boat and
// never touches physics, wake or spray.
import * as T from 'three';

const {clamp,smoothstep}=T.MathUtils;
const RINGS=26;

function glassMaterial(){
  return new T.ShaderMaterial({
    name:'Pace boat',transparent:true,depthWrite:false,toneMapped:false,
    uniforms:{strength:{value:0},light:{value:new T.Vector3(1,1,1)}},
    vertexShader:/* glsl */`
      varying vec3 at,facing;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        at=p.xyz;facing=normalMatrix*normal;
        gl_Position=projectionMatrix*p;
      }`,
    // Edges carry the shape, faces stay open to the sea behind them.
    fragmentShader:/* glsl */`
      uniform float strength;
      uniform vec3 light;
      varying vec3 at,facing;
      void main(){
        vec3 n=normalize(facing),v=normalize(-at);
        float rim=pow(1.-abs(dot(n,v)),2.2),top=.5+.5*dot(n,normalize(viewMatrix[1].xyz));
        gl_FragColor=vec4(light*mix(vec3(.62,.80,.90),vec3(.95,.98,1.),rim)*(.35+.65*top),strength*(.16+.72*rim));
      }`
  });
}
function trailMaterial(sea){
  return new T.ShaderMaterial({
    name:'Pace trail',transparent:true,depthWrite:false,toneMapped:false,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4,
    uniforms:{strength:{value:0},light:{value:new T.Vector3(1,1,1)},foamMap:sea.uniforms.foamMap},
    vertexShader:/* glsl */`
      attribute vec2 path;
      varying vec2 where;varying vec3 world;
      void main(){where=path;world=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:/* glsl */`
      uniform float strength;uniform vec3 light;uniform sampler2D foamMap;
      varying vec2 where;varying vec3 world;
      void main(){
        vec4 lace=texture2D(foamMap,world.xz*.11),fine=texture2D(foamMap,world.zx*.37);
        float side=abs(where.x),age=where.y;
        float rails=smoothstep(.45,.8,side)*(1.-smoothstep(.86,1.,side)),core=1.-smoothstep(0.,.42,side);
        float a=(rails+.7*core*(1.-age))*smoothstep(.30,.72,.6*lace.b+.4*fine.b+.35*(1.-age));
        gl_FragColor=vec4(light*.8,strength*.55*a*(1.-age)*smoothstep(0.,.04,age));
      }`
  });
}

export class PaceBoat{
  constructor(boat,sea){
    this.root=new T.Group();this.root.name='Pace boat';
    this.draft=boat.designDraft;this.length=boat.length;this.beam=boat.beam;
    const hull=this.hull=boat.group.clone();
    this.glass=glassMaterial();
    const solid=this.solid=new T.MeshBasicMaterial({colorWrite:false});
    const meshes=[];
    hull.traverse(o=>{
      if(o.isLight)o.visible=false;
      if(o.isMesh)meshes.push(o);
    });
    // The first pass lays down depth, so only the nearest skin shows.
    for(const o of meshes){
      o.castShadow=o.receiveShadow=false;o.userData={mirror:false};
      const front=o.clone(false);
      o.material=solid;o.renderOrder=20;front.material=this.glass;front.renderOrder=21;
      solid.transparent=true;
      o.parent.add(front);
    }
    const n=RINGS*3,index=[];
    this.path=new Float32Array(2*n);
    for(let i=0;i<RINGS;i++){
      for(let j=0;j<3;j++)this.path.set([j-1,i/(RINGS-1)],2*(3*i+j));
      if(i)for(let j=0;j<2;j++){const a=3*(i-1)+j,b=3*i+j;index.push(a,b,a+1,a+1,b,b+1)}
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(new Float32Array(3*n),3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('path',new T.BufferAttribute(this.path,2));
    g.setIndex(index);
    this.trail=new T.Mesh(g,trailMaterial(sea));
    this.trail.frustumCulled=false;this.trail.renderOrder=19;this.trail.userData.mirror=false;
    this.root.add(hull,this.trail);
    this.water={};
  }
  update(trial,sea){
    const {pace,time}=trial;
    this.root.visible=false;
    if(!pace||time>=pace.finish)return;
    const past=pace.sample(time),dx=pace.direction.x,dz=pace.direction.z,{x,z}=past,speed=pace.speed;
    const apart=Math.hypot(x-trial.x,z-trial.z);
    if(apart>900)return;
    // Next to the player it fades away: no hull inside another hull.
    const strength=smoothstep(apart/this.length,.75,1.6)*(1-smoothstep(apart,650,900));
    if(strength<.01)return;
    this.root.visible=true;
    const half=this.length*.36,w=this.water,bow=sea.sample(x+dx*half,z+dz*half,w,0).h,stern=sea.sample(x-dx*half,z-dz*half,w,0).h;
    const plane=smoothstep(speed,1,16);
    // A fast hull bridges the troughs instead of following every one.
    const lift=.5*(bow+stern)+.18*plane*Math.abs(bow-stern),pitch=Math.atan2(bow-stern,2*half)*(1-.55*plane)+.04*plane;
    this.hull.position.set(x,lift-this.draft*(1-.76*plane),z);
    this.hull.rotation.set(pitch,Math.atan2(-dx,-dz),0,'YXZ');
    const sun=sea.light?.intensity??2;
    for(const m of [this.glass,this.trail.material]){m.uniforms.strength.value=strength;m.uniforms.light.value.setScalar(.25+.3*sun)}
    const at=this.trail.geometry.attributes.position;
    for(let i=0;i<RINGS;i++){
      const age=i/(RINGS-1),p=pace.sample(Math.max(0,time-age*age*5-.12)),tx=pace.direction.x,tz=pace.direction.z;
      const width=this.beam*(.32+2.6*age)*plane;
      for(let j=0;j<3;j++){
        const px=p.x-(j-1)*tz*width,pz=p.z+(j-1)*tx*width;
        at.setXYZ(3*i+j,px,sea.sample(px,pz,w,0).h+.05,pz);
      }
    }
    at.needsUpdate=true;
    pace.sample(time);                       // leave the clock where the race expects it
  }
  dispose(){
    this.root.removeFromParent();
    this.glass.dispose();this.solid.dispose();this.trail.geometry.dispose();this.trail.material.dispose();
  }
}
