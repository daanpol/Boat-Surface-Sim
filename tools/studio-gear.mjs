// Capture the simulator's separate articulated gear in the neutral position.
// Used only for studio photography. The editable hull never bakes in a second drive.
import {Group,Vector3} from 'three';
import {writeFileSync} from 'node:fs';
import {makeVessel} from '../src/vessel.js';
import {designs,makeDesign} from '../src/fleet.js';
import {Drives,makeDrive} from '../src/drives.js';
import {configureYard} from '../src/shipyard.js';

configureYard(()=>{});
const gear={};
for(const id of ['aster',...designs.map(d=>d[0])]){
  const {boat,items}=id==='aster'?{boat:makeVessel()}:makeDesign(id);
  const rig=new Drives(boat.group);
  rig.rebuild(items??[-.61,.61].map(x=>({...makeDrive('stern',boat),x})),boat);
  rig.select(-1);
  boat.group.updateMatrixWorld(true);
  gear[id]=[];
  boat.group.traverseVisible(mesh=>{
    if(!mesh.isMesh)return;
    const g=mesh.geometry,mat=mesh.material;
    const p=new Vector3(),points=[],faces=[];
    const position=g.attributes.position;
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
      points.push([p.x,-p.z,p.y].map(x=>+x.toFixed(6)));
    }
    const idx=g.index?.array??Array.from({length:position.count},(_,i)=>i);
    for(let i=0;i<idx.length;i+=3)faces.push([idx[i],idx[i+1],idx[i+2]]);
    gear[id].push([mat.color.toArray(),mat.roughness??.34,mat.metalness??.3,points,faces]);
  });
  rig.dispose();
}
writeFileSync(new URL('../node_modules/studio-gear.json',import.meta.url),JSON.stringify(gear));
