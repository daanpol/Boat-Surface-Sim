import * as T from 'three';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';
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

const fleet={b24,aster,warpath,aquarama,sport,pwc,offshore,cat,unlimited,f1};

// Decode only the selected hull. The Blender exporter keeps articulated
// parts in pivot-local coordinates and shares PBR finishes between batches.
export function loadFleetMesh(id,group){
  const bytes=gunzipSync(fleet[id]);
  const len=new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true);
  const info=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+len)));
  let at=4+len;
  const read=(Type,count)=>{
    const start=at;
    at+=Type.BYTES_PER_ELEMENT*count;
    return new Type(bytes.slice(start,at).buffer);
  };
  const nodes={},gauges=[],materials={};
  for(const [name,[position,tilt,yaw=0]] of Object.entries(info.pivots)){
    const pivot=nodes[name]=new T.Group();
    pivot.name=name;pivot.position.fromArray(position);pivot.rotation.set(tilt,yaw,0,'YXZ');
    group.add(pivot);
  }
  for(const [pivot,key,n,k] of info.parts){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(read(Float32Array,n*3),3));
    geometry.setAttribute('normal',new T.BufferAttribute(read(Int16Array,n*3),3,true));
    geometry.setIndex(new T.BufferAttribute(read(n>65535?Uint32Array:Uint16Array,k),1));
    let mat=materials[key];
    if(key.startsWith('face_')){
      const screen=makeGauge(key.slice(5),geometry,info);
      gauges.push(screen);mat=screen.mat;
    }else if(!mat){
      const [surface,rgb,rough,metal]=info.materials[key];
      const glazing=(key==='glass'||key==='dialGlass')?{transparent:true,opacity:key==='glass'?.255:.045,depthWrite:false}:{};
      mat=materials[key]=yardMaterial(new T.Color().fromArray(rgb),rough,metal,{surface,side:T.DoubleSide,...glazing});
    }
    if(!mat)throw Error('Missing finish '+id+' / '+key);
    const mesh=new T.Mesh(geometry,mat);
    mesh.name=pivot+' · '+key;
    mesh.castShadow=!mat.transparent&&!mat.isMeshBasicMaterial;
    mesh.receiveShadow=true;
    nodes[pivot].add(mesh);
  }
  if(at!==bytes.length)throw Error('Invalid hull payload for '+id);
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
