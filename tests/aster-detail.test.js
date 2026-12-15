import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Raycaster,Vector3} from 'three';
import {makeHull,makeVessel} from '../src/vessel.js';

test('Aster visual trim keeps the sealed hull, cockpit sight lines and ray budget',()=>{
  const boat=makeVessel();
  assert.deepEqual(boat.triangles,makeHull());
  assert.deepEqual(boat.cg,[0,.86,1.425]);
  assert.equal(boat.mass,8500);
  let faces=0;
  const a=new Vector3(),u=new Vector3(),v=new Vector3();
  boat.group.traverse(g=>{
    if(!g.isMesh)return;
    const {index,attributes:{position:p,normal:n}}=g.geometry;
    const count=index?.count??p.count;
    assert.ok(p.array.every(Number.isFinite)&&n.array.every(Number.isFinite));
    if(g.castShadow)faces+=count/3;
    for(let i=0;i<count;i+=3){
      a.fromBufferAttribute(p,index?.getX(i)??i);
      u.fromBufferAttribute(p,index?.getX(i+1)??i+1).sub(a);
      v.fromBufferAttribute(p,index?.getX(i+2)??i+2).sub(a);
      assert.ok(u.cross(v).lengthSq()>1e-20,'Degenerate trim at '+a.toArray());
    }
  });
  assert.ok(faces<150000&&faces>0);
  boat.group.updateMatrixWorld(true);
  const eye=new Vector3(.17*boat.beam,1.30*boat.height,.06*boat.length);
  for(const yaw of [-30,-20,-10,0,10,20,30])for(const pitch of [0,-5]){
    const ray=new Vector3(Math.tan(yaw*Math.PI/180),Math.tan(pitch*Math.PI/180),-1).normalize();
    const camera=new Raycaster(eye,ray,.05,pitch?3.25:boat.length);
    const hit=camera.intersectObject(boat.group,true).find(({object})=>
      !object.material.transparent||object.material.opacity>.65);
    assert.ok(!hit,'Obstruction at '+yaw+'°, '+pitch+'°');
  }
});

test('Aster speed and heading refresh independently, pause cleanly and return to the reset frame',()=>{
  const boat=makeVessel();
  const panel=name=>boat.group.getObjectByName('Aster · '+name).material.emissiveMap;
  const speed=panel('Speed'),heading=panel('Heading');
  const body={v:new Vector3(),q:new Quaternion()};
  const first=speed.image.data.slice(),north=heading.image.data.slice();
  const vs=speed.version,vh=heading.version;
  body.v.y=7;boat.updateInstruments(body);
  assert.equal(speed.version,vs,'Vertical speed does not count towards knots');
  assert.equal(heading.version,vh);
  body.v.set(0,0,-12.1);boat.updateInstruments(body);
  assert.notDeepEqual(speed.image.data,first);
  assert.equal(heading.version,vh);
  const speedVersion=speed.version;
  body.q.setFromAxisAngle(new Vector3(0,1,0),-Math.PI/2);
  boat.updateInstruments(body);
  assert.notDeepEqual(heading.image.data,north);
  assert.equal(speed.version,speedVersion);
  const card=boat.group.getObjectByName('Aster · Compass');
  assert.ok(Math.abs(card.rotation.y-Math.PI/2)<1e-8);
  const headingVersion=heading.version;
  boat.updateInstruments(body);
  assert.equal(speed.version,speedVersion);
  assert.equal(heading.version,headingVersion);
  body.v.set(0,0,0);body.q.identity();boat.updateInstruments(body);
  assert.deepEqual(speed.image.data,first);
  assert.deepEqual(heading.image.data,north);
});
