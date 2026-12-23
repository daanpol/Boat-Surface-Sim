// Real engines and drives over the physics skeleton. src/drives.js keeps its
// own hinge, propeller and force points. A model from assets/drives hangs on
// the same mount and is posed with the same angles, so nothing here changes a
// force. Names of the nodes: tools/blender/drives/README.md.
import {Box3,Color,DoubleSide,Group,MeshStandardMaterial,Quaternion,Vector3} from 'three';
import {instantiate} from './parts.js';
import {Levels} from './lod.js';
import {MaterialKit} from './material-kit.js';
import {powertrain} from '../powertrain.js';
import {tagSurface,tags} from '../surface-tag.js';

// The equipment each boat can leave the yard with, the first one is fitted.
// A unit of another type or power falls back to the procedural hardware,
// because no model exists for it. An item may also name its model.
export const stockDrives={
  aster:[{model:'volvo-dph',type:'stern',hp:260}],
  warpath:[{model:'speedmaster-6',type:'stern',hp:1000}],
  b24:[{model:'volvo-dpx',type:'stern',hp:350}],
  aquarama:[{model:'riva-shafts',type:'shaft',hp:220}],
  sport:[{model:'merc-115',type:'mercury',hp:115}],
  pwc:[{model:'seadoo-jet',type:'jet',hp:325}],
  offshore:[{model:'merc-m6',type:'stern',hp:860}],
  cat:[{model:'merc-400r',type:'mercury',hp:400},{model:'merc-500r',type:'mercury',hp:500}],
  unlimited:[{model:'h1-drive',type:'arneson',hp:2700}],
  f1:[{model:'merc-f1',type:'mercury',hp:360}]
};
const trees=new Map();
export const registerDrive=(model,tree)=>trees.set(model,tree);
export function stockModel(item,boat){
  const id=boat?.isAster?'aster':boat?.fleetId;
  const stock=stockDrives[id]?.find(s=>item.type===s.type&&(item.model?item.model===s.model:item.hp===s.hp));
  return stock?trees.get(stock.model)??null:null;
}

const X=new Vector3(1,0,0),up=new Vector3(0,1,0),TAU=2*Math.PI;
const from=new Vector3(),to=new Vector3(),chain=new Quaternion();
// Origin of a node in the frame of the model, and the turn of its parent.
function place(node,root,out,turn){
  out.set(0,0,0);turn?.identity();
  for(let n=node;n!==root;n=n.parent){
    out.applyQuaternion(n.quaternion).add(n.position);
    if(turn&&n!==node)turn.premultiply(n.quaternion);
  }
  return out;
}

// A spinning propeller is a disc of light streaks.
function blurMaterial(source){
  const mat=new MeshStandardMaterial({color:source?.color?.clone()??new Color(.6,.62,.65),metalness:.9,roughness:.42,transparent:true,opacity:0,side:DoubleSide,depthWrite:false});
  mat.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 disc;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ndisc=position.xy;');
    s.fragmentShader='varying vec2 disc;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float r=length(disc);
      diffuseColor.a*=.55+.2*sin(r*310.)+.14*sin(r*733.+1.3)+.1*cos(3.*atan(disc.y,disc.x));`);
  };
  mat.customProgramCacheKey=()=>'keel-blur-1';
  return tagSurface(mat,tags.live);
}

export class DriveSkin{
  constructor(tree,item,boat){
    this.kit=new MaterialKit(boat.group?.name??'drive',boat.group?.weather,boat.group?.flow);
    const nodes=this.nodes=new Map(),port=item.x<-.01;
    this.root=new Group();this.root.name='hifi drive';
    this.model=instantiate(tree,(part,node)=>/_blur/.test(part.name)?this.kit.once('blur '+node.name,()=>blurMaterial(part.material)):this.kit.make(part,node),nodes);
    this.root.add(this.model);
    // Parts of the other side stay in the box. A plain name that has a port
    // twin is the starboard part.
    for(const [name,found] of nodes){
      const own=/_([PS])$/.exec(name)?.[1],twin=!own&&nodes.has(name+'_P');
      const shown=own?own===(port?'P':'S'):!(twin&&port);
      for(const n of found)if(!shown)n.visible=false;
    }
    const pick=name=>nodes.get(port&&nodes.has(name+'_P')?name+'_P':name)?.[0]??null;
    this.trim=pick('trim');this.steer=pick('steer')??pick('nozzle');this.lift=pick('lift');
    this.gate=pick('gate');this.rudder=pick('rudder');this.tabs=pick('tabs');
    this.props=['prop','prop_2'].map(name=>({wheel:pick(name),blur:pick(name+'_blur')})).filter(p=>p.wheel);
    this.props.forEach((p,i)=>{p.hand=p.wheel.userData.hand??(i?-1:1);p.disc=p.blur?.children.find(c=>c.isMesh)??p.blur?.children[0]?.children?.find(c=>c.isMesh)??null});
    this.rams=[...nodes].filter(([name])=>/^ram_body_/.test(name)).map(([name,[body]])=>({body,rod:nodes.get(body.userData.joins??name.replace('body','rod'))?.[0]})).filter(r=>r.rod);
    const {place:at,outlet_offset:outlet}=this.model.userData;
    this.offset=outlet??null;
    // `place` is where the real unit sits, `item` where the forces act.
    if(at)this.root.position.set((port?-1:1)*Math.abs(at[0])-item.x,at[1]-item.y,at[2]-item.z);
    this.angle=0;
    this.model.updateMatrixWorld(true);
    this.levels=new Levels(this.model,new Box3().setFromObject(this.model));
    this.levels.attach(this.model);
  }
  // Angles in degrees as in the telemetry. rpm is the propeller speed. motion
  // comes from src/outboard-motion.js when the engine moves on its mounts:
  // {steer, trim, lift, power:{position,quaternion}} replaces the inputs.
  pose(dt,{trim,steer,bucket=0},rpm){
    if(this.trim)this.trim.quaternion.setFromAxisAngle(X,-trim*Math.PI/180);
    const yaw=steer*Math.PI/180;
    if(this.rudder)this.rudder.quaternion.setFromAxisAngle(up,yaw);
    else if(this.steer)this.steer.quaternion.setFromAxisAngle(up,yaw);
    if(this.gate)this.gate.quaternion.setFromAxisAngle(X,(bucket-1)*(this.gate.userData.travel??Math.PI/2));
    this.angle=(this.angle+dt*rpm*TAU/60)%TAU;
    const blur=Math.min(1,Math.max(0,(Math.abs(rpm)-250)/900));
    for(const p of this.props){
      // Clockwise seen from astern is a negative turn about the axis that points aft.
      p.wheel.rotation.z=-p.hand*this.angle;
      p.wheel.visible=blur<.98;
      if(p.blur){p.blur.visible=blur>.02;if(p.disc)p.disc.material.opacity=.75*blur}
    }
    for(const {body,rod} of this.rams){aimAt(body,rod,this.model);aimAt(rod,body,this.model)}
  }
  dispose(){this.kit.dispose();this.root.removeFromParent()}
}
const line=new Vector3();
function aimAt(node,partner,root){
  place(node,root,from,chain);place(partner,root,to);
  line.subVectors(to,from).applyQuaternion(chain.invert()).normalize();
  node.quaternion.setFromUnitVectors(up,line);
}

// Called by src/drives.js for every unit it builds. Hides the procedural
// meshes when a model exists, and leaves the pivots that carry the forces.
export function dressDrive(unit,item,boat){
  const tree=stockModel(item,boat);
  if(!tree)return null;
  const skin=new DriveSkin(tree,item,boat);
  unit.root.traverse(o=>{if(o.isMesh)o.visible=false});
  unit.root.add(skin.root);
  return skin;
}
export function propellerSpeed(drives,index){
  const engine=powertrain(drives).engines.find(e=>e.drive===index);
  return engine?engine.propRpm*(engine.gear<0?-1:1):0;
}
