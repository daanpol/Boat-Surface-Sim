// Real engines and drives over the physics skeleton. src/drives.js keeps its
// own hinge, propeller and force points. A model from assets/drives hangs on
// the same mount and is posed with the same angles, so nothing here changes a
// force. Names of the nodes: tools/blender/drives/README.md.
import {Box3,Color,DoubleSide,Group,Matrix4,MeshStandardMaterial,Quaternion,Vector3} from 'three';
import {instantiate} from './parts.js';
import {Levels} from './lod.js';
import {MaterialKit} from './material-kit.js';
import {bendable} from './materials.js';
import {finishOf} from './surfaces.js';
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
// A file holds two roots: drive_<model>, built once per engine, and
// rig_<model> with what the boat has once, such as the tie bar.
export function registerDrive(model,scene){
  const root=name=>scene.children.find(c=>c.name.startsWith(name));
  trees.set(model,{unit:root('drive_')??scene,rig:root('rig_')??null});
}
export function stockModel(item,boat){
  const id=boat?.isAster?'aster':boat?.fleetId;
  const stock=stockDrives[id]?.find(s=>item.type===s.type&&(item.model?item.model===s.model:item.hp===s.hp));
  return stock?trees.get(stock.model)??null:null;
}

const X=new Vector3(1,0,0),up=new Vector3(0,1,0),TAU=2*Math.PI;
const from=new Vector3(),to=new Vector3(),chain=new Quaternion(),step=new Matrix4();
// Transform of a node in the frame of the model.
function frameOf(node,root,out){
  out.identity();
  for(let n=node;n!==root;n=n.parent){n.updateMatrix();out.premultiply(n.matrix)}
  return out;
}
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
      diffuseColor.a*=.62+.07*sin(r*310.)+.05*sin(r*733.+1.3)+.08*cos(3.*atan(disc.y,disc.x));`);
  };
  mat.customProgramCacheKey=()=>'keel-blur-2';
  return tagSurface(mat,tags.live);
}

export class DriveSkin{
  constructor({unit:tree},item,boat){
    this.kit=new MaterialKit(boat.group?.name??'drive',boat.group?.weather,boat.group?.flow);
    const nodes=this.nodes=new Map(),port=item.x<-.01;
    this.root=new Group();this.root.name='hifi drive';
    this.hoses=[];
    this.model=instantiate(tree,(part,node)=>{
      if(/_blur/.test(part.name))return this.kit.once('blur '+node.name,()=>blurMaterial(part.material));
      if(!node.extras.flex)return this.kit.make(part,node);
      // A hose bends with the difference between its two ends.
      return this.kit.once('hose '+node.name,()=>{
        const bend=new Matrix4();
        this.hoses.push({name:node.name,to:node.extras.flex.to,bend});
        return bendable(this.kit.finish(part.name,finishOf(part.name).look,part.material,true,false),bend);
      });
    },nodes);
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
    this.power=pick('power');this.eye=pick('tie_eye');
    this.rest={lift:this.lift?.position.clone(),power:this.power?.position.clone()};
    this.hoses=this.hoses.map(({name,to,bend})=>{
      const near=nodes.get(name)[0],far=nodes.get(to)?.[0]??near;
      // Where the far end was while the hose had its modelled shape.
      return {near,far,bend,home:frameOf(far,this.model,new Matrix4()).invert().multiply(frameOf(near,this.model,step))};
    }).filter(({near})=>near.visible&&near.parent.visible);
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
  // Angles in degrees as in the telemetry, rpm is the speed of the propeller.
  // motion replaces the inputs when src/outboard-motion.js knows how the engine
  // moves on its mounts: {steer, trim, lift, power:{position,quaternion}},
  // lift in metres, power relative to the engine at rest.
  pose(dt,{trim,steer,bucket=0},rpm,motion=null){
    if(motion){
      trim=motion.trim??trim;steer=motion.steer??steer;
      if(this.lift&&motion.lift!==undefined)this.lift.position.y=this.rest.lift.y+motion.lift;
      if(this.power&&motion.power){
        this.power.position.copy(this.rest.power).add(motion.power.position);
        this.power.quaternion.copy(motion.power.quaternion);
      }
    }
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
    for(const {near,far,bend,home} of this.hoses){
      frameOf(near,this.model,bend).invert().multiply(frameOf(far,this.model,step)).multiply(home);
    }
  }
  dispose(){release(this.root,this.kit)}
}
// Geometry is shared and counted per mesh, see share() in parts.js.
function release(root,kit){
  root.traverse(o=>{if(o.isMesh)o.geometry.dispose()});
  kit.dispose();root.removeFromParent();
}
const line=new Vector3();
function aimAt(node,partner,root){
  place(node,root,from,chain);place(partner,root,to);
  line.subVectors(to,from).applyQuaternion(chain.invert()).normalize();
  node.quaternion.setFromUnitVectors(up,line);
}

// What the boat has once: the bar that ties two engines together, tabs, tails.
class Rig{
  constructor(tree,boat,skins){
    this.kit=new MaterialKit(boat.group?.name??'drive',boat.group?.weather,boat.group?.flow);
    const nodes=new Map();
    this.root=instantiate(tree,this.kit.make,nodes);
    this.root.name='hifi rig';
    this.bar=nodes.get('tie_bar')?.[0]??null;
    this.ends=skins.filter(s=>s?.eye);
    // A bar needs two engines to tie.
    if(this.bar&&this.ends.length!==2){this.bar.visible=false;this.bar=null}
    this.root.updateMatrixWorld(true);
    this.levels=new Levels(this.root,new Box3().setFromObject(this.root));
    this.levels.attach(this.root);
  }
  pose(){
    if(!this.bar)return;
    const [a,b]=this.ends;
    this.root.parent.updateWorldMatrix(true,false);
    for(const [skin,end] of [[a,from],[b,to]]){skin.eye.updateWorldMatrix(true,false);end.setFromMatrixPosition(skin.eye.matrixWorld);this.root.parent.worldToLocal(end)}
    if(from.x>to.x)line.copy(from),from.copy(to),to.copy(line);
    this.bar.position.addVectors(from,to).multiplyScalar(.5);
    this.bar.quaternion.setFromUnitVectors(X,line.subVectors(to,from).normalize());
  }
  dispose(){release(this.root,this.kit)}
}

// Called by src/drives.js after it built its units. Hides the procedural
// meshes where a model exists, and leaves the pivots that carry the forces.
// Returns the parts that the boat has once, or null.
export function dressDrives(units,items,boat,group){
  units.forEach((unit,i)=>{
    const tree=stockModel(items[i],boat);
    unit.skin=null;
    if(!tree)return;
    unit.skin=new DriveSkin(tree,items[i],boat);
    unit.root.traverse(o=>{if(o.isMesh)o.visible=false});
    unit.root.add(unit.skin.root);
  });
  const tree=items.length?stockModel(items[0],boat)?.rig:null;
  if(!tree)return null;
  const rig=new Rig(tree,boat,units.map(u=>u.skin));
  group.add(rig.root);
  return rig;
}
export function propellerSpeed(drives,index){
  const engine=powertrain(drives).engines.find(e=>e.drive===index);
  return engine?engine.propRpm*(engine.gear<0?-1:1):0;
}
