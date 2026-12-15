import test from 'node:test';
import assert from 'node:assert/strict';
import {HullWaves} from '../src/interaction.js';
import {startWakeWorker,prepareWakeStep} from '../src/wake-worker.js';
import {bankElevation} from '../src/sandbanks.js';

test('1024² wake worker matches the synchronous solver as the hull and depth change',t=>{
  // Run the real message handlers in-process, detaching and transferring
  // every buffer in both directions as a browser worker would.
  globalThis.__KEEL_WAKE_WORKER__='';
  globalThis.Worker=class {
    constructor(){
      globalThis.self={postMessage:(data,transfer)=>this.onmessage({data:structuredClone(data,{transfer})})};
      startWakeWorker();
    }
    postMessage(data,transfer){self.onmessage({data:structuredClone(data,{transfer})})}
    terminate(){}
  };
  const sync=new HullWaves(1024,.04),worker=new HullWaves(1024,.04);
  t.after(()=>{
    sync.dispose();worker.dispose();
    delete globalThis.Worker;delete globalThis.self;delete globalThis.__KEEL_WAKE_WORKER__;
  });
  const body={length:12,beam:3.5,designDraft:.54,pos:{x:1.13,z:-3.24},v:{x:1.2,z:-1.3}};
  const sea={conditions:{bankDepth:2.2,islands:true},waveDepth:3,
    bedHeight:(x,z)=>bankElevation(x,z,2.2,true),nextDepth(){return this.waveDepth},
    uniforms:{bankDepth:{value:2.2},islandsOn:{value:true}}};
  const dt=1/60;
  for(const field of [sync,worker])field.advance(dt,body,sea);
  for(let i=0;i<2;i++){
    for(const field of [sync,worker])field._splat(566.13-i,512,.07,.003);
    body.pos.z+=.12;sea.waveDepth+=.2;
    assert.equal(prepareWakeStep(worker,body,sea,dt),false);
    assert.equal(prepareWakeStep(worker,body,sea,dt),true);
    sync.advance(dt,body,sea);worker.advance(dt,body,sea);
    assert.ok(sync.active);
    assert.deepEqual(worker.rect,sync.rect);
    assert.deepEqual(worker.stats,sync.stats);
    assert.equal(worker.map.image.data,worker.height);
    for(const key of ['height','potential','rise','pressure','east','south','vertical']){
      assert.ok(Buffer.from(worker[key].buffer).equals(Buffer.from(sync[key].buffer)),key+' at step '+(i+1));
    }
  }
});
