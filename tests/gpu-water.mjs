// Run after building with CHROME pointing to a Chromium executable.
// Set KEEL_ANGLE=vulkan to require an actual hardware Vulkan run.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {SpectralDetail} from '../src/spectral.js';
import {CrestHistory} from '../src/foam.js';

const vulkan=process.env.KEEL_ANGLE==='vulkan';
const args=vulkan?['--use-gl=angle','--use-angle=vulkan']:[];
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args});
try{
  const page=await browser.newPage({viewport:{width:980,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  const {outputFiles}=await build({bundle:true,write:false,stdin:{resolveDir:process.cwd(),
    contents:`import {WebGLRenderer} from 'three';
      import {GPUWaterMaps,graphicsDevice} from './src/gpu-water.js';
      const r=new WebGLRenderer();
      window.device=graphicsDevice(r);
      window.compare=({size,time,reference})=>{
        if(window.maps?.size!==size){
          window.maps?.crests.dispose();
          window.maps?.dispose();
          window.maps=new GPUWaterMaps(r,size);
        }
        const m=window.maps;
        m.update(time);
        if(!m.ready||r.getRenderTarget())throw Error('Missing GPU maps or leaked render target');
        const result=[];
        for(const [i,target] of [...m.output,m.history[0]].entries()){
          const bytes=new Uint8Array(size*size*4);
          r.readRenderTargetPixels(target,0,0,size,size,bytes);
          const expected=atob(reference[i]);
          let max=0,sum=0,n=0;
          for(let j=0;j<bytes.length;j++){
            if(i===3&&j%4>=2)continue;
            const diff=Math.abs(bytes[j]-expected.charCodeAt(j));
            sum+=diff;n++;max=Math.max(max,diff);
          }
          result.push([max,sum/n]);
        }
        if(r.getContext().getError())throw Error('WebGL map error');
        return result;
      }`}});
  await page.addScriptTag({content:outputFiles[0].text});
  const device=await page.evaluate(()=>window.device);
  console.log(device);
  if(vulkan)assert.ok(device.hardware&&device.name.includes('Vulkan'));
  for(const size of [128,256]){
    const cpu=new SpectralDetail(size),crests=new CrestHistory(size);
    for(const time of [0,.15,.37,.37,.04]){
      cpu.update(time);crests.update(cpu,time);
      const reference=[...cpu.maps,crests.mask].map(m=>Buffer.from(m.image.data).toString('base64'));
      const errorsByMap=await page.evaluate(data=>window.compare(data),{size,time,reference});
      console.log(size,time,errorsByMap.map(([max,avg])=>max+'/'+avg.toFixed(5)).join(' '));
      for(const [i,[max,mean]] of errorsByMap.entries()){
        assert.ok(i===3?max<=11&&mean<.2:max<=2&&mean<.02,'GPU and CPU map mismatch');
      }
    }
    cpu.dispose();crests.dispose();
  }
  assert.deepEqual(errors,[]);
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await page.locator('#options').click();
  const status=await page.locator('#waterBackend').innerText();
  console.log(status);
  if(vulkan)assert.match(status,/Vulkan.*GPU wave maps/);
  const error=await page.evaluate(()=>document.querySelector('#scene').getContext('webgl2').getError());
  assert.equal(error,0);assert.deepEqual(errors,[]);
}finally{
  await browser.close();
}
