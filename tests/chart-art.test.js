import test from 'node:test';
import assert from 'node:assert/strict';
import {rings,chartModel,sheet,outline} from '../src/ui/chart-art.js';
import {adventures} from '../src/courses.js';

test('rings close around islands and keep lagoons apart',()=>{
  const map=['.......','.###...','.#.#.#.','.###...','.......'];
  const r=rings((i,j)=>map[j][i]==='#'?1:0,7,5,.5);
  assert.equal(r.length,3,'an island, its lagoon and a rock');
  const area=q=>Math.abs(q.reduce((s,[x,y],i)=>{const [u,v]=q[(i+1)%q.length];return s+x*v-u*y},0)/2);
  assert.ok(area(r[0])>area(r[1])&&r.every(q=>q.length>3));
});
test('land that touches the edge of the survey still closes',()=>{
  assert.equal(rings(()=>1,4,3,.5).length,1);
  assert.equal(rings(()=>0,4,3,.5).length,0);
});
test('the sheet shows the whole course and never leaves the survey',()=>{
  for(const course of adventures.filter(c=>c.laps)){
    const m=chartModel(course);
    for(const [w,h] of [[1400,832],[300,172],[760,472]]){
      const v=sheet(m,w,h);
      for(const g of course.gates){
        assert.ok(v.x(g.x)>0&&v.x(g.x)<w&&v.y(g.z)>0&&v.y(g.z)<h,course.id+' mark on the sheet');
      }
      if(m.limit){
        assert.ok(v.x(m.limit[0])<=.5&&v.x(m.limit[2])>=w-.5);
        assert.ok(v.y(m.limit[1])<=.5&&v.y(m.limit[3])>=h-.5);
      }
    }
  }
});
test('the Keys have land, shoals and names, every course an outline',()=>{
  const m=chartModel(adventures.find(c=>c.id==='keys'));
  assert.ok(m.land.length>3&&m.bands.every(b=>b.rings.length));
  assert.ok(m.names.some(n=>n.text==='Pigeon Key'));
  assert.equal(m.names.find(n=>/Channel/.test(n.text)).kind,'channel');
  for(const c of adventures)assert.match(outline(c),/^M[\d.\- L]+Z$/);
});
