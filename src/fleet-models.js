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

// Baked occlusion travels in the alpha of a white vertex colour, as in the
// new models.
function openness(occlusion){
  const data=new Uint8Array(occlusion.length*4).fill(255);
  for(let i=0;i<occlusion.length;i++)data[i*4+3]=255-occlusion[i];
  return new T.BufferAttribute(data,4,true);
}

// A new helm on an old hull, or the other way round: divide the old model at
// the cockpit opening of the new one. Good enough until both halves exist.
export function insideOpening(station){
  const {opening,sole=0}=station,floor=sole-.14;
  return (x,y,z)=>{
    if(y<floor)return false;
    let inside=false;
    for(let i=0,j=opening.length-1;i<opening.length;j=i++){
      const [xi,zi]=opening[i],[xj,zj]=opening[j];
      if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)inside=!inside;
    }
    return inside;
  };
}
function cutTriangles(geometry,keep){
  const {index,attributes:{position:p}}=geometry,out=[];
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    if(keep((p.getX(a)+p.getX(b)+p.getX(c))/3,(p.getY(a)+p.getY(b)+p.getY(c))/3,(p.getZ(a)+p.getZ(b)+p.getZ(c))/3))out.push(a,b,c);
  }
  geometry.setIndex(out);
}

// Decode only the selected hull. The Blender exporter keeps articulated
// parts in pivot-local coordinates and shares PBR finishes between batches.
function oldBoat(id,group,{helm=true,exterior=true,station}={}){
  const {info,parts,vertices}=fleetGeometry(fleet[id]);
  const occlusion=contactData(id,vertices),inside=station?.opening&&!(helm&&exterior)?insideOpening(station):null;
  const nodes={},gauges=[],materials={};
  for(const [name,[position,tilt,yaw=0]] of Object.entries(info.pivots)){
    const pivot=nodes[name]=new T.Group();
    pivot.name=name;pivot.position.fromArray(position);pivot.rotation.set(tilt,yaw,0,'YXZ');
    group.add(pivot);
  }
  for(const {pivot,key,geometry,start,n} of parts){
    const hull=pivot==='Hull';
    if(!helm&&!hull)continue;
    if(inside&&hull)cutTriangles(geometry,(x,y,z)=>inside(x,y,z)===helm);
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
    if(!mat.transparent&&!mat.isMeshBasicMaterial)geometry.setAttribute('color',openness(occlusion.subarray(start,start+n)));
    const mesh=new T.Mesh(geometry,mat);
    mesh.name=pivot+' · '+key;
    mesh.castShadow=!mat.transparent&&!mat.isMeshBasicMaterial;
    mesh.receiveShadow=true;
    nodes[pivot].add(mesh);
  }
  const lamps=[materials.portLamp,materials.starboardLamp].filter(Boolean);
  for(const m of lamps)m.emissive.copy(m.color);
  return {eye:info.eye,rig:helm?cockpit(id,nodes,gauges,info):null,
    lamps(night){for(const m of lamps)m.emissiveIntensity=.1+night*3}};
}

export function loadFleetMesh(id,group){
  const model=hifiBoat(id);
  if(model)return installHifi(id,group,model,what=>oldBoat(id,group,what));
  const old=oldBoat(id,group);
  const light=new T.PointLight(0xffcc88,0,1.5,2);
  light.position.fromArray(old.eye);light.position.y-=.14;
  light.position.z-=.18;
  group.add(light);
  group.lightsAtDusk=night=>{
    old.lamps(night);
    light.intensity=night*.056;light.visible=night>0;
  };
  group.helmRig=old.rig;
}
