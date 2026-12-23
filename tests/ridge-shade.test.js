import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {RidgeShade,ridgeCeiling,ridgeField} from '../src/world/ridge-shade.js';

const run=job=>{let s;do s=job.next();while(!s.done);return s.value};
const sunFrom=(azimuth,elevation)=>{
  const a=azimuth*Math.PI/180,e=elevation*Math.PI/180;
  return new Vector3(Math.sin(a)*Math.cos(e),Math.sin(e),-Math.cos(a)*Math.cos(e));
};
// A north-south ridge of 1,000 m near the west side of a flat valley.
const cols=240,rows=60,cell=40,ridge=60;
const heights=new Float32Array(cols*rows);
for(let r=0;r<rows;r++)for(let c=0;c<cols;c++)heights[r*cols+c]=Math.max(0,1000-35*Math.abs(c-ridge));
const field={heights,cols,rows,cell,x:0,z:0};
const at=(map,x)=>map[30*cols+Math.round(x/cell-.5)];

test('shade falls from the ridge with the slope of the light',()=>{
  const elevation=10,{ceiling,blur}=run(ridgeCeiling(field,sunFrom(270,elevation)));
  const top=(ridge+.5)*cell,fall=Math.tan(elevation*Math.PI/180);
  for(const d of [1400,2600,4600]){
    const want=1000-d*fall;
    assert.ok(Math.abs(at(ceiling,top+d)-want)<25,`${d} m behind the ridge: ${at(ceiling,top+d)} instead of ${want}`);
  }
  assert.ok(at(ceiling,top+6400)<0,'the far end of the valley is in the sun');
  assert.ok(at(blur,top+5000)>2.2*at(blur,top+1800),'a far edge is softer than a near one');
});

test('the side of the ridge that faces the sun is not in its own shade',()=>{
  const {ceiling}=run(ridgeCeiling(field,sunFrom(90,12)));
  const x=(ridge+.5)*cell+6*cell;
  assert.ok(at(ceiling,x)<at(heights,x)+1);
  assert.ok(at(ceiling,(ridge+.5)*cell-1400)>650,'and the other side is');
});

test('keeps its map until the sun has moved, and tells who sees the sun',()=>{
  const shade=new RidgeShade(field),sun=sunFrom(270,10);
  assert.equal(shade.update(sun),true,'the first map is complete at once');
  assert.equal(shade.update(sunFrom(270.1,10)),false);
  assert.equal(shade.version,1);
  const x=(ridge+.5)*cell+2000,z=1200;
  assert.equal(shade.sunAt(x,300,z),0);
  assert.equal(shade.sunAt(x,800,z),1);
  const lower=sunFrom(270,4);
  for(let i=0;i<4000&&shade.version<2;i++)shade.update(lower,0);
  assert.equal(shade.version,2,'a new sun gives a new map after some frames');
  assert.equal(shade.sunAt(x,800,z),0);
});

test('reads the tiles of a place, the finest one last',()=>{
  const flat=h=>new Float32Array(25).fill(h);
  const field=ridgeField([{x:0,z:0,size:100,h:flat(20)},{x:-200,z:-200,size:400,h:flat(7)}],5,{x:-300,z:-300,cols:12,rows:12,cell:50});
  const at=(x,z)=>field.heights[Math.floor((z+300)/50)*12+Math.floor((x+300)/50)];
  assert.equal(at(60,60),20);
  assert.equal(at(-150,60),7);
  assert.equal(at(-280,60),0,'no tile, no hill');
});
