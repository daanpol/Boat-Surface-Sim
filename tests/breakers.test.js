import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {Spindrift} from '../src/spindrift.js';

const windSea={wave:1.65,period:5.2,wind:12,choppiness:.67,direction:146,
  steepness:.72,crestShape:1,swell:1};
function setup(t){
  const scene=new Scene(),sea=new Ocean(scene),spray=new Spindrift(scene);
  t.after(()=>{spray.dispose();sea.dispose()});
  const camera=new PerspectiveCamera(48,1.8,.04,13000);
  camera.position.set(0,4,14);camera.lookAt(0,0,-12);camera.updateMatrixWorld();
  const b=sea.breakers;
  sea.set(windSea);sea.draw(camera,new Vector3());
  function at(time){
    sea.time=time;b.update(sea,camera);
    return b.events.find(e=>e.id===-102266220);
  }
  const initial=at(2);
  assert.ok(initial?.meshStart>=0,'A ridge in the Wind sea launch must be visible');
  const middle=phase=>at(2+initial.duration*(phase+.039*Math.sin(17*initial.seed)-initial.elapsed));
  return {sea,camera,b,at,middle,spray};
}

test('A crest turns past vertical, touches down along its width and leaves foam and airborne spray',t=>{
  const {sea,b,middle,camera,spray}=setup(t);
  const position=b.mesh.geometry.attributes.position;
  function profile(phase){
    const e=middle(phase);
    const start=e.meshStart+12*36+6;
    const lip=Array.from({length:11},(_,i)=>new Vector3().fromBufferAttribute(position,start+i));
    const forward=lip.map(p=>p.x*e.dx+p.z*e.dz);
    const sites=b.sites.filter(p=>p.group===e.id);
    return {lip,forward,sites};
  }
  const early=profile(.54);
  assert.ok(early.forward.every((d,i)=>!i||d>early.forward[i-1]));
  const {forward,lip,sites}=profile(.91);
  assert.ok(Math.max(...forward)-forward.at(-1)>.055,'the upper surface must overhang the returning lip');
  const tip=lip.at(-1);
  assert.ok(lip[0].y-tip.y>.24);
  assert.ok(tip.y-sea.sample(tip.x,tip.z,{}).h>.035,'the lip has room to fall');
  const source=sites.find(p=>p.index===4);
  assert.equal(source.impact,false);
  assert.ok(tip.distanceTo(source)<1e-5,'spray must leave the tip of the actual sheet');
  const crash=profile(1.09);
  const impact=crash.sites.find(p=>p.index===4&&p.impact);
  assert.ok(impact&&crash.sites.some(p=>!p.impact),'the front must peel across the ridge');
  assert.equal(impact.y,sea.sample(impact.x,impact.z,{}).h);
  assert.ok(b.foam.active.has(impact.id)&&b.foam.field.some(v=>v>0));
  spray.update(sea,camera,sea.conditions,720);
  assert.ok(spray.breakingCount>0);
  middle(1.55);
  assert.ok(b.foam.samples.some(p=>p.id===impact.id));
});

test('Breaker geometry is reproducible after cuts and seeking, independent of wind bearing and display rate',t=>{
  const {sea,b,camera,at}=setup(t);
  const geometry=b.mesh.geometry;
  function vertices(){
    const e=at(2.16);
    const start=e.meshStart*3;
    const xyz=geometry.attributes.position.array.slice(start,start+900*3);
    assert.ok(xyz.length===2700&&xyz.every(Number.isFinite));
    return xyz;
  }
  const expected=vertices();
  camera.position.x=550;at(6);
  b.reset();camera.position.x=0;sea.set({windDirection:290});
  at(1.79);at(1.91);
  assert.deepEqual(vertices(),expected);
  sea.set({breaking:2});
  assert.notDeepEqual(vertices(),expected);
  sea.set({breaking:1});
  assert.deepEqual(vertices(),expected);
});

test('Breaking is bounded and visual only. Inspection, calm seas and external water suppress the sheet',t=>{
  const {sea,b,at}=setup(t);
  const sample=()=>sea.sample(6,-6,{});
  const before=sample();
  assert.ok(b.count>0);
  const off=()=>{
    at(2);
    assert.equal(b.count,0);
    assert.equal(b.mesh.visible,false);
    assert.equal(b.mesh.geometry.drawRange.count,0);
    assert.equal(b.sites.length,0);
    assert.equal(b.foam.rect.z,0);
  };
  sea.set({breaking:0});off();
  assert.deepEqual(sample(),before);
  sea.set({breaking:1,xray:true});off();
  sea.set({xray:false});sea.uniforms.eyeDepth.value=1;off();
  sea.uniforms.eyeDepth.value=0;
  sea.setGrid({size:4,x:0,z:0,span:36,data:new Float32Array(16)});off();
  sea.setGrid(null);
  sea.set({wave:.16,wind:2,period:5.2,choppiness:.4});off();
  sea.set({wave:0});off();
  sea.set({...windSea,wave:4.5,period:9,choppiness:.9,wind:23,breaking:2});
  at(4.5);
  const {drawRange,index}=b.mesh.geometry;
  assert.ok(drawRange.count>0&&drawRange.count<=index.count);
  assert.equal(new Set(b.events.map(e=>e.id)).size,b.events.length);
});
