import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4,PerspectiveCamera,Scene,Vector2,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {SeaGrid,segments} from '../src/water-mesh.js';
import {resolutionDefaults,waterTriangleCounts} from '../src/water-resolution.js';

const slide=.17;
function patches(grid){
  const a=grid.tiles.array;
  return Array.from({length:grid.geometry.instanceCount},(_,i)=>({x:a[4*i],z:a[4*i+1],pitch:a[4*i+2],range:a[4*i+3],size:a[4*i+2]*segments}));
}
// Distance that sizes a vertex, as in gridGLSL.
const distance=(g,eye,x,z)=>Math.min(eye.w*Math.hypot(x-eye.x,eye.y,z-eye.z),
  Math.max(0,Math.hypot(x-g.focus.x,z-g.focus.y)-g.focus.z)+g.focus.w);

test('The patches cover the whole sea once, out to a horizon beyond 20 km',()=>{
  // A lens of any length: too long a list has to coarsen, never to break off.
  for(const w of [1,.3,.1]){
    const g=new SeaGrid(401408),eye={x:4,y:2,z:-9,w};
    g.update(eye,{x:0,z:0,radius:8},1,new Vector2());
    const all=patches(g);
    const area=all.reduce((s,p)=>s+p.size**2,0),reach=Math.max(...all.map(p=>p.x+p.size));
    assert.ok(reach>20000);
    const span=reach-Math.min(...all.map(p=>p.x));
    assert.ok(Math.abs(area/span**2-1)<1e-6);
    g.dispose();
  }
});

test('Neighbours of different size meet on the same points, so the sea has no cracks',()=>{
  for(const [triangles,eye] of [[165888,{x:1,y:1.2,z:0,w:1}],[401408,{x:30,y:6,z:14,w:1}],[401408,{x:180,y:9,z:14,w:.2}],[2000000,{x:0,y:60,z:0,w:1}]]){
    const g=new SeaGrid(triangles);
    g.update(eye,{x:0,z:0,radius:8},1,new Vector2());
    const all=patches(g);
    // No point of a patch lies where the next size has started to slide.
    for(const p of all)for(const [dx,dz] of [[0,0],[1,0],[0,1],[1,1],[.5,0],[0,.5],[1,.5],[.5,1]]){
      const d=distance(g,eye,p.x+dx*p.size,p.z+dz*p.size);
      assert.ok(d<=2*p.range*(1-slide)+1e-3,`${d} in ${p.range}`);
    }
    // Across each shared edge the finer side has finished its slide.
    const starts=new Map();
    for(const q of all){const k=q.x.toFixed(2);if(!starts.has(k))starts.set(k,[]);starts.get(k).push(q)}
    for(const p of all)for(const q of starts.get((p.x+p.size).toFixed(2))??[]){
      if(q.size<p.size*1.5||p.z<q.z-1e-3||p.z+p.size>q.z+q.size+1e-3)continue;
      for(let i=0;i<=4;i++)assert.ok(distance(g,eye,p.x+p.size,p.z+p.size*i/4)>=p.range*.9999);
      assert.ok(Math.abs(q.size/p.size-2)<1e-6,'one step at a time');
    }
    g.dispose();
  }
});

test('Triangles go where the lens looks, and the hull keeps a fine surface',()=>{
  const g=new SeaGrid(401408),camera=new PerspectiveCamera(50,16/9,.05,1e5);
  camera.position.set(20,1.7,30);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const view=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const eye={x:20,y:1.7,z:30,w:1},hull={x:0,z:0,radius:8};
  g.update(eye,hull,1,new Vector2(),view);
  const seen=patches(g),count=seen.length*2*segments**2;
  g.update(eye,hull,1,new Vector2());
  assert.ok(count<.6*g.geometry.instanceCount*2*segments**2);
  assert.ok(count>120000&&count<650000,String(count));
  assert.ok(Math.min(...seen.map(p=>p.pitch))<.05);
  const under=patches(g).find(p=>p.x<=0&&p.x+p.size>0&&p.z<=0&&p.z+p.size>0);
  assert.ok(under.pitch<=.161,String(under.pitch));
  // Every water point in the picture is covered.
  const dir=new Vector3();
  for(let y=-.95;y<.9;y+=.13)for(let x=-.98;x<1;x+=.14){
    dir.set(x,y,.5).unproject(camera).sub(camera.position);
    if(dir.y>-1e-3*dir.length())continue;
    const t=-1.7/dir.y,px=20+dir.x*t,pz=30+dir.z*t;
    if(Math.max(Math.abs(px),Math.abs(pz))>15000)continue;
    assert.ok(seen.some(p=>px>=p.x-1e-3&&px<=p.x+p.size+1e-3&&pz>=p.z-1e-3&&pz<=p.z+p.size+1e-3),`${px} ${pz}`);
  }
  g.dispose();
});

test('A new triangle count replaces only the patch, never the waves, the cutout or the wake',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  const waves=sea.waves,mask=sea.cutout,wake=sea.interaction.height;
  for(const triangles of waterTriangleCounts){
    const previous=sea.water.geometry;
    let disposed=0;
    previous.addEventListener('dispose',()=>disposed++);
    const same=sea.profile.triangles===triangles;
    sea.setResolution({waterTriangles:triangles});
    assert.equal(disposed,same?0:1);
    assert.equal(sea.waves,waves);assert.equal(sea.cutout,mask);assert.equal(sea.interaction.height,wake);
    assert.equal(sea.seaGrid.triangles,triangles);
    assert.equal(sea.uniforms.gridFocus.value,sea.seaGrid.focus);
  }
  sea.draw(null,new Vector3(6012.4,0,-153.1));
  assert.deepEqual(sea.uniforms.anchor.value.toArray(),[6016,-160]);
});

test('New trials and resets use 256² wind waves independently of the hull grid and the optics',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  assert.equal(resolutionDefaults.spectralResolution,256);
  for(const waterResolution of ['standard','ultra','high']){
    sea.setResolution({...resolutionDefaults,waterResolution});
    assert.equal(sea.waves.size,256);
    assert.equal(sea.interaction.size,256);
  }
  // One transform serves all bands. The largest request decides.
  sea.setResolution({capillaryResolution:512});
  assert.equal(sea.waves.size,512);
  assert.equal(sea.sizes.swellResolution,256);
  assert.equal(sea.uniforms.seaWaves,sea.waves.uniforms.seaWaves);
});

test('A rejected grid change leaves rendering resources and explicit choices intact',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.setResolution({cutoutResolution:384});
  const before=[sea.waves,sea.cutout,sea.seaGrid,sea.interaction.size,JSON.stringify(sea.sizes)];
  const grow=sea.interaction.setSize;
  sea.interaction.setSize=()=>{throw Error('Out of memory')};
  assert.throws(()=>sea.setResolution({waterTriangles:1000000,cutoutResolution:640,wakeResolution:512}),/memory/);
  sea.interaction.setSize=grow;
  const after=[sea.waves,sea.cutout,sea.seaGrid,sea.interaction.size,JSON.stringify(sea.sizes)];
  for(const [i,v] of before.entries())assert.ok(after[i]===v,'part '+i);
  assert.equal(sea.conditions.cutoutResolution,384);
});
