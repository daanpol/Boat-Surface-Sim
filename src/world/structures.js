// Everything man-made at a real place: bridges, houses, docks, marks, moored
// boats, people and traffic. Part format and lists: design/structures.md.
//
//   const kit=await loadStructures(renderer,'keys');
//   const s=new Structures(kit,lists,{sea,ground:(x,z)=>y,course:[[x,z],...]});
//   scene.add(s.root);  s.update(camera,sea,time,{wind:[x,z],hour});  s.dispose();
import * as T from 'three';
import {assetBytes,hasAsset,releaseAsset} from '../assets.js';
import {Store,Batch,modes} from './structures/batch.js';
import {drawSurfaces} from './structures/surfaces.js';
import {makeMaterials} from './structures/material.js';
import {addPackage,readPackage,Signs} from './structures/kit.js';
import {Wires} from './structures/wires.js';
import {buildHouses} from './structures/houses.js';
import {newBridge,oldBridge,fenders,poles,quaternion,hash} from './structures/bridges.js';

// Packages by place. Missing files are skipped, so a list may run ahead of the models.
const everywhere=['boats','people','vehicles','waterfront'];
const packages={
  keys:['keys_bridges','pigeon_key',...everywhere],
  hydro:['seattle','raceday',...everywhere],washington:['seattle','raceday',...everywhere],
  como:['como_kit','como_villas','como_ships',...everywhere],
  f1:['raceday','freshwater',...everywhere],jam:['freshwater',...everywhere]
};

let shared=null;
const surfacesOnce=renderer=>shared??=drawSurfaces(renderer);

export async function loadStructures(renderer,place){
  const names=[...new Set(packages[place]??everywhere)].filter(n=>hasAsset('structures/'+n+'.bin')!==false);
  const [surfaces,...kits]=await Promise.all([surfacesOnce(renderer),...names.map(async n=>{
    const kit=await readPackage(await assetBytes('structures/'+n+'.bin'));
    releaseAsset('structures/'+n+'.bin');
    return kit;
  })]);
  return {renderer,place,surfaces,kits,
    boat(kind){
      for(const k of kits){const part=k.parts.find(p=>p.name===kind);if(part)return {kind,...part.extras,radius:part.radius}}
      return null;
    }};
}

const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const WHITE=[1,1,1];

export class Structures{
  constructor(kit,lists={},{sea=null,ground=()=>0,course=[]}={}){
    this.kit=kit;this.sea=sea;this.ground=ground;this.course=course;
    this.root=new T.Group();this.root.name='Structures';
    this.blocks=[];this.missing=new Set();
    const store=this.store=new Store(),signs=this.signs=new Signs();
    for(const k of kit.kits)addPackage(store,k,signs);
    this.rows=[];this.wires=new Wires();
    this.furnish(lists);
    const U=value=>({value});
    this.uniforms={surfaceColour:U(kit.surfaces.colour),surfaceRelief:U(kit.surfaces.relief),signs:U(signs.texture()),
      structureTime:U(0),breeze:U(new T.Vector3(1,0,1)),swell:U(new T.Vector2(1,1)),nightLights:U(0),ditherPhase:U(0),wetness:U(0)};
    const batch=this.batch=new Batch(kit.renderer,store,this.rows.length+512);
    batch.isMirror=camera=>!!this.sea&&(this.sea.pass==='mirror'||camera===this.sea.reflectionCam);
    for(const row of this.rows)batch.add(row.part,row);
    this.materials=makeMaterials(this.uniforms);
    this.geometry=store.geometry();
    this.root.add(...batch.layers(this.geometry,this.materials.solid,this.materials.cut,this.materials.depth,this.materials.cutDepth));
    this.wireMesh=this.wires.build(this.uniforms);
    if(this.wireMesh)this.root.add(this.wireMesh);
    this.count=this.rows.length;
    this.rows=this.store=null;
    this.last=0;
  }

  // ---- lists to rows ------------------------------------------------------------

  put(name,row){
    const part=typeof name==='string'?this.store.byName.get(name):name;
    if(!part){
      if(!this.missing.has(name)){this.missing.add(name);console.info('Structures: no part called '+name)}
      return null;
    }
    const seed=row.seed??hash(row.x,row.z);
    if(!row.tint)row.tint=part.tints?part.tints[Math.floor(seed*part.tints.length)]:WHITE;
    if(part.slots&&!row.slots)row.slots=part.slots.map((s,i)=>s[Math.floor(hash(row.x*3.1+i*7.7,row.z*1.7+seed*9)*s.length)]);
    const made={...row,seed,part};
    this.rows.push(made);
    // Stays, antennas and rods of the part, in place.
    for(const [flat,radius,colour] of part.extras.wires??[])if(row.mode!==modes.float){
      const m=new T.Matrix4().compose(new T.Vector3(row.x,row.y,row.z),new T.Quaternion(...row.q),new T.Vector3().setScalar(row.scale??1)),pts=[];
      for(let i=0;i<flat.length;i+=3)pts.push(new T.Vector3(flat[i],flat[i+1],flat[i+2]).applyMatrix4(m).toArray());
      this.wires.add(pts,radius,new T.Color(colour).toArray());
    }
    return made;
  }
  take({rows=[],blocks=[],wires=[]}){
    for(const {part,...row} of rows)this.put(part,row);
    this.blocks.push(...blocks);
    for(const [a,b,sag,radius] of wires)this.wires.hang(a,b,sag,radius,[.10,.105,.11]);
  }
  furnish(lists){
    const b=lists.bridges;
    if(b&&!Array.isArray(b)){
      if(b.new)this.take(newBridge(b.new));
      if(b.old){
        // Repaired from Knights Key to Pigeon Key. Round nosed piers near Knights Key and in the deep water.
        const [px]=[-1470];
        this.take(oldBridge(b.old,{fresh:p=>p.x>px,oval:p=>p.x>px+260||p.x<px-420}));
      }
      if(b.fenders)this.take(fenders(b.fenders));
      if(b.poles)this.take(poles(b.poles));
    }
    if(lists.poles)this.take(poles(lists.poles.filter(p=>!p.kind||p.kind==='transmission')));
    // A square of houses shows its windows in depth within 260 m of the eye.
    for(const t of buildHouses(this.store,lists.buildings??[],this.kit.place))
      this.put(this.store.part('',t.levels,{centre:t.centre,radius:t.radius,grain:10.6}),{x:0,y:0,z:0,q:[0,0,0,1],seed:.5});
    for(const [kind,x,z,heading=0,scale=1,tint=null,seed=null] of lists.floats??[])this.addFloat(kind,x,z,heading,{scale,tint,seed:seed??undefined});
    for(const [kind,x,y,z,heading=0,scale=1,tint=null,seed=null] of lists.props??[])
      this.put(kind,{x,y:y??this.ground(x,z),z,q:quaternion(heading),scale,tint:tint?new T.Color(tint).toArray():undefined,seed:seed??undefined});
  }
  // A boat or buoy that rides the waves. Long hulls roll less and slower.
  addFloat(kind,x,z,heading,{scale=1,tint=null,seed}={}){
    const part=this.store?.byName.get(kind),L=(part?.extras.length??8)*scale;
    const heave=clamp(1.15-L/30,.15,1),roll=clamp(.11-L*.0035,.012,.10),pitch=clamp(.05-L*.0014,.006,.05);
    return this.put(kind,{x,y:0,z,q:quaternion(heading),scale,mode:modes.float,shape:[heave,roll,pitch,clamp(3.4/Math.sqrt(L),.5,1.9)],
      tint:tint?new T.Color(tint).toArray():undefined,seed});
  }

  // ---- every frame ------------------------------------------------------------------

  update(camera,sea=this.sea,time=0,{wind,hour}={}){
    this.sea=sea;
    const u=this.uniforms,s=sea?.uniforms,dt=clamp(time-this.last,0,1);
    this.last=time;
    u.structureTime.value=time%3600;
    u.ditherPhase.value=(u.ditherPhase.value+1)%64;
    if(s){
      const speed=s.wind?.value??5,d=s.windDir?.value;
      u.breeze.value.set(d?.x??1,d?.y??0,clamp(speed/7,.15,2));
      u.wetness.value=clamp((sea.conditions?.rain??0)*1.4,0,1);
      const wave=sea.conditions?.wave??.3;
      u.swell.value.set(.35*wave,clamp(.35+wave,.3,1.6));
    }
    if(wind)u.breeze.value.set(...normal(wind),clamp(Math.hypot(...wind)/7,.15,2));
    const h=hour??sea?.conditions?.hour??14;
    u.nightLights.value=clamp((h>12?h-18.1:6.4-h)/.8,0,1);
    this.batch.update(camera,1440,dt);
  }
  dispose(){
    this.root.removeFromParent();
    this.batch.dispose();this.materials.dispose();this.geometry.dispose();
    this.uniforms.signs.value?.dispose();
    this.wireMesh?.geometry.dispose();this.wireMesh?.material.dispose();
  }
}
const normal=([x,z])=>{const l=Math.hypot(x,z)||1;return [x/l,z/l]};
