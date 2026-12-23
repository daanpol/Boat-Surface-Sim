// The people aboard. Figures come from assets/crew, body.js moves them, hands.js
// decides what they hold, rig.js poses them. They hang in the boat group and
// nothing they do reaches the physics.
import * as T from 'three';
import {hasAsset} from '../assets.js';
import {loadGLB} from '../hifi/index.js';
import {names} from './bones.js';
import {stationOf} from './station.js';
import {BodyMotion,riseAhead} from './body.js';
import {Helmsman} from './hands.js';
import {Rig} from './rig.js';
import {MotionPass} from './motion.js';
import {finishCrew,crewAttributes,crewUniforms} from './material.js';

const asset=outfit=>'crew/'+outfit+'.glb';
const figures=new Map();
// Everything within reach of a person, around his hips.
const reach=new T.Box3(new T.Vector3(-.95,-1.15,-1.25),new T.Vector3(.95,1.15,.85));
const reachSphere=new T.Sphere(new T.Vector3(0,.05,-.1),1.45);
const levels=[5.5,17]; // Metres at a normal lens where the next level takes over.
const builds=[1,.965,1.025]; // Nobody else aboard is as tall as the driver.

// Load the clothes of a boat before it is installed, so nobody pops in.
export async function prepareCrew(id){
  const station=stationOf({fleetId:id,isAster:id==='aster'});
  await Promise.all([...new Set(station?.crew.map(c=>c.outfit)??[])].map(loadFigure));
}
async function loadFigure(outfit){
  if(figures.has(outfit)||!hasAsset(asset(outfit)))return;
  figures.set(outfit,readFigure(await loadGLB(asset(outfit))));
}

// Meshes by level of detail and the bind pose. All people share the geometry.
function readFigure(gltf){
  const parts=[];let inverse;
  gltf.scene.traverse(node=>{
    const mesh=node.isMesh&&node.geometry.attributes.skinIndex&&node;
    if(!mesh)return;
    // Several materials arrive as a group with one mesh each.
    const label=/^(.*?)(?:_LOD(\d))?$/.exec(mesh.name===mesh.parent.name||!mesh.parent.isGroup?mesh.name:mesh.parent.name);
    parts.push({name:label[1].replace(/_\d+$/,''),level:+(label[2]??0),geometry:mesh.geometry,material:mesh.material});
    if(mesh.isSkinnedMesh&&!inverse){
      inverse=mesh.skeleton.bones.map((bone,i)=>({joint:names.indexOf(bone.name),matrix:mesh.skeleton.boneInverses[i]}));
      if(inverse.some(b=>b.joint<0))throw Error('Unknown joint in a crew figure.');
    }
  });
  if(!inverse)throw Error('A crew figure has no skin.');
  for(const {geometry} of parts){crewAttributes(geometry);geometry.boundingBox=reach.clone();geometry.boundingSphere=reachSphere.clone()}
  return {parts,inverse,materials:new Map()};
}

// Joint matrices relative to the hips of the person. World coordinates would
// make a hand tremble once the boat is some kilometres from the origin.
class Joints{
  constructor(inverse){
    this.inverse=inverse;this.bones=[];this.boneInverses=[];
    const size=4*Math.ceil(Math.sqrt(inverse.length*4)/4);
    const texture=()=>{
      const t=new T.DataTexture(new Float32Array(size*size*4),size,size,T.RGBAFormat,T.FloatType);
      t.needsUpdate=true;return t;
    };
    this.boneTexture=texture();this.lastTexture=texture();
    this.fresh=true;
  }
  // three.js calls this once per frame and expects the texture to be ready.
  update(){}
  write(frames,origin){
    const last=this.boneTexture;this.boneTexture=this.lastTexture;this.lastTexture=last;
    const data=this.boneTexture.image.data;
    this.inverse.forEach(({joint,matrix},i)=>{
      const {at,turn}=frames[joint];
      m.compose(p.subVectors(at,origin),turn,one).multiply(matrix).toArray(data,i*16);
    });
    this.boneTexture.needsUpdate=true;
    if(this.fresh){last.image.data.set(data);last.needsUpdate=true;this.fresh=false}
  }
  dispose(){this.boneTexture.dispose();this.lastTexture.dispose()}
}
const m=new T.Matrix4(),p=new T.Vector3(),one=new T.Vector3(1,1,1);

class Person{
  constructor(station,person,figure){
    // The solver knows one body. For a taller man the boat shrinks around his
    // hips and the figure grows by as much.
    const build=builds[person.index%builds.length];
    if(build!==1)[station,person]=shrinkStation(station,person,1/build);
    this.person=person;
    this.rig=new Rig(station,person);
    this.motion=new BodyMotion({hip:person.hip.toArray(),posture:person.posture,outfit:person.outfit,
      lean:this.rig.leanRest,index:person.index,role:person.role});
    this.man=person.role==='driver'&&station.wheel?new Helmsman(station):null;
    this.state={};this.level=0;
    this.group=new T.Group();this.group.name='crew '+person.role;this.group.position.copy(person.hip);this.group.scale.setScalar(build);
    this.joints=new Joints(figure.inverse);
    this.levels=[0,1,2].map(level=>figure.parts.filter(q=>q.level===level).map(part=>this.mesh(part,figure)));
    this.show(0);
  }
  mesh({name,geometry,material},figure){
    if(!figure.materials.has(material))figure.materials.set(material,finishCrew(material));
    const mesh=new T.SkinnedMesh(geometry,figure.materials.get(material));
    mesh.name=name;
    // Joint matrices already are local to the group. No bind matrix is needed.
    mesh.bindMode=T.DetachedBindMode;mesh.skeleton=this.joints;
    mesh.boundingBox=reach;mesh.boundingSphere=reachSphere;
    const clear=mesh.material.transparent;
    mesh.castShadow=!clear;mesh.receiveShadow=true;
    // The helm camera looks out of this head. It must not see it.
    if(name.startsWith('head'))mesh.layers.set(1);
    this.group.add(mesh);
    return mesh;
  }
  show(level){this.level=level;this.levels.forEach((meshes,i)=>{for(const mesh of meshes)mesh.visible=i===level})}
  // Distance as the lens sees it, with some reluctance to change back.
  chooseLevel(metres){
    let level=levels.findIndex((limit,i)=>metres<limit*(this.level>i?.9:1.08));
    if(level<0)level=levels.length;
    if(level!==this.level&&this.levels[level].length)this.show(level);
  }
  reset(){this.motion.reset();this.man?.reset();this.joints.fresh=true}
  dispose(){this.joints.dispose()}
}

export class Crew{
  constructor(boat){
    this.boat=boat;this.time=0;this.people=[];
    this.group=new T.Group();this.group.name='crew';
    this.view={position:new T.Vector3(),rotation:new T.Quaternion()};
    this.motionPass=null;
    const station=stationOf(boat);
    if(!station)return;
    this.station=fitOldHelm(station,boat);
    for(const person of this.station.crew){
      const figure=figures.get(person.outfit);
      if(figure)this.people.push(new Person(this.station,person,figure));
    }
    for(const q of this.people)this.group.add(q.group);
    boat.group.add(this.group);
    const rig=boat.group.helmRig;
    // An old helm turns its wheel at once. Turn it with the hands instead.
    if(rig?.wheel&&rig.wheelAngle===undefined)this.oldWheel={node:rig.wheel,rest:rig.wheel.quaternion.clone()};
  }
  get visible(){return this.group.visible&&this.people.length>0}
  reset(body){this.body=body;for(const q of this.people)q.reset()}

  // One step of 1/60 s, after body.neck.step().
  step(dt,body,input,sea){
    this.body=body;this.time+=dt;
    if(!this.people.length)return;
    const {neck}=body,ahead=riseAhead(sea,body,this.boat.length);
    const drive={neck,body,steer:input.steer,ahead},hands={steer:input.steer,throttle:input.throttle,trim:input.trim,
      wheel:this.boat.group.helmRig?.wheelAngle};
    for(const q of this.people){q.motion.step(dt,drive);q.man?.step(dt,hands)}
  }

  // Once per drawn frame, when the camera is in place.
  pose(alpha,{helm=false,camera,env={},throttle=0,visible=true}){
    this.group.visible=visible&&env.crew!==false;
    const {body,view}=this;
    if(!this.visible||!body)return;
    const {neck}=body,strength=env.crewMotion??1;
    // Air over the boat in hull axes: the wind of the trial minus own speed.
    const from=T.MathUtils.degToRad(env.windDirection??env.direction??0),wind=env.wind??0;
    crewUniforms.crewWind.value.set(-wind*Math.sin(from),0,wind*Math.cos(from)).sub(body.v).applyQuaternion(q0.copy(body.q).invert());
    crewUniforms.crewTime.value=(this.time+alpha/60)%1000;
    neck.pose(body,env,view.position,view.rotation);
    const driver=this.people.find(q=>q.man),wheel=this.boat.group.helmRig?.wheelAngle??driver?.man.wheel??0;
    if(this.oldWheel){
      const {node,rest}=this.oldWheel,bar=this.station.wheel.type==='bar';
      node.quaternion.copy(rest).multiply(q0.setFromAxisAngle(bar?up:forward,wheel));
    }
    for(const q of this.people){
      const inside=helm&&q===driver;
      const frames=q.rig.pose(q.motion.at(alpha,q.state),q.man,{wheel,throttle,neck,strength,
        head:inside?view:null,lookTurn:view.rotation});
      q.joints.write(frames,q.group.position);
      if(inside){if(q.level)q.show(0)}
      else if(camera)q.chooseLevel(this.metres(q,camera));
    }
  }
  metres(q,camera){
    p.setFromMatrixPosition(q.group.matrixWorld);
    return p.distanceTo(camera.position)*Math.tan(T.MathUtils.degToRad(camera.fov)/2)/.344;
  }

  // Exact motion of every crew pixel for the temporal resolve and the shutter.
  drawMotion(renderer,camera,motion,size){
    if(!this.visible||!motion.valid)return null;
    this.motionPass??=new MotionPass();
    return this.motionPass.render(renderer,camera,motion,size,this.people);
  }
  dispose(){
    for(const q of this.people)q.dispose();
    this.motionPass?.dispose();
    this.group.removeFromParent();
    this.people=[];
  }
}
function shrinkStation(station,person,k){
  const at=v=>v.clone().sub(person.hip).multiplyScalar(k).add(person.hip);
  const mine={...person,feet:person.feet.map(at),eye:person.eye&&at(person.eye),
    hold:person.hold?.map(h=>h&&{...h,at:at(h.at),radius:h.radius*k})};
  const levers=station.levers.map(l=>({...l,pivot:at(l.pivot),knob:at(l.knob),radius:l.radius*k}));
  return [{...station,wheel:null,levers,crew:[mine],sole:person.hip.y+(station.sole-person.hip.y)*k},mine];
}
const q0=new T.Quaternion(),up=new T.Vector3(0,1,0),forward=new T.Vector3(0,0,1);

// A boat without a station of its own has wheel and lever elsewhere than the
// table expects. Move its people along with the wheel.
function fitOldHelm(station,boat){
  const rig=boat.group.helmRig;
  if(boat.group.crewStation||!rig?.wheel||!station.wheel)return station;
  const shift=rig.wheel.position.clone().sub(station.wheel.hub);
  station.wheel.hub.add(shift);
  if(station.wheel.type!=='bar')station.wheel.turn.copy(rig.wheel.quaternion);
  for(const {pivot,knob} of station.levers){
    pivot.add(shift);knob.add(shift);
    if(!rig.lever?.parent||rig.lever.parent===rig.wheel)continue;
    // The knob is the top of whatever stands on the pivot.
    const box=new T.Box3();
    for(const part of rig.lever.children)if(part.isMesh){part.geometry.computeBoundingBox();box.union(part.geometry.boundingBox)}
    if(box.isEmpty())continue;
    pivot.copy(rig.lever.position);
    knob.set((box.min.x+box.max.x)/2,box.max.y-.022,(box.min.z+box.max.z)/2).add(pivot);
  }
  station.eye.add(shift);
  for(const c of station.crew){
    c.hip.add(shift);
    for(const f of c.feet){f.x+=shift.x;f.z+=shift.z;f.y+=.5*shift.y}
  }
  return station;
}
