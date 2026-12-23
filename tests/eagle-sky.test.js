import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// The module imports binary cloud data, so bundle it as the page does.
async function load(){
  const out=await build({stdin:{contents:"export {EagleSky,strips} from './src/eagle-sky.js';export * as T from 'three';",resolveDir:process.cwd()},
    bundle:true,write:false,format:'esm',platform:'neutral',target:'es2022',mainFields:['module','main'],loader:{'.gz':'binary','.glsl':'text'}});
  return import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
}

test('A new cloud survey is spread over frames, shown when complete, and immediate after a cut or in pause',async()=>{
  const {EagleSky,strips,T}=await load();
  const draws=[],renderer={autoClear:true,target:null,getRenderTarget(){return this.target},setRenderTarget(t){this.target=t},
    render(){const {viewport:v,scissor:s}=this.target;draws.push({slot:v.y/(v.w),rows:s.w,from:s.y-v.y,mips:this.target.texture.generateMipmaps})}};
  const U=value=>({value});
  const u={cloudCover:U(1),cloudEddies:U(null),windDir:U(new T.Vector2(1,0)),cloudAir:U(new T.Vector3()),keyDir:U(new T.Vector3(0,1,0)),
    eagleOrigin:U(new T.Vector4()),cloudBlend:U(new T.Vector2()),cloudPrevious:U(new T.Vector3())};
  const sky=new EagleSky(renderer,u),env={cloud:'eagle',seed:18,haze:1,wind:4,cloudCover:1,cloudDetail:1},eye=new T.Vector3(0,3,0);
  let time=0;
  const run=(paused=false)=>{draws.length=0;sky.render(env,time,eye,false,paused);return draws.slice()};
  const first=run();
  assert.equal(first.length,1);assert.equal(first[0].rows,1536);assert.equal(first[0].mips,true);
  for(let i=0;i<30;i++){time+=1/60;assert.equal(run().length,0,'Nothing to do while the sky stands')}
  // Drive on: the cell under the camera changes.
  eye.x+=150;
  const rows=new Set();
  let frames=0,before=u.eagleOrigin.value.x;
  while(u.eagleOrigin.value.x===before&&frames<60){
    time+=1/60;frames++;
    for(const d of run()){assert.equal(d.slot,1);assert.ok(d.rows<=1536/strips+1);rows.add(d.from);assert.equal(d.mips,rows.size===strips)}
  }
  assert.equal(rows.size,strips);assert.equal(frames,strips+1);
  assert.deepEqual(u.cloudBlend.value.toArray(),[1,1],'The finished half fades in');
  eye.x+=150;
  for(let i=0;i<20;i++){time+=1/60;assert.equal(run().length,0,'The half that fades out is still on screen')}
  for(let i=0;i<30;i++){time+=1/60;run()}
  assert.equal(u.cloudBlend.value.x,0);
  // A pause resolves to the exact sky of this instant, once.
  eye.x+=150;
  assert.equal(run(true).length,1);assert.equal(run(true).length,0);
  assert.equal(u.cloudBlend.value.y,0);
  env.seed=77;assert.equal(run(true).length,1,'An edit shows at once');
  time=0;assert.ok(run().length<=1);
  eye.x+=9000;time+=1/60;
  const cut=run();assert.equal(cut.length,1);assert.equal(cut[0].rows,1536);
});
