import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=process.env.KEEL_LOCKS=fs.mkdtempSync(path.join(os.tmpdir(),'keel-slots-'));
const {gpuSlot,workSlot}=await import('../tools/gpu-slots.mjs');
const settled=(promise,ms)=>Promise.race([promise.then(()=>true),new Promise(r=>setTimeout(r,ms,false))]);

test('A second job waits until the first gives its slot back',async()=>{
  const first=await workSlot({slots:1});
  const second=workSlot({slots:1});
  assert.equal(await settled(second,300),false);
  first();
  (await second)();
  assert.deepEqual(fs.readdirSync(root),[]);
});

test('Work on the processor and on the graphics card do not block each other',async()=>{
  const work=await workSlot({slots:1}),gpu=gpuSlot({slots:1});
  assert.equal(await settled(gpu,5000),true);
  work();(await gpu)();
});

test('A slot whose owner has died is free again',async()=>{
  fs.mkdirSync(path.join(root,'work-0'));
  fs.writeFileSync(path.join(root,'work-0','pid'),'999999999');
  (await workSlot({slots:1}))();
});
