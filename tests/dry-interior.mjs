// Run against the built standalone file. Probe actual production shaders with
// the same geometry twice, forcing every world point inside or beyond a cabin.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:1180,height:760},deviceScaleFactor:.35});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.frameTest=fn;return 0;
      }
      return request(fn);
    };
    window.probes=[];
    const proto=WebGL2RenderingContext.prototype;
    for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
      const draw=proto[name];
      proto[name]=function(...args){
        if(!window.checkInterior)return draw.apply(this,args);
        const gl=this,p=gl.getParameter(gl.CURRENT_PROGRAM);
        const loc=key=>gl.getUniformLocation(p,key);
        const kind=loc('sprayDepth')?'spray':loc('sprayRect')&&loc('hullMask')?'sea':
          loc('sprayDensity')&&loc('tailDensity')?'volume':null;
        if(!kind)return draw.apply(this,args);
        const transform=loc('worldToDry'),count=loc('dryCount');
        if(!transform||!count||gl.getUniform(p,count)<2)throw Error('Missing cabin on '+kind);
        if(kind==='volume'){window.volumeBound=true;return draw.apply(this,args)}
        const saved=gl.getUniform(p,transform),row=gl.getUniform(p,loc('dryRows[1]'));
        const depth=gl.getParameter(gl.DEPTH_WRITEMASK),colour=gl.getParameter(gl.COLOR_WRITEMASK);
        gl.colorMask(false,false,false,false);gl.depthMask(false);
        const check=x=>{
          const query=gl.createQuery();
          gl.uniformMatrix4fv(transform,false,[0,0,0,0,0,0,0,0,0,0,0,0,x,(row[2]+row[3])/2,row[0],1]);
          gl.beginQuery(gl.ANY_SAMPLES_PASSED,query);
          draw.apply(gl,args);
          gl.endQuery(gl.ANY_SAMPLES_PASSED);
          return query;
        };
        window.probes.push({gl,kind,inside:check(0),outside:check(20)});
        gl.uniformMatrix4fv(transform,false,saved);
        gl.colorMask(...colour);gl.depthMask(depth);
        return draw.apply(gl,args);
      };
    }
  });
  await page.goto(new URL('../Keel.html#spray',import.meta.url).href);
  await page.evaluate(()=>{
    frameTest(1000);
    window.checkInterior=true;
    frameTest(1100);
    window.checkInterior=false;
  });
  await page.waitForFunction(()=>probes.every(({gl,outside})=>
    gl.getQueryParameter(outside,gl.QUERY_RESULT_AVAILABLE)),null,{timeout:90000});
  const report=await page.evaluate(()=>({
    volume:!!window.volumeBound,
    draws:probes.map(({gl,kind,inside,outside})=>({
      kind,inside:gl.getQueryParameter(inside,gl.QUERY_RESULT),
      outside:gl.getQueryParameter(outside,gl.QUERY_RESULT)
    }))
  }));
  assert.deepEqual(errors,[]);
  assert.ok(report.volume,'missing volume pass');
  for(const kind of ['sea','spray']){
    const draws=report.draws.filter(d=>d.kind===kind);
    const visible=draws.filter(d=>d.outside).length;
    assert.ok(visible>0,kind+' missing outside the hull');
    assert.ok(draws.every(d=>!d.inside),kind+' visible inside the hull');
    console.log(kind,visible,'visible draws outside, none inside');
  }
}finally{await browser.close()}
