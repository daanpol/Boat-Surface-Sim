import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Group,Quaternion,Vector3} from 'three';
import {Drives,makeDrive} from '../src/drives.js';
import {designs,makeDesign} from '../src/fleet.js';
import {makeVessel} from '../src/vessel.js';
import {configureYard} from '../src/shipyard.js';
import {cockpit} from '../src/cockpit.js';
import {matches} from '../src/settings-dock.js';

const model=name=>readFileSync(new URL('../models/'+name,import.meta.url));
const budget=JSON.parse(model('triangles.json'));
function payload(id){
  const data=gunzipSync(model(id+'.gz'));
  let off=data.readUInt32LE(0)+4;
  const info=JSON.parse(data.toString('utf8',4,off));
  let triangles=0;
  for(const [pivot,finish,n,k] of info.parts){
    assert.ok(info.pivots[pivot]&&info.materials[finish]);
    if(finish.startsWith('face_'))assert.ok(info.screens[finish.slice(5)]);
    assert.equal(k%3,0);
    triangles+=k/3;
    off+=18*n;
    const bytes=n>65535?4:2;
    for(let i=0;i<k;i++,off+=bytes)assert.ok(data.readUIntLE(off,bytes)<n);
  }
  assert.equal(off,data.length);
  assert.equal(info.triangles,triangles);
  return info;
}

test('Baked fleet has a working helm and stays inside the stock triangle budget',()=>{
  configureYard((id,g)=>{g.userData.baked=payload(id)});
  function count(group){
    let n=0;
    group.traverse(o=>{if(o.isMesh)n+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3});
    return n;
  }
  try{
    for(const id of ['aster',...designs.map(d=>d[0])]){
      const project=id==='aster'?{boat:makeVessel()}:makeDesign(id);
      const {boat}=project,info=boat.group.userData.baked;
      assert.ok(info.pivots.Steering&&info.pivots.Throttle);
      assert.ok(Object.keys(info.screens).length);
      assert.equal(info.triangles,budget[id].body);
      const drives=new Drives(new Group());
      drives.rebuild(project.items??[-1,1].map(s=>({...makeDrive('stern',boat),x:.55*s})),boat);
      const actual=info.triangles+count(boat.group)+count(drives.group);
      assert.ok(actual<=budget[id].total,id+' has '+actual+' triangles, estimated '+budget[id].total);
      assert.ok(budget[id].total<=100000);
      drives.dispose();
    }
  }finally{configureYard(null)}
});

test('Warpath reports independent engine loads, trim travel and shaft power',()=>{
  const info=payload('warpath');
  const nodes=Object.fromEntries(Object.keys(info.pivots).map(k=>[k,new Group()]));
  const helm=cockpit('warpath',nodes,[],info);
  const boat={mass:5216,length:12.5,beam:2.49,fleetId:'warpath'};
  const drives={items:[-1,1].map(x=>({...makeDrive('stern',boat),x,hp:1000})),
    telemetry:[{shaftWatts:372850,thrust:5000,immersion:.8},{shaftWatts:0,thrust:0,immersion:0}]};
  const move=t=>helm.update({q:new Quaternion(),v:new Vector3(0,0,-12)},
    {throttle:.5,steer:.25,trim:3},drives,boat,{hour:12},t,true);
  move(1);
  assert.equal(helm.state.powerP,500);assert.equal(helm.state.loadP,50);
  assert.equal(helm.state.thrustP,5);assert.equal(helm.state.wetS,0);
  assert.ok(helm.state.rpmP!==helm.state.rpmS);
  assert.ok(nodes.TrimIndicators.position.y>0&&nodes.Steering.rotation.z!==0);
  drives.items[0].enabled=false;
  move(.1);
  assert.equal(helm.state.rpmP,0);
  assert.equal(helm.state.powerP,0);
});
test('Settings search targets the right editor across panels',()=>{
  assert.equal(matches('wave fps')[0][2],'#waveFPS');
  assert.equal(matches('reflection roughness')[0][2],'#waterReflections');
  assert.equal(matches('pilot eye')[0][2],'#resetEye');
  assert.equal(matches('foam motion blur')[0][2],'#set-foamBlur');
});
