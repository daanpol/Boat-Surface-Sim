import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,extname} from 'node:path';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const json=file=>JSON.parse(read(file));
const {views,sha256}=json('models/photo-checks.json');
const photos=json('models/reference-photos.json');
const frames=json('tools/frames.json');
const byKey=new Map(photos.map(p=>[basename(p.src,extname(p.src)),p]));
for(const frame of frames)byKey.set(frame.key,frame);
const traces=json('tools/traces.json');
const controls=new Map(json('tools/views.json').map(v=>[v[1],v]));

test('Measured photo sets identify the exported boats and separate component checks',()=>{
  const boats=Object.keys(json('models/triangles.json')).sort();
  assert.deepEqual(Object.keys(sha256).sort(),boats);
  for(const id of boats){
    assert.equal(createHash('sha256').update(read('models/'+id+'.gz')).digest('hex'),sha256[id],id);
    const all=views.filter(v=>v.boat===id);
    assert.ok(all.length>=20,id);
    assert.ok(all.filter(v=>v.kind!=='Detail').length>=(id==='sport'?7:20),id);
    assert.ok(all.some(v=>v.kind==='Control'),id);
  }
  const sources=new Set();
  for(const v of views){
    const src=byKey.get(v.key);
    assert.equal(src?.boat,v.boat,v.key);
    const image=src.image||src.src+'#'+src.rect.join(',');
    assert.ok(!sources.has(image),v.key);
    sources.add(image);
    assert.ok(['Detail','Contour','Control'].includes(v.kind));
    if(v.kind==='Detail'){
      assert.ok(v.detail&&v.before===null);
    }else{
      assert.ok(!v.detail&&Number.isFinite(v.before));
      assert.ok(v.kind==='Contour'?v.key in traces:controls.has(v.key));
    }
  }
  assert.equal(new Set(views.map(v=>v.key)).size,views.length);
  assert.equal(views.filter(v=>v.kind==='Contour').length,Object.keys(traces).length);
  assert.equal(views.filter(v=>v.kind==='Control').length,controls.size);
});

test('Photo residuals preserve original aspect ratio and use the largest measured miss',()=>{
  const near=(a,b,id)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-6,id);
  for(const v of views){
    const k=v.key;
    const [w,h]=byKey.get(k).dimensions;
    assert.ok(v.span>0&&v.pose.length===7&&v.pose.every(Number.isFinite),k);
    assert.ok(v.points.length>=7,k);
    assert.equal(v.points.length,v.match.length,k);
    assert.equal(v.points.length,v.err.length,k);
    if(v.kind==='Control'){
      const [,,[width],span]=controls.get(k);
      near(v.span,500*span/width,k);
    }else{
      const dims=[0,1].map(axis=>v.points.map(p=>p[axis]));
      near(v.span,Math.max(...dims.map(a=>Math.max(...a)-Math.min(...a))),k);
    }
    const marks=v.kind==='Contour'?traces[k].slice(4).filter(s=>!s.startsWith('~')):null;
    if(marks)assert.equal(marks.length,v.points.length,k);
    v.points.forEach(([x,y],i)=>{
      if(marks){
        near(x,Number(marks[i].slice(0,3)),k);
        near(y,Number(marks[i].slice(3))*h/w*5/3,k);
      }
      assert.ok(x>=0&&x<=500&&y>=0&&y<=500*h/w,k);
      const [u,t]=v.match[i];
      near(100*Math.hypot(u-x,t-y)/v.span,v.err[i],k);
    });
    near(Math.max(...v.err),v.worst,k);
  }
});

test('The loft review preserves the original marks, spans and 35.2 baseline',()=>{
  const marked=views.map(v=>[v.key,v.boat,v.kind,v.span,v.points]);
  assert.equal(createHash('sha256').update(JSON.stringify(marked)).digest('hex'),
    '5370e71f054213c3b0e036d38c2289e3abbea40020eb1aff1d4794f554f25c55');
  const hulls=views.filter(v=>v.kind!=='Detail');
  assert.equal(hulls.length,206);
  assert.equal(hulls.filter(v=>v.v351<=1).length,124);
  assert.equal(hulls.filter(v=>v.initial<=1).length,74);
  assert.equal(hulls.filter(v=>v.before<=1).length,159);
  // Keep the new photo results under test alongside the geometric loft checks.
  const minimumPasses={aquarama:6,unlimited:14,warpath:18,f1:12,cat:9,b24:3,aster:7,offshore:7,pwc:4,sport:2};
  assert.ok(hulls.flatMap(v=>v.err).filter(e=>e<=1).length>=2232);
  for(const v of hulls){
    assert.match(v.priorOutline,/^M[0-9 ,MZ]+Z$/,v.key);
    if(v.v351<=1)assert.ok(v.before<=1,v.key);
  }
  for(const id of Object.keys(sha256)){
    const list=hulls.filter(v=>v.boat===id);
    assert.ok(list.filter(v=>v.worst<=1).length>=minimumPasses[id],id);
    assert.ok(list.some(v=>v.v351>1&&v.before<=1),id);
    if(id==='warpath'||id==='unlimited')assert.ok(list.every(v=>v.before<=1),id);
  }
});
