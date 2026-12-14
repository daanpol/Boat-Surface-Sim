import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,PerspectiveCamera,Quaternion,Scene,Vector3} from 'three';
import {Pilot,views} from '../src/pilot.js';
import {makeVessel} from '../src/vessel.js';
import {Hydro} from '../src/hydro.js';
import {Drives,makeDrive} from '../src/drives.js';
import {Ocean} from '../src/ocean.js';

function frame(mode,w,h,body,boat,sea){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{},focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  pilot.view(mode);
  const camera=new PerspectiveCamera(38,w/h,.05,15000);
  camera.viewportWidth=w;camera.viewportHeight=h;
  const position=body.cg.clone().negate().applyQuaternion(body.q).add(body.pos);
  const aim=()=>pilot.aim(camera,1/60,{position},body,boat,0,false,sea);
  aim();
  return {pilot,camera,aim,position};
}

test('Orbit, Chase and Fixed follow keep the actual stern trough above the instruments at cruising speed',t=>{
  const boat=makeVessel(),body=new Hydro(boat.triangles,boat),sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({wave:0,wind:0,choppiness:0,interaction:true});
  const drives=new Drives(new Group());
  drives.rebuild([-.61,.61].map(x=>({...makeDrive('stern',boat),x})),boat);
  const dt=1/60,controls={throttle:1,steer:0,trim:0,lateral:0,bucket:0};
  for(let i=1;i<=600;i++){
    sea.time=i*dt;
    body.step(dt,sea,()=>drives.update(dt,body,sea,controls));
    if(i!==360&&i!==600)continue;
    const f=sea.interaction,{x,y,z:cell,w:n}=f.rect;
    const j=f.height.indexOf(f.stats.trough);
    assert.ok(j>=0&&f.height[j]<-.2);
    const trough=new Vector3(x+(j%n-n/2)*cell,f.height[j],y+(Math.floor(j/n)-n/2)*cell);
    for(const [w,h] of [[1180,695],[1920,1016],[826,332],[390,782]]){
      for(const mode of [0,1,2]){
        const {camera,position}=frame(mode,w,h,body,boat,sea);
        const p=trough.clone().project(camera);
        const label=views[mode]+' '+w+'×'+h+' at '+sea.time+' s';
        assert.ok(Math.abs(p.x)<.65&&p.y>-.45&&p.y<.3&&p.z<1,label+' trough position '+p.toArray());
        const bow=new Vector3(0,boat.height,-boat.length*.5).applyQuaternion(body.q).add(position).project(camera);
        assert.ok(Math.abs(bow.x)<.96&&Math.abs(bow.y)<.8,label+' bow position '+bow.toArray());
      }
    }
  }
});

test('The original idle frame, reverse, manual zoom and underwater orbit are preserved',()=>{
  const boat={length:12,height:1.9,beam:3.5};
  const body={q:new Quaternion(),v:new Vector3(),cg:new Vector3(),pos:new Vector3()};
  for(const mode of [0,1,2]){
    body.v.set(0,0,0);
    const {pilot,camera,aim}=frame(mode,1920,1080,body,boat);
    const range=()=>camera.position.distanceTo(pilot.focus)/boat.length;
    const idle=mode===0?Math.max(1.15,1.25/(camera.aspect*.61)):1.1;
    assert.ok(Math.abs(range()-idle)<1e-6);
    body.v.z=7;aim();
    assert.ok(Math.abs(range()-idle)<1e-6);
    body.v.z=-8;aim();
    assert.ok(range()>idle+.2);
    pilot.zoom(.5);aim();
    assert.ok(range()<idle);
    if(mode===0){
      pilot.orbit(.8,-.85);aim();
      assert.ok(camera.position.y<0);
    }
  }
});
