import {test} from 'node:test';
import assert from 'node:assert/strict';
import {windSpectrum,slopeVariance,windSea,cascadeLayout,cascadeSpectrum,seaSpectra,density} from '../src/spectral.js';
import {radices} from '../src/gpu-water.js';

const near=(a,b,tolerance)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} vs ${b}`);

test('The wind spectrum has the slopes that Cox and Munk measured, from light air to a gale',()=>{
  for(const wind of [1,3,6,9,13]){
    const at=windSpectrum(wind);
    let slope=0;
    for(let x=Math.log(.01);x<Math.log(3000);x+=.01)slope+=at(Math.exp(x)).B*.01;
    near(slope/slopeVariance(wind),1,.08);
  }
});

test('Every wave length lives in one tile, and no tile shows a wave that repeats on its own',()=>{
  for(const size of [128,256,512]){
    const layout=cascadeLayout(size);
    for(const [i,{span,shortest,longest}] of layout.entries()){
      assert.ok(span/longest>=5.9*size/256||i===0);
      assert.ok(shortest*size/span>=3.9,'at least four samples');
      if(i)near(longest,layout[i-1].shortest,1e-9);
    }
  }
});

test('The random amplitudes carry the promised variance, run downwind and stay fixed under a slider',()=>{
  const layer=cascadeLayout(128)[1],sea=windSea({wind:8,wave:1,cut:1});
  const a=cascadeSpectrum(layer,128,sea);
  const dk=2*Math.PI/layer.span,at=density(sea);
  let height=0,with_=0,against=0;
  for(let j=-63;j<64;j++)for(let i=-63;i<64;i++){
    const k=Math.hypot(i,j)*dk;
    if(!k)continue;
    const u=(i*Math.cos(layer.turn)-j*Math.sin(layer.turn))*dk;
    const n=4*(((j+128)%128)*128+(i+128)%128),energy=2*(a.data[n]**2+a.data[n+1]**2);
    height+=energy;
    if(u>0)with_+=energy;else against+=energy;
    if(k>2*Math.PI/layer.longest*1.2&&k<2*Math.PI/layer.shortest*.8)assert.ok(at(k,u/k)>0);
    // Slot three and four hold the opposite wave.
    const m=4*(((128-j)%128)*128+(128-i)%128);
    assert.equal(a.data[m+2],a.data[n]);
  }
  near(height,a.height,1e-9);
  assert.ok(with_>5*against,`${with_} ${against}`);
  assert.ok(a.along>1.1*a.across,'steeper along the wind');
  // More wind changes sizes, never places.
  const b=cascadeSpectrum(layer,128,windSea({wind:9,wave:1,cut:1}));
  for(let i=0;i<a.data.length;i+=97)if(a.data[i])assert.equal(Math.sign(a.data[i]),Math.sign(b.data[i]));
});

test('The tiles add no more height than the boat can ignore and leave the long waves to the layers',()=>{
  for(const [wind,wave,cut] of [[4.5,.1,6.8],[9,2.35,.5],[23,4.5,.9]]){
    const layers=seaSpectra(128,windSea({wind,wave,cut}));
    const height=4*Math.sqrt(layers.reduce((s,l)=>s+l.height,0));
    assert.ok(height<.06+.42*wave,`${height} at ${wave}`);
  }
  const flat=seaSpectra(128,windSea({wind:0,wave:0}));
  assert.ok(flat.reduce((s,l)=>s+l.along+l.across,0)<.001);
});

test('A wider pixel loses slopes in the order of the tiles',()=>{
  const layers=seaSpectra(128,windSea({wind:7,wave:.5,cut:2}));
  for(const [i,l] of layers.entries()){
    assert.ok(l.lostTo>l.lostFrom+1);
    if(i)assert.ok(l.lostTo<layers[i-1].lostTo-1);
  }
});

test('The transform splits every size into passes of at most eight',()=>{
  for(const n of [128,256,512,1024,2048,4096]){
    const list=radices(n);
    assert.equal(list.reduce((a,b)=>a*b,1),n);
    assert.ok(list.every(r=>r<=8)&&list.length<=5);
  }
});
