import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {ShaderLib} from 'three';
import {fleetGeometry} from '../src/fleet-geometry.js';
import {Film,filmDefaults,filmStocks,checkFilm} from '../src/film.js';
import {finishes,finishDefaults,checkFinishes} from '../src/finish-settings.js';
import {yardMaterial,setFinish} from '../src/marine-finish.js';
import {matches} from '../src/settings-dock.js';

test('Contact data matches every Blender mesh, including split edges and skipped glass',()=>{
  const read=file=>readFileSync(new URL('../models/'+file,import.meta.url));
  const atlas=gunzipSync(read('contact-ao.gz')),first=atlas.readUInt32LE(0)+4;
  const manifest=JSON.parse(atlas.toString('utf8',4,first));
  assert.deepEqual(Object.keys(manifest),Object.keys(JSON.parse(read('triangles.json'))).sort());
  let end=first;
  for(const [id,{offset,count,sha256}] of Object.entries(manifest)){
    const payload=read(id+'.gz');
    assert.equal(createHash('sha256').update(payload).digest('hex'),sha256,id+' needs node tools/bake-ao.mjs');
    const {parts,vertices,info}=fleetGeometry(payload);
    assert.equal(vertices,count);
    assert.equal(offset+first,end);
    const bytes=atlas.subarray(end,end+count);end+=count;
    assert.ok(bytes.some(x=>x>96)&&bytes.some(x=>x===0),id);
    for(const {start,n,key} of parts){
      assert.ok(Object.hasOwn(finishes,info.materials[key][0]),key);
      if(key.startsWith('face_')||key==='glass'||key==='dialGlass')
        assert.ok(bytes.subarray(start,start+n).every(x=>!x),key);
    }
  }
  assert.equal(end,atlas.length);
});

test('Finish controls preserve base roughness and use independent per-material uniforms',()=>{
  const build=(surface,contact=true)=>{
    const mat=yardMaterial(0x71442b,.24,.14,{surface,contact});
    const shader={...ShaderLib.physical,uniforms:{}};
    mat.onBeforeCompile(shader);
    return {mat,shader};
  };
  const wood=build('mahogany'),metal=build('chrome'),hide=build('leather');
  const env={finishes:{mahogany:{clearcoat:0,roughness:.27,detail:.45}},ao:1,contactAO:1},rough=wood.mat.roughness;
  for(const {mat} of [wood,metal,hide])setFinish(mat,env);
  setFinish(wood.mat,env);
  assert.equal(wood.mat.roughness,rough+.27);
  assert.equal(wood.mat.clearcoat,0);
  assert.equal(wood.shader.uniforms.yardDetail.value,.45);
  assert.equal(metal.shader.uniforms.yardDetail.value,1);
  assert.ok(wood.shader.uniforms.yardContactGain.value>0);
  assert.equal(metal.mat.metalness,1);
  assert.ok(hide.mat.sheen>0);
  setFinish(wood.mat,{ao:0});
  assert.equal(wood.shader.uniforms.yardContactGain.value,0);
  assert.equal(wood.mat.roughness,rough);
  assert.ok(wood.mat.clearcoat>.8);
  assert.equal(build('teak',false).mat.vertexColors,false);
});

test('Validate project finish and film parameters, including malformed overrides',()=>{
  for(const id of Object.keys(finishes))checkFinishes({[id]:finishDefaults(id)});
  for(const profiles of [null,[],{paint:{detail:3}},{chrome:{shine:1}},{glass:{metalness:NaN}},{constructor:{}}])
    assert.throws(()=>checkFinishes(profiles));
  for(const [film] of filmStocks)checkFilm({...filmDefaults,film});
  for(const malformed of [{film:'no'},{grain:2},{vignette:null},{halation:-1},{filmMix:'1'}])
    assert.throws(()=>checkFilm({...filmDefaults,...malformed}));
  for(const [word,id] of [['pbr','#finish'],['film simulation','#film'],['ambient occlusion','#set-gi']])
    assert.equal(matches(word)[0][2],id);
});

test('Film has a stable clock, restores render targets, and skips work at zero and in inspection',()=>{
  const film=new Film(),size={x:111,y:85},state={time:2.5,filmSettings:{...filmDefaults,film:'negative'}};
  const previous={};let current=previous,draws=0;
  const renderer={getRenderTarget:()=>current,setRenderTarget:t=>current=t,render:()=>draws++};
  film.prepare(renderer,{},size,state,1);
  assert.equal(current,previous);
  assert.equal(draws,3);
  assert.equal(film.uniforms.grainFrame.value,60);
  assert.equal(film.a.width,28);
  assert.equal(film.a.height,22);
  film.prepare(renderer,{},size,{...state,inspect:true},1);
  assert.equal(film.uniforms.stock.value,0);
  assert.equal(film.uniforms.scatteredLight.value,null);
  for(const override of [{film:'off'},{filmMix:0},{halation:0}]){
    film.prepare(renderer,{},size,{...state,filmSettings:{...state.filmSettings,...override}},1);
    assert.equal(draws,3);
  }
  film.dispose();
});
