// Put one prepared boat into the vessel group: exterior and helm from their
// glTF files, materials by name, levels per pass, a living helm.
import {Box3,Group,MathUtils,Quaternion,Vector3} from 'three';
import {canard} from '../foils.js';
import {instantiate} from './parts.js';
import {MaterialKit} from './material-kit.js';
import {weatherState} from './materials.js';
import {Levels} from './lod.js';
import {HelmRig} from './helm.js';

const axle=new Vector3(1,0,0),turn=new Quaternion();

// fill(what) adds the parts of the older model that this one does not bring
// yet and returns {eye, rig, lamps}. fleet-models.js supplies it.
export function installHifi(id,group,{exterior,helm,station},fill){
  const kit=new MaterialKit(id),cabin=new MaterialKit(id,kit.weather,kit.flow,weatherState()),nodes=new Map(),root=new Group();
  root.name='hifi';group.add(root);
  if(exterior)root.add(instantiate(exterior,kit.make,nodes));
  if(helm)root.add(instantiate(helm,cabin.make,nodes));
  const near=nodes.get('near')?.[0]??null,far=nodes.get('far')?.[0]??null;
  // The tracer and the wind take the closed proxy instead of the visible skin.
  root.traverse(o=>{if(o.isMesh)o.userData.trace=o.material.visible===false});
  const wings=nodes.get('canard');
  if(wings){
    // The canard turns about its own axle, so it can not be part of a rigid tree.
    const rest=wings.map(w=>w.quaternion.clone());
    for(const wing of wings)wing.traverse(o=>{o.userData.canard=true});
    group.foils={wing:wings[0],setAngle(degrees){
      turn.setFromAxisAngle(axle,MathUtils.degToRad(MathUtils.clamp(degrees,-canard.limit,canard.limit)));
      wings.forEach((w,i)=>w.quaternion.copy(rest[i]).multiply(turn));
    }};
  }
  root.updateMatrixWorld(true);
  const levels=new Levels(group,new Box3().setFromObject(root));
  levels.attach(root);
  const old=exterior&&helm?null:fill?.({helm:!helm,exterior:!exterior,station});
  const eye=station?.eye??exterior?.extras?.eye??old?.eye??[0,1.5,0];
  group.crewStation=station??undefined;
  group.weather=kit.weather;group.flow=kit.flow;
  group.helmRig=helm?new HelmRig(id,group,{nodes,near,far,station,eye,lamps:cabin.lamps,screens:cabin.screens,weather:kit.weather,shelter:cabin.shelter,flow:kit.flow}):old.rig;
  const running=kit.lamps.filter(l=>/^(port|starboard|white|anchor|nav)/.test(l.signal));
  group.lightsAtDusk=night=>{
    old?.lamps?.(night);
    for(const lamp of running)lamp.material.emissiveIntensity=.08+night*3;
  };
}
