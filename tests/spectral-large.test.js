import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {RGFormat} from 'three';
import {SpectralDetail} from '../src/spectral.js';
import {CrestHistory} from '../src/foam.js';

// Check a physical mode in the actual slope texture after quantisation.
function mode(map,kx,ky){
  const {data,width:n}=map.image,cs=new Float64Array(n),sn=new Float64Array(n);
  for(let i=0;i<n;i++){
    cs[i]=Math.cos(2*Math.PI*i/n);
    sn[i]=-Math.sin(2*Math.PI*i/n);
  }
  let re=0,im=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const j=(ky*y+kx*x)&(n-1),a=data[4*(y*n+x)]-128;
    re+=a*cs[j];im+=a*sn[j];
  }
  return [re/(n*n),im/(n*n)];
}

test('A resolved short wave follows gravity–capillary dispersion on the larger grids',t=>{
  const k=2*Math.PI*Math.hypot(120,4)/1.57,dt=.01;
  const phase=-dt*Math.sqrt(9.80665*k+7.25e-5*k**3);
  for(const size of [256,512,1024]){
    const sea=new SpectralDetail(size);
    t.after(()=>sea.dispose());
    const [a,b]=mode(sea.fine,120,4);
    if(size===256){
      assert.ok(Math.hypot(a,b)<.004);
      continue;
    }
    assert.ok(Math.hypot(a,b)>.018);
    assert.equal(sea.ready,true);
    sea.update(dt);
    const [c,d]=mode(sea.fine,120,4);
    assert.ok(Math.abs(Math.atan2(a*d-b*c,a*c+b*d)-phase)<.032);
    sea.update(0);
    assert.deepEqual(mode(sea.fine,120,4),[a,b]);
  }
});

test('The compact crest mask retains independent histories and ignores unfinished worker frames',t=>{
  const n=512,foam=new CrestHistory(n);
  t.after(()=>foam.dispose());
  const tile=()=>({image:{data:new Uint8Array(4*n*n)}});
  const sea={ready:false,background:true,time:0,large:tile(),medium:tile()};
  const end=2*n*n-1;
  sea.large.image.data[3]=221;sea.medium.image.data[4*n*n-1]=222;
  const {mask}=foam,out=mask.image.data;
  assert.equal(mask.format,RGFormat);
  assert.equal(out.length,end+1);
  foam.update(sea,1);
  assert.equal(mask.version,0);
  sea.ready=true;foam.update(sea,1);
  assert.equal(out[0],255);assert.equal(out[1],0);
  assert.equal(out[end],255);assert.equal(out[end-1],0);
  sea.large.image.data.fill(128);sea.medium.image.data.fill(128);
  const old=mask.version;
  foam.update(sea,2);
  assert.equal(mask.version,old);
  sea.time=.25;foam.update(sea,3);
  assert.ok(out[0]>out[end]&&out[end]>0);
});

// Set KEEL_LARGE_GRID=1 to run the maximum grid in isolation on a machine
// with room for its three output textures, one FFT workspace and history.
for(const n of [2048,4096])test(n+'² computes three full spectral grids',
  {skip:!process.env.KEEL_LARGE_GRID},t=>{
    const sea=new SpectralDetail(n);
    t.after(()=>sea.dispose());
    for(const [i,map] of sea.maps.entries()){
      assert.equal(map.image.data.length,4*n*n);
      assert.equal(map.image.width,n);assert.equal(map.image.height,n);
      let limit=0;
      const bins=sea.bands[i];
      for(let j=5;j<bins.length;j+=6)limit=Math.max(limit,bins[j]*80/(2*Math.PI));
      const cap=Math.min([41,8.3,1.57][i]/.0032,[41/1.2,8.3/.20,1.57/.04][i]*n/128);
      assert.ok(limit>.99*cap&&limit<=cap+1e-8);
      let variance=0;
      for(let j=0;j<map.image.data.length;j+=4){
        variance+=(map.image.data[j]-128)**2+(map.image.data[j+1]-128)**2;
      }
      assert.ok(Math.abs(Math.sqrt(variance)/n-23)<.12);
    }
    t.diagnostic('Spectrum and FFT workspace '+(process.memoryUsage().arrayBuffers/2**20).toFixed(1)+' MiB in ArrayBuffers');
  });

test('The inline worker coalesces frames, discards pre-reset work and settles on the requested pause time',
  {skip:!process.env.CHROME},async t=>{
    const {chromium}=await import('playwright-core');
    const {build}=await import('esbuild');
    async function bundle(contents,define={}){
      const resolveDir=fileURLToPath(new URL('../src',import.meta.url));
      const out=await build({stdin:{contents,resolveDir},define,bundle:true,write:false,
        format:'iife',target:'es2022',minify:true});
      return out.outputFiles[0].text;
    }
    const worker=await bundle("import {startSpectralWorker} from './spectral.js';startSpectralWorker()");
    const script=await bundle("import {SpectralDetail} from './spectral.js';window.SpectralDetail=SpectralDetail",
      {__KEEL_SPECTRAL_WORKER__:JSON.stringify(worker)});
    const browser=await chromium.launch({executablePath:process.env.CHROME});
    t.after(()=>browser.close());
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addScriptTag({content:script});
    const waiting=await page.evaluate(()=>{
      const s=window.sea=new window.SpectralDetail(1024);
      s.update(5);s.update(7);s.update(0);
      return s.pending&&!s.ready&&s.background;
    });
    assert.ok(waiting);
    const settle=time=>page.waitForFunction(t=>window.sea.ready&&!window.sea.pending&&window.sea.time===t,time);
    const sample=()=>page.evaluate(()=>window.sea.maps.map(map=>Array.from(map.image.data.subarray(0,128))));
    await settle(0);
    const start=await sample();
    await page.evaluate(()=>{window.sea.update(.125);window.sea.update(.5)});
    await settle(.5);
    assert.notDeepEqual(await sample(),start);
    assert.ok(await page.evaluate(()=>{
      const s=window.sea,version=s.large.version;
      s.update(.5);
      return s.background&&!s.pending&&s.large.version===version;
    }));
    await page.evaluate(()=>window.sea.update(0));
    await settle(0);
    assert.deepEqual(await sample(),start);
    assert.ok(await page.evaluate(()=>{
      const s=window.sea;
      s.update(1);s.dispose();s.update(2);
      return !s.background&&!s.pending&&s.worker===null;
    }));
    assert.deepEqual(errors,[]);
  });
