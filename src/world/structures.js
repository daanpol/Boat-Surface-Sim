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
import {addPackage,addVariant,readPackage,Signs} from './structures/kit.js';
import {Wires} from './structures/wires.js';
import {buildHouses} from './structures/houses.js';
import {buildWaterfront,chartMarks} from './structures/waterfront.js';
import {trafficOn,drive,crowd} from './structures/life.js';
import pigeonKey from './structures/pigeon-key.js';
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
// Figures of people.bin by posture.
const people={stand:['stand_man','stand_woman','shade_eyes','photo','cheer'],sit:['sit_bench','sit_clap']};

export class Structures{
  constructor(kit,lists={},{sea=null,ground=()=>0,course=[]}={}){
    this.kit=kit;this.sea=sea;this.ground=ground;this.course=course;
    this.root=new T.Group();this.root.name='Structures';
    this.blocks=[];this.missing=new Set();this.traffic=[];this.vessels=[];
    const store=this.store=new Store(),signs=this.signs=new Signs();
    for(const k of kit.kits)addPackage(store,k,signs);
    // The bridge from Knights Key to Pigeon Key was repaired in 2022: new asphalt, pale edges.
    for(const k of kit.kits)addVariant(store,k,'old_span','old_span_fresh',{asphalt_old:'#45464a',boardcon_slab:'#c9c3b4',rust_rail:'#6d6f6e'});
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
    this.wireMesh=this.wires.build(this.uniforms,batch.instances);
    if(this.wireMesh)this.root.add(this.wireMesh);
    this.count=this.rows.length;
    this.rows=this.store=null;
    this.last=0;
  }

  // ---- lists to rows ------------------------------------------------------------

  // Cars get their seat from the clock, every frame.
  drivers(line,options){
    const road=trafficOn(line,options);
    road.cars=road.cars.filter(c=>{
      const made=this.put(c.kind,{x:0,y:-50,z:0,q:[0,0,0,1],seed:c.seed});
      c.item=this.rows.length-1;
      return made;
    });
    if(road.cars.length)this.traffic.push(road);
  }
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
    for(const [flat,radius,colour] of part.extras.wires??[]){
      const afloat=row.mode===modes.float,m=new T.Matrix4(),pts=[];
      if(!afloat)m.compose(new T.Vector3(row.x,row.y,row.z),new T.Quaternion(...row.q),new T.Vector3().setScalar(row.scale??1));
      for(let i=0;i<flat.length;i+=3)pts.push(new T.Vector3(flat[i],flat[i+1],flat[i+2]).applyMatrix4(m).toArray());
      this.wires.add(pts,radius,new T.Color(colour).toArray(),afloat?this.rows.length-1:-1);
    }
    return made;
  }
  take({rows=[],blocks=[],wires=[]}){
    for(const {part,...row} of rows)this.put(part,row);
    this.blocks.push(...blocks);
    for(const [a,b,sag,radius] of wires)this.wires.hang(a,b,sag,radius,[.10,.105,.11]);
  }
  furnish(lists){
    if(this.kit.place==='keys')for(const [name,x,z,heading] of pigeonKey)this.put(name,{x,y:this.ground(x,z),z,q:quaternion(heading)});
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
    for(const line of [b?.new?.line,...(Array.isArray(b)?b.filter(x=>x.traffic!==0).map(x=>x.line):[])])if(line)this.drivers(line,{perKm:9});
    for(const r of lists.roads??[])if(r.traffic&&r.line[0].length>2)this.drivers(r.line,{perKm:r.traffic,lane:(r.width??7)*.25,speed:15});
    (lists.crowds??[]).forEach((c,i)=>{for(const [kind,x,y,z,heading] of crowd(c,i))this.put(kind,{x,y:y??this.ground(x,z),z,q:quaternion(heading)})});
    if(lists.poles)this.take(poles(lists.poles.filter(p=>!p.kind||p.kind==='transmission')));
    // A square of houses shows its windows in depth within 260 m of the eye.
    for(const t of buildHouses(this.store,lists.buildings??[],this.kit.place,{palette:lists.palette,near:(x,z,row)=>(row.d??this.toCourse(x,z))<320}))
      this.put(this.store.part('',t.levels,{centre:t.centre,radius:t.radius,grain:10.6}),{x:0,y:0,z:0,q:[0,0,0,1],seed:.5});
    const shore=buildWaterfront(this.store,lists);
    for(const t of shore.tiles)this.put(this.store.part('',t.levels,{centre:t.centre,radius:t.radius,grain:9}),{x:0,y:0,z:0,q:[0,0,0,1],seed:.5});
    this.take(shore);
    if(lists.marks){
      const {rows,blocks}=chartMarks(this.store,this.signs,lists.marks);
      this.take({rows:rows.filter(r=>!r.float),blocks});
      for(const r of rows)if(r.float)this.addFloat(r.float,r.x,r.z,r.heading);
    }
    for(const [kind,x,z,heading=0,scale=1,tint=null,seed=null] of lists.floats??[])this.addFloat(kind,x,z,heading,{scale,tint,seed:seed??undefined});
    for(const [kind,tint=null,seed=null] of lists.vessels??[])this.addVessel(kind,tint,seed??undefined);
    for(const [kind,x,y,z,heading=0,scale=1,tint=null,seed=null] of lists.props??[])
      this.put(kind,{x,y:y??this.ground(x,z),z,q:quaternion(heading),scale,tint:tint?new T.Color(tint).toArray():undefined,seed:seed??undefined});
  }
  // A boat that somebody else steers. It rides the waves like the others.
  addVessel(kind,tint=null,seed){
    const first=this.rows.length,made=this.addFloat(kind,0,0,0,{tint,seed}),last=this.rows.length;
    const vessel={kind,length:made?.part.extras.length??0,visible:!!made,move:(x,z,heading)=>{
      const q=quaternion(heading);
      for(let i=first;i<last;i++)this.batch.move(i,x,0,z,q);
    }};
    this.vessels.push(vessel);
    return vessel;
  }
  // Metres to the racing line, 0 without one.
  toCourse(x,z){
    let d=Infinity;
    for(const [a,b] of this.course)d=Math.min(d,Math.hypot(a-x,b-z));
    return d===Infinity?0:d;
  }
  // A boat or buoy that rides the waves. Long hulls roll less and slower.
  addFloat(kind,x,z,heading,{scale=1,tint=null,seed}={}){
    const part=this.store?.byName.get(kind),L=(part?.extras.length??8)*scale;
    const heave=clamp(1.15-L/30,.15,1),roll=clamp(.11-L*.0035,.012,.10),pitch=clamp(.05-L*.0014,.006,.05);
    const seat={x,y:0,z,q:quaternion(heading),scale,mode:modes.float,shape:[heave,roll,pitch,clamp(3.4/Math.sqrt(L),.5,1.9)],seed:seed??hash(x,z)};
    const boat=this.put(kind,{...seat,tint:tint?new T.Color(tint).toArray():undefined});
    if(boat)this.crew(boat,seat);
    return boat;
  }
  // What lies and who sits on this boat today. spots come with the model.
  crew({part},seat){
    let n=0;
    const luck=()=>hash(seat.x+17.3*++n,seat.z-9.1*n),pick=a=>a[Math.floor(luck()*a.length)];
    const add=(names,share,at)=>{
      for(const [x,y,z,turn=0] of at??[]){
        const known=names.filter(name=>this.store.byName.has(name));
        if(!known.length||luck()>share)continue;
        const child=this.store.byName.get(pick(known));
        this.put(child,{...seat,tint:child.tints?pick(child.tints):undefined,slots:child.slots?.map(s=>pick(s)),offset:[x,y,z,-turn*Math.PI/180]});
      }
    };
    const {spots={}}=part.extras,busy=luck();
    add(['fender'],luck()<.5?.9:0,spots.fender);
    add(['boat_flag_us','boat_flag'],.6,spots.flag);
    if(busy>.25){add(people.stand,.3+.6*busy,spots.stand);add(people.sit,.3+.6*busy,spots.sit)}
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
    const {batch}=this;
    for(const road of this.traffic)drive(road,time,(c,x,y,z,q)=>batch.move(c.item,x,y,z,q));
    batch.update(camera,1440,dt);
  }
  dispose(){
    this.root.removeFromParent();
    this.batch.dispose();this.materials.dispose();this.geometry.dispose();
    this.uniforms.signs.value?.dispose();
    this.wireMesh?.geometry.dispose();this.wireMesh?.material.dispose();
  }
}
const normal=([x,z])=>{const l=Math.hypot(x,z)||1;return [x/l,z/l]};
