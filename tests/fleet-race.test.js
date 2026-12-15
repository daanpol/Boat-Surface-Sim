import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {makeRace} from '../src/fleet-race.js';
import {Hydro} from '../src/hydro.js';
import {WaterCutout} from '../src/cutout.js';
import {levelProperties} from '../src/mass-ui.js';

function setup(t,id){
  const {boat}=makeRace(id);
  const body=new Hydro(boat.triangles,boat);
  t.after(()=>boat.group.traverse(obj=>{
    obj.geometry?.dispose();
    obj.material?.dispose();
  }));
  return {boat,body};
}

test('Fork caps, bridge bulkheads and transoms close the pressure shell with opposite edge pairs',t=>{
  for(const id of ['unlimited','f1','cat','pwc']){
    const {boat,body}=setup(t,id);
    assert.equal(body.faces.length,boat.triangles.length/9,id+' has a collapsed face');
    const vertex=new Map(body.vertices.map((v,i)=>[v,i]));
    const edges=new Set();
    for(const {a,b,c} of body.faces){
      for(const [p,q] of [[a,b],[b,c],[c,a]]){
        const index=vertex.get(p)*vertex.size+vertex.get(q);
        assert.ok(!edges.has(index),id+' has a duplicate directed edge');
        edges.add(index);
      }
    }
    for(const index of edges){
      const reverse=(index%vertex.size)*vertex.size+Math.floor(index/vertex.size);
      assert.ok(edges.has(reverse),id+' has an open edge');
    }
    assert.equal(vertex.size-edges.size/2+body.faces.length,2,id+' should form one closed surface');
    assert.ok(body.capacity>boat.mass/body.rho);
    assert.ok(Math.abs(body.stats.buoyancy/9.80665-boat.mass)<.0001);
  }
});

test('The pressure shells leave water in the tunnels on every heading',t=>{
  const cut=new WaterCutout(512);
  t.after(()=>cut.dispose());
  const up=new Vector3(0,1,0);
  for(const id of ['unlimited','f1','cat','pwc']){
    const {boat,body}=setup(t,id);
    const wp=levelProperties(boat.triangles,body.designDraft);
    for(const yaw of [0,.47,Math.PI/2,2.4]){
      body.pos.set(-73.6,body.pos.y,158.7);
      body.q.setFromAxisAngle(up,yaw);
      body.inspect();
      cut.update(body,boat);
      assert.ok(cut.rect.z>0,id+' missing waterline');
      const area=cut.pixels.reduce((sum,c)=>sum+c,0)/(255*cut.pixels.length*cut.rect.z**2);
      assert.ok(Math.abs(area/wp.area-1)<.008,id+' waterplane coverage');
      const inside=(x,z)=>{
        const p=new Vector3(x*boat.beam,0,z).sub(body.cg).applyQuaternion(body.q).add(body.pos);
        const u=Math.floor(cut.size*(.5+(p.x-cut.rect.x)*cut.rect.z));
        const v=Math.floor(cut.size*(.5+(p.z-cut.rect.y)*cut.rect.z));
        return cut.pixels[u+v*cut.size]>165;
      };
      // The hydroplane has a central runner flanked by two tunnels.
      // Both catamarans instead have one continuous open centre, while
      // the personal watercraft is a single V-shaped displacement body.
      const station=id==='unlimited'?-1.25:0;
      assert.equal(inside(0,station),id==='unlimited'||id==='pwc',id);
      for(const sign of [-1,1]){
        assert.equal(inside(sign*.16,station),id==='pwc',id);
        assert.ok(inside(sign*.372,station),id+' missing sponson or chine');
        assert.ok(!inside(sign*.52,station),id+' extends outside its beam');
      }
    }
  }
});
