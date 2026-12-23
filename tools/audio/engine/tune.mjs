// Fit the pipes and the turbulence of an engine to measured recordings.
// Random steps from the present data, the better set stays.
//
//   node tools/audio/engine/tune.mjs riva454 400 [seed]
//
// Targets: octave levels in dB of the total from 63 Hz, and levels of single
// crank orders in dB of the strongest one. They were read off real boats and
// recordings, see design/log/sound-engine.md. Prints the changed values, the
// author copies them into engines.js.
import {engines} from '../../../src/audio/engine/engines.js';
import {makeKit} from '../../../src/audio/engine/processor.js';
import {octaves,orders,likeness} from './measure.mjs';

const T={
  // Riva Super Aquarama at the jetty and Aquarama Special on Lago Maggiore.
  riva454:[
    {name:'fast idle',rpm:1406,load:.12,map:.36,outlet:.05,weight:1,oct:[-7,-6,-5,-8,-20,-28,-30],ord:{2.5:0,3:-12,4:0,5.5:-7,8:-4,9:-8,10:-8}},
    {name:'blip',rpm:2285,load:.14,map:.36,outlet:.05,weight:.7,oct:[-8,-6,-4,-9,-21,-30,-32],ord:{1.5:-8,2.5:-6,3:-6,4:-2,5:-7,5.5:0,6:-8,6.5:-6,7:-7}},
    {name:'cruise',rpm:2197,load:.35,map:.52,outlet:.2,way:.5,weight:1,oct:[-10,-5,-5,-10,-12,-18,-24],ord:{2:-1,3:-3,3.5:-3,4:0,7:-4}},
    {name:'driving',rpm:2724,load:.5,map:.63,outlet:.2,way:.7,weight:1,oct:[-10,-4,-5,-10,-14,-19,-25],ord:{2:0,2.5:-6,3:-5,3.5:-6,4:-1,5.5:-7,6:-10,6.5:-11}},
    {name:'fast',rpm:3516,load:.8,map:.86,outlet:.25,way:.9,weight:1,oct:[-13,-6,-4,-6,-11,-16,-22],ord:{1.5:-3,2:-3,3:-4,4:0,7:-6,8:-4}}
  ]
};
// path, lowest, highest
const P=[['exhaust.tail.0.0',.4,1.4],['exhaust.tail.0.1',.003,.0075],['exhaust.skew',-.3,.9],['exhaust.trunk.0.0',.08,.5],['exhaust.trunk.1.1',.014,.03],['exhaust.trunk.2.0',.6,1.6],
  ['exhaust.trunk.2.1',.005,.011],['exhaust.speed.0',350,430],['exhaust.speed.1',430,540],['exhaust.damp.0',500,4000],['exhaust.damp.1',1200,7000],['exhaust.edge',900,6000],
  ['exhaust.area',.0009,.002],['voice.uneven',.02,.12],['voice.planes',0,.2],['voice.rasp',.01,.15],['voice.jet',.3,8],['exhaust.runner.0',.06,.3],['exhaust.runner.7',.25,.8]];
const get=(o,p)=>p.split('.').reduce((q,k)=>q[k],o);
const put=(o,p,v)=>{const k=p.split('.'),last=k.pop();k.reduce((q,x)=>q[x],o)[last]=v};
const kit=makeKit(),RATE=48000;
export function hear(spec,t,seconds=1.6){
  const n=Math.round(RATE*seconds),voice=new kit.Voice({spec,seed:17,trim:{}}),out={};
  for(const k of kit.STEMS)out[k]=new Float32Array(n);
  voice.set({rpm:t.rpm,load:t.load,throttle:t.load,boost:0,belt:0,cut:0,wet:1,way:t.way??0,map:t.map,running:true,glide:.02,gear:1,cold:0,outlet:t.outlet,pace:1},true);
  voice.render(n,out);
  return out.exhaust.subarray(RATE*.2);
}
export function judge(spec,list){
  let e=0;
  const report=[];
  for(const t of list){
    const x=hear(spec,t),o=octaves(x).bands.slice(1),h=orders(x,t.rpm/60).half;
    let a=0,b=0,m=0;
    const W=[.8,1,1,1,.8,.5,.3];
    t.oct.forEach((v,i)=>{a+=W[i]*(o[i]-v)**2});
    const keys=Object.keys(t.ord),top=Math.max(...keys.map(k=>h[2*k-1]));
    for(const k of keys){const d=h[2*k-1]-top-t.ord[k];b+=Math.min(d*d,100);m++}
    e+=t.weight*(a/5.4+b/m);
    report.push([t.name,Math.sqrt(a/5.4).toFixed(1),Math.sqrt(b/m).toFixed(1),o.map(v=>v.toFixed(0)).join(' '),keys.map(k=>k+':'+(h[2*k-1]-top).toFixed(0)).join(' ')]);
  }
  return {e:Math.sqrt(e/list.reduce((s,t)=>s+t.weight,0)/2),report};
}
if(process.argv[1].endsWith('tune.mjs')){
  const [id,rounds=200,seed=1]=process.argv.slice(2);
  let s=+seed*7919;const R=()=>(s=(Math.imul(s,1103515245)+12345)&0x7fffffff)/0x7fffffff;
  const clean=o=>JSON.parse(JSON.stringify(o));
  let best=clean(engines[id]),b=judge(best,T[id]),step=.45;
  console.log('start',b.e.toFixed(2));
  for(let k=0;k<+rounds;k++){
    const d=clean(best);
    for(let j=0;j<1+R()*3;j++){
      const [path,lo,hi]=P[Math.floor(R()*P.length)];
      put(d,path,+Math.min(hi,Math.max(lo,get(d,path)+(R()*2-1)*step*(hi-lo)*.5)).toPrecision(3));
    }
    const q=judge(d,T[id]);
    if(q.e<b.e){best=d;b=q}
    if(k%80===79)step*=.72;
  }
  console.log('end',b.e.toFixed(2));
  for(const r of b.report)console.log(r.join(' | '));
  console.log(JSON.stringify({exhaust:best.exhaust,uneven:best.voice.uneven,planes:best.voice.planes,rasp:best.voice.rasp,jet:best.voice.jet}));
}
