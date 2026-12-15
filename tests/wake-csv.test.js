import test from 'node:test';
import assert from 'node:assert/strict';
import {wakeGridChunks,exportWakeGrid} from '../src/instruments.js';

const header='time_s,east_m,north_m,incident_m,hull_change_m,surface_m,hull_east_m_s,hull_north_m_s,hull_up_m_s';
function water(n){
  // Procedural values let us exercise both ends of a 4096² export
  // without allocating a second copy of the largest physics grid.
  const field=new Proxy({}, {get:(_,i)=>Number(i)*1e-6});
  return {
    interaction:{active:true,rect:{x:1,y:0,z:.02,w:n},height:field,east:field,south:field,vertical:field},
    grid:{h:3},
    sample(x,z,out){out.h=this.grid.h+x-z;return out}
  };
}

test('CSV chunk boundaries preserve the original row order, signs and precision',()=>{
  const sea=water(128),rows=[header];
  for(let i=0;i<128**2;i++){
    const east=1+.02*(i%128-64),south=.02*(Math.floor(i/128)-64);
    const surface=sea.sample(east,south,{}).h,delta=i*1e-6;
    rows.push(['2.123457',...[east,-south,surface-delta,delta,surface,delta,-delta,delta]
      .map(value=>value.toFixed(7))].join(','));
  }
  const chunks=[...wakeGridChunks(sea,2.1234567)];
  assert.equal(chunks.length,2);
  assert.equal(chunks.join(''),rows.join('\r\n'));
});

test('The 4096² writer emits bounded chunks and reaches the last point without truncation',()=>{
  const sea=water(4096);
  const chunks=wakeGridChunks(sea,7);
  assert.equal(chunks.next().value.split('\r\n').length,8193);
  assert.ok(chunks.next().value.startsWith('\r\n7.000000,-39.9600000,40.9200000,'));
  const last=[...wakeGridChunks(sea,7,4096**2-1)].join('').split('\r\n');
  assert.equal(last.length,2);
  assert.equal(last[0],header);
  assert.deepEqual(last[1].split(',').map(Number),[7,41.94,-40.94,-12.777215,16.777215,4,16.777215,-16.777215,16.777215]);
});

test('An in-flight readback cannot change a streaming export and cancelling aborts the writable',async t=>{
  const sea=water(4096),modal={open:true},progress={isConnected:true};
  const state={modal,wakeExportProgress:progress,wakeExportCancel:{},wakeExportStatus:{}};
  t.after(()=>{delete globalThis.document;delete globalThis.showSaveFilePicker});
  globalThis.document={getElementById:id=>state[id]};
  let aborted=false,committed=false;
  const output=[];
  globalThis.showSaveFilePicker=async()=>({
    async createWritable(){
      return {
        async write(chunk){
          const first=chunk.split('\r\n')[1].split(',').map(Number);
          output.push(first[5]);
          sea.grid={h:100};
          if(output.length===2)state.wakeExportCancel.onclick();
        },
        async close(){committed=true},
        async abort(){aborted=true}
      };
    }
  });
  await exportWakeGrid(sea,0,{notify:assert.fail,showDialog(){},closeDialog(){modal.open=false}});
  assert.deepEqual(output,[4,3.96]);
  assert.ok(aborted&&!committed);
});
