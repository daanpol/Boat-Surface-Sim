import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,PerspectiveCamera,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {reference} from './crest-reference.js';
import {waterTriangleCounts} from '../src/water-resolution.js';

// The centre row continues through the midpoint of each outer edge.
function axisIndices(pos){
  const row=[];
  for(let i=0;i<pos.count;i++)if(pos.getZ(i)===0&&pos.getX(i)>=0)row.push(i);
  return row;
}

test('The mesh follows the eye and leaves physics, X-ray and external grids alone',t=>{
  const sea=new Ocean(new Scene()),camera=new PerspectiveCamera(),hull=new Vector3();
  t.after(()=>sea.dispose());
  camera.position.set(82,3,-47);
  sea.set({swell:1});
  const reference=sea.sample(1,2,{});
  // Finest mesh within a few metres of a point, from the drawn patches.
  const finest=(x,z)=>{
    const a=sea.seaGrid.tiles.array,{x:ax,y:az}=sea.uniforms.anchor.value;
    let best=Infinity;
    for(let i=0;i<sea.water.geometry.instanceCount;i++){
      const [px,pz,pitch]=a.slice(4*i,4*i+3),size=16*pitch;
      if(x-ax>=px-2&&x-ax<=px+size+2&&z-az>=pz-2&&z-az<=pz+size+2)best=Math.min(best,pitch);
    }
    return best;
  };
  for(const waterTriangles of waterTriangleCounts){
    sea.setResolution({waterTriangles});
    sea.draw(null,hull);
    const away=finest(82,-47);
    camera.lookAt(0,0,0);camera.updateMatrixWorld();
    sea.draw(camera,hull);
    // About seven pixels at most beside a hull 94 m away. A long lens wants more.
    const wide=finest(0,0);
    assert.ok(wide<=.65,`${waterTriangles} ${wide}`);
    camera.fov=8;camera.updateProjectionMatrix();sea.draw(camera,hull);
    assert.ok(finest(0,0)<=Math.max(.081,wide/2),`${waterTriangles} ${finest(0,0)}`);
    camera.fov=50;camera.updateProjectionMatrix();
    // Back over the eye itself, looking down.
    camera.position.y=30;camera.lookAt(82,0,-47.1);camera.updateMatrixWorld();sea.draw(camera,hull);
    assert.ok(finest(82,-47)<=away);
    camera.position.y=3;
    assert.deepEqual(sea.sample(1,2,{}),reference);
  }
});

// Read back a cross-section of the production vertex program, before
// rasterisation. No shadows, visual detail or external height feeds.
