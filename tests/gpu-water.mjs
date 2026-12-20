// Run after building with CHROME pointing to a Chromium executable.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {SpectralDetail} from '../src/spectral.js';
import {CrestHistory} from '../src/foam.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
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
      window.compare=({size,history,time,reference,settings})=>{
        const key=JSON.stringify([size,history]);
        if(window.key!==key){
          window.key=key;
          window.maps?.crests.dispose();
          window.maps?.dispose();
          window.maps=new GPUWaterMaps(r,size,history);
        }
        const m=window.maps;
        m.update(time,1,settings);
        if(!m.ready||r.getRenderTarget())throw Error('Missing GPU maps or leaked render target');
        const result=[];
        for(const [i,target] of [...m.output,m.history[0]].entries()){
          const side=i===3?history:Array.isArray(size)?size[i]:size;
          if(target.width!==side||target.height!==side)throw Error('Incorrect spectral dimensions');
          const bytes=new Uint8Array(side*side*4);
          r.readRenderTargetPixels(target,0,0,side,side,bytes);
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
  for(const [size,history] of [[128,128],[256,256],[[128,256,128],128],[[256,128,256],256]]){
    const cpu=new SpectralDetail(size),crests=new CrestHistory(history);
    for(const [time,normalSpeed] of [[0,1],[.15,1],[.37,1],[.37,1],[.37,0],[.5,1.8],[.04,1]]){
      const settings=size===128?{normalSpeed}:{normalSpeed,crestThreshold:.85,crestLife:4};
      cpu.update(time,1,settings);crests.update(cpu,time,settings);
      const reference=[...cpu.maps,crests.mask].map(m=>Buffer.from(m.image.data).toString('base64'));
      const errorsByMap=await page.evaluate(data=>window.compare(data),{size,history,time,reference,settings});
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
  const error=await page.evaluate(()=>document.querySelector('#scene').getContext('webgl2').getError());
  assert.equal(error,0);assert.deepEqual(errors,[]);
}finally{
  await browser.close();
}
