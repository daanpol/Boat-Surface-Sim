import * as T from 'three';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import {fleetGeometry} from './fleet-geometry.js';
import contacts from '../models/contact-ao.gz';
import {yardMaterial} from './marine-finish.js';
import {makeGauge,cockpit} from './cockpit.js';
import aster from '../models/aster.gz';
import warpath from '../models/warpath.gz';
import aquarama from '../models/aquarama.gz';
import sport from '../models/sport.gz';
import pwc from '../models/pwc.gz';
import offshore from '../models/offshore.gz';
import cat from '../models/cat.gz';
import unlimited from '../models/unlimited.gz';
import f1 from '../models/f1.gz';

import b24 from '../models/b24.gz';
import {hifiBoat} from './hifi/index.js';
import {installHifi} from './hifi/boat.js';
export {prepareBoat} from './hifi/index.js';

const fleet={b24,aster,warpath,aquarama,sport,pwc,offshore,cat,unlimited,f1};

let contactAtlas;
function contactData(id,count){
  if(!contactAtlas){
    const data=gunzipSync(contacts);
    const start=4+new DataView(data.buffer,data.byteOffset).getUint32(0,true);
    contactAtlas={index:JSON.parse(new TextDecoder().decode(data.subarray(4,start))),data:data.subarray(start)};
  }
  const entry=contactAtlas.index[id];
  if(entry?.count!==count||entry.offset+count>contactAtlas.data.length)throw Error('Rebake contact shadows for '+id);
  return contactAtlas.data.subarray(entry.offset,entry.offset+count);
}

// Decode only the selected hull. The Blender exporter keeps articulated
// parts in pivot-local coordinates and shares PBR finishes between batches.
export function loadFleetMesh(id,group){
  const model=hifiBoat(id);
  if(model)return installHifi(id,group,model);
  const {info,parts,vertices}=fleetGeometry(fleet[id]);
  const occlusion=contactData(id,vertices);
  const nodes={},gauges=[],materials={};
  for(const [name,[position,tilt,yaw=0]] of Object.entries(info.pivots)){
    const pivot=nodes[name]=new T.Group();
    pivot.name=name;pivot.position.fromArray(position);pivot.rotation.set(tilt,yaw,0,'YXZ');
    group.add(pivot);
  }
  for(const {pivot,key,geometry,start,n} of parts){
    let mat=materials[key];
    if(key.startsWith('face_')){
      const screen=makeGauge(key.slice(5),geometry,info);
      gauges.push(screen);mat=screen.mat;
    }else if(!mat){
      const [surface,rgb,rough,metal]=info.materials[key];
      const glazing=(key==='glass'||key==='dialGlass')?{transparent:true,opacity:key==='glass'?.255:.045,depthWrite:false}:{};
      mat=materials[key]=yardMaterial(new T.Color().fromArray(rgb),rough,metal,{surface,contact:!glazing.transparent,side:T.DoubleSide,...glazing});
    }
    if(!mat)throw Error('Missing finish '+id+' / '+key);
    if(!mat.transparent&&!mat.isMeshBasicMaterial)
      geometry.setAttribute('yardContact',new T.BufferAttribute(occlusion.subarray(start,start+n),1,true));
    const mesh=new T.Mesh(geometry,mat);
    mesh.name=pivot+' · '+key;
    mesh.castShadow=!mat.transparent&&!mat.isMeshBasicMaterial;
    mesh.receiveShadow=true;
    nodes[pivot].add(mesh);
  }
  const light=new T.PointLight(0xffcc88,0,1.5,2);
  light.position.fromArray(info.eye);light.position.y-=.14;
  light.position.z-=.18;
  group.add(light);
  const lamps=[materials.portLamp,materials.starboardLamp].filter(Boolean);
  for(const m of lamps)m.emissive.copy(m.color);
  group.lightsAtDusk=night=>{
    for(const m of lamps)m.emissiveIntensity=.1+night*3;
    light.intensity=night*.056;light.visible=night>0;
  };
  group.helmRig=cockpit(id,nodes,gauges,info);
}
