// CHROME=/path/to/chromium node tests/sea-appearance.mjs [Keel.html]
// KEEL_CAPTURE=/tmp/sea writes lossless colour frames for matched comparisons.
// Compare the local second differences (1/m) of both the resolved Gerstner
// profiles and the final heights on the same material rows. A separate range
// mask selects offshore pixels from the normally shaded and fogged image.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';

const html=process.argv[2]?pathToFileURL(process.argv[2]):new URL('../Keel.html',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:.8});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    const gl=WebGL2RenderingContext.prototype,source=gl.shaderSource,draw=gl.drawElements;
    const link=gl.linkProgram,arrays=gl.drawArrays,ocean=new WeakSet();
    gl.shaderSource=function(shader,code){
      if(code.includes('vec4 resolveSwell(')){
        code=code.replace('void main(){','uniform bool showRange;\nvoid main(){');
        const i=code.lastIndexOf('}');
        code=code.slice(0,i)+`
          if(showRange)gl_FragColor=(dist>=160.&&dist<310.)?vec4(1.,0.,1.,1.):
            (dist>=310.&&dist<680.)?vec4(0.,1.,0.,1.):vec4(0.,0.,0.,1.);
        `+code.slice(i);
      }
      return source.call(this,shader,code);
    };
    gl.linkProgram=function(program){
      if(this.getAttachedShaders(program).some(s=>this.getShaderSource(s).includes('uniform sampler2D responseMap'))){
        this.transformFeedbackVaryings(program,['materialXZ','resolvedSwell','world'],this.INTERLEAVED_ATTRIBS);
        ocean.add(program);
      }
      return link.call(this,program);
    };
    gl.drawArrays=function(...args){
      if(window.mask&&args[2]===3){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const loc=this.getUniformLocation(program,'airEnabled');
        if(loc&&this.getUniform(program,loc)){
          this.uniform1i(loc,0);
          try{return arrays.apply(this,args)}
          finally{this.uniform1i(loc,1)}
        }
      }
      return arrays.apply(this,args);
    };
    gl.drawElements=function(...args){
      if(this.canvas.id!=='scene'||args[0]!==this.TRIANGLES||args[1]<100000)return draw.apply(this,args);
      const program=this.getParameter(this.CURRENT_PROGRAM);
      if(!ocean.has(program))return draw.apply(this,args);
      this.uniform1i(this.getUniformLocation(program,'showRange'),window.mask?1:0);
      const result=draw.apply(this,args);
      if(!window.geometry)return result;
      // WebGL2 only allows non-indexed feedback. Replay the production
      // vertex buffer once, with its current uniforms and raster disabled.
      const loc=this.getAttribLocation(program,'position'),old=this.getParameter(this.ARRAY_BUFFER_BINDING);
      this.bindBuffer(this.ARRAY_BUFFER,this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING));
      const stride=this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_STRIDE)||
        4*this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_SIZE);
      const n=this.getBufferParameter(this.ARRAY_BUFFER,this.BUFFER_SIZE)/stride;
      this.bindBuffer(this.ARRAY_BUFFER,old);
      const target=this.TRANSFORM_FEEDBACK_BUFFER,buffer=this.createBuffer(),p=new Float32Array(9*n);
      this.bindBufferBase(target,0,buffer);
      this.bufferData(target,p.byteLength,this.STREAM_READ);
      this.enable(this.RASTERIZER_DISCARD);
      this.beginTransformFeedback(this.POINTS);
      this.drawArrays(this.POINTS,0,n);
      this.endTransformFeedback();
      this.disable(this.RASTERIZER_DISCARD);
      this.getBufferSubData(target,0,p);
      this.bindBufferBase(target,0,null);
      this.deleteBuffer(buffer);
      window.mesh={p,hull:this.getUniform(program,this.getUniformLocation(program,'hullZone'))};
      return result;
    };
  });
  await page.goto(html.href+'#atlantic');
  const results=await page.evaluate(save=>{
    const canvas=document.querySelector('#scene'),gl=canvas.getContext('webgl2');
    const click=sel=>document.querySelector(sel).click();
    function set(sel,v,event='change'){
      const input=document.querySelector(sel);
      input.value=v;input.dispatchEvent(new Event(event));
    }
    let time=1000;
    const tick=()=>window.trialFrame(time+=100);
    const quantile=(a,q)=>a[Math.floor((a.length-1)*q)];
    function peaks({p,hull},hs,channel){
      const samples=[[],[]];
      for(let j=9;j<p.length-9;j+=9){
        // Neighbours must be in the same row of the core or on the same
        // edge of a surrounding square. Ignore corners and row transitions.
        if(!((p[j]===p[j-9]&&p[j]===p[j+9])||(p[j+1]===p[j-8]&&p[j+1]===p[j+10])))continue;
        const x=p[j+6],z=p[j+8],r=Math.hypot(x-hull[0],z-hull[1]);
        if(r<8||r>100)continue;
        // Channel 5 omits decorative FFT ripples, wake and distant swell.
        // Channel 7 includes all geometry. Use displaced world spacing.
        const i=j+channel,h=p[i],left=h-p[i-9],right=h-p[i+9];
        if(h<hs*.14||left<=0||right<=0)continue;
        const dl=Math.hypot(x-p[j-3],z-p[j-1]),dr=Math.hypot(x-p[j+15],z-p[j+17]);
        samples[r<32?0:1].push(2*(left/dl+right/dr)/(dl+dr));
      }
      return samples.map(a=>{
        a.sort((x,y)=>x-y);
        return {peaks:a.length,p75:quantile(a,.75),p95:quantile(a,.95)};
      });
    }
    function offshore({p,hull}){
      let n=0,sum=0,lo=Infinity,hi=-Infinity;
      for(let j=0;j<p.length;j+=9){
        const r=Math.hypot(p[j+6]-hull[0],p[j+8]-hull[1]);
        if(r<200||r>1200)continue;
        const y=p[j+7];
        n++;sum+=y*y;lo=Math.min(lo,y);hi=Math.max(hi,y);
      }
      return {n,rms:Math.sqrt(sum/n),lo,hi};
    }
    function frame(shape,mask=false,geometry=true){
      click('[data-id="waves"]');set('#set-crestShape',shape,'input');click('#close');
      click('[data-id="light"]');set('#toneMap',mask?'off':'agx');click('#close');
      window.mask=mask;
      window.geometry=geometry;
      window.mesh=null;
      tick();
      const rgba=new Uint8Array(4*gl.drawingBufferWidth*gl.drawingBufferHeight);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      if(gl.getError()!==0)throw Error('WebGL readback failed');
      return rgba;
    }
    function run(name){
      click('[data-id="waves"]');
      if(name==='Head')click('#headSeas');
      else [...document.querySelectorAll('#editor .seg button')].find(b=>b.textContent===name).click();
      const hs=+document.querySelector('#set-wave').value;
      const shape=+document.querySelector('#set-crestShape').value;
      click('#close');
      frame(0);
      const original=peaks(window.mesh,hs,5);
      const rgb=frame(shape);
      const normal=peaks(window.mesh,hs,5),rendered=peaks(window.mesh,hs,7),far=offshore(window.mesh);
      const image=save?canvas.toDataURL():null;
      const mask=frame(shape,true,false),repeat=frame(shape,false,false);
      const bands=[[],[]];
      let unstable=0;
      for(let i=0;i<mask.length;i+=4){
        const b=mask[i]>248&&mask[i+1]<6&&mask[i+2]>248?bands[0]:
          mask[i+1]>248&&mask[i]<6&&mask[i+2]<6?bands[1]:null;
        if(!b)continue;
        b.push(.2126*rgb[i]+.7152*rgb[i+1]+.0722*rgb[i+2]);
        if(Math.max(Math.abs(repeat[i]-rgb[i]),Math.abs(repeat[i+1]-rgb[i+1]),
          Math.abs(repeat[i+2]-rgb[i+2]))>1)unstable++;
      }
      const light=bands.map(a=>{
        a.sort((x,y)=>x-y);
        return {pixels:a.length,p05:quantile(a,.05),p50:quantile(a,.5),p95:quantile(a,.95)};
      });
      return {name,hs,shape,original,normal,rendered,far,light,unstable,image};
    }
    // Keep the hull and camera still, looking across the same wave train.
    // Hold the 180° bearing from Head seas for all three conditions.
    tick();click('#play');click('#wakeView');click('#restart');
    click('#options');set('#antiAliasing','off');click('#close');
    return [run('Head'),run('Swell'),run('Storm')];
  },!!process.env.KEEL_CAPTURE);
  for(const {image,...result} of results){
    console.log(JSON.stringify(result));
    if(image)await writeFile(process.env.KEEL_CAPTURE+'-'+result.name+'.png',Buffer.from(image.split(',')[1],'base64'));
  }
  assert.deepEqual(errors,[]);
  // Rounded measurements from the same head-on wave bearing on Keel 19,
  // revision 3d81f65, using Chromium/SwiftShader. Allow loose tolerances
  // rather than checking pixel hashes or matching individual vertices.
  const baseline={
    Head: {curvature:[.927,.417],dark:[87,108],rms:1.781},
    Swell:{curvature:[.00882,.0100],dark:[98,106],rms:1.929},
    Storm:{curvature:[.446,.324],dark:[86,107],rms:2.535}
  };
  for(const {name,original,normal,far,light,unstable} of results){
    const ref=baseline[name];
    assert.equal(unstable,0);
    assert.ok(far.n>1000&&far.hi>0&&far.lo<0&&Number.isFinite(far.rms),'Lost distant geometry');
    assert.ok(Math.abs(far.rms/ref.rms-1)<.02,name+' altered offshore wave heights');
    for(const [i,b] of normal.entries()){
      assert.ok(b.peaks>10&&Number.isFinite(b.p95),'Insufficient crest samples');
      assert.ok(b.p95>original[i].p95,'Crests must be sharper with the default shape');
      assert.ok(b.p95>1.15*ref.curvature[i],name+' crests regressed in band '+i);
    }
    for(const [i,band] of light.entries()){
      assert.ok(band.pixels>100,'Missing offshore fragments');
      assert.ok(band.p05>ref.dark[i]+4,name+' dark tail returned in band '+i);
      assert.ok(band.p50<211&&band.p95-band.p05>34,name+' offshore contrast lost in band '+i);
    }
  }
}finally{await browser.close()}
