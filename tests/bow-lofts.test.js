import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const read=file=>readFileSync(new URL('../models/'+file,import.meta.url));
const lines=JSON.parse(read('bow-lines.json'));

// The section samples are taken before the aft fit is applied. Look for each
// one on both sides of the actual game mesh, including the complete stem.
function hullVertices(id){
  const bytes=gunzipSync(read(id+'.gz'));
  let p=4+bytes.readUInt32LE(0);
  const meta=JSON.parse(bytes.toString('utf8',4,p));
  const points=[];
  for(const [rig,,n,k] of meta.parts){
    if(rig==='Hull'){
      for(let j=p;j<p+12*n;j+=12){
        points.push([bytes.readFloatLE(j),bytes.readFloatLE(j+4),bytes.readFloatLE(j+8)]);
      }
    }
    p+=18*n+(n>65535?4:2)*k;
  }
  return points;
}

test('Both sides of every exported bow follow the original loft through midships',()=>{
  assert.deepEqual(Object.keys(lines).sort(),Object.keys(JSON.parse(read('triangles.json'))).sort());
  for(const [id,curves] of Object.entries(lines)){
    const hull=hullVertices(id);
    for(const [name,pts] of Object.entries(curves)){
      assert.ok(pts.length>=20,id);
      for(const [x,y,z] of pts){
        for(const s of [-1,1]){
          assert.ok(hull.some(([a,b,c])=>Math.abs(c-z)<.000003&&Math.abs(a-s*x)<.000003&&Math.abs(b-y)<.000003),
            id+' '+name+' changed at '+[s*x,y,z]);
        }
      }
    }
  }
});

// Reject additional peaks or troughs, and alternating curvature even when
// the line has no visible local maximum. A jet ski's rub strip intentionally
// levels out at the footwell. The U-11's pad break follows the fair run.
function checkCurve(pts,axis,limit,label){
  const angles=[];
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i];
    assert.ok(b[2]>a[2],label+' doubled back');
    angles.push(Math.atan2(b[axis]-a[axis],b[2]-a[2]));
  }
  const significant=angles.filter(x=>Math.abs(x)>.001);
  const reversals=significant.slice(1).filter((x,i)=>x*significant[i]<0);
  assert.ok(reversals.length<=1,label+' has repeated peaks or dips');
  const turn=angles.slice(1).reduce((sum,x,i)=>sum+Math.abs(x-angles[i]),0);
  const extra=(turn-Math.abs(angles.at(-1)-angles[0]))*180/Math.PI;
  assert.ok(extra<limit,label+' has '+extra.toFixed(2)+' degrees of excess turning');
}

test('Bow plan, sheer and keel have no repeated waves',()=>{
  for(const [id,{sheer,bottom}] of Object.entries(lines)){
    checkCurve(sheer,0,id==='b24'?4:1,id+' plan');
    checkCurve(sheer,1,id==='pwc'?14:2,id+' sheer');
    checkCurve(bottom,1,id==='sport'?4:1,id+' running surface');
  }
});
