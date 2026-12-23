import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Helmsman,turnWheel,fastestWheel} from '../src/crew/hands.js';

const dt=1/60,degree=Math.PI/180;
const round={wheel:{type:'round',turns:3.85}};
const withLever=hand=>({...round,levers:[{hand}]});
const run=(man,seconds,input,watch=()=>{})=>{
  for(let i=0;i<Math.round(seconds/dt);i++){man.step(dt,typeof input==='function'?input(i*dt):input);watch(man)}
};
// Somebody always holds the wheel.
const held=man=>assert.ok(man.holds('L','wheel')||man.holds('R','wheel')||man.fixed,'both hands off the wheel');

test('The visible wheel turns no faster than hands can',()=>{
  let wheel=0,most=0;
  for(let i=0;i<60;i++){const next=turnWheel(wheel,-3.85,dt);most=Math.max(most,Math.abs(next-wheel)/dt);wheel=next}
  assert.ok(most<=fastestWheel+1e-9);
  assert.equal(wheel,-3.85);
});

test('Hand over hand from lock to lock: one hand holds, both stay in reach, both end at rest',()=>{
  const man=new Helmsman(round),grips={L:0,R:0};
  const watch=m=>{
    held(m);
    for(const side of ['L','R']){
      const a=m.angle(side)/degree,[low,high]=side==='R'?[-58,104]:[76,238];
      assert.ok(a>=low-.01&&a<=high+.01,side+' hand at '+a.toFixed(0)+' degrees');
      if(m.hands[side].t<1&&m.hands[side].t<=dt/.17)grips[side]++;
    }
  };
  for(const steer of [1,-1,1,0])run(man,1.6,{steer},watch);
  assert.ok(grips.L>=2&&grips.R>=2,'nobody changes hands: '+JSON.stringify(grips));
  run(man,3,{steer:0},watch);
  assert.ok(Math.abs(man.angle('R')/degree-10)<27&&Math.abs(man.angle('L')/degree-170)<27);
  assert.ok(Math.abs(man.wheel)<1e-9);
});

test('A held hand moves with the rim, exactly',()=>{
  const man=new Helmsman(round);
  const start=man.angle('R');
  run(man,.4,{steer:-.2});
  assert.ok(Math.abs(man.wheel-.77)<1e-9);
  assert.ok(Math.abs(man.angle('R')-start-man.wheel)<1e-9);
  // The drawn wheel may be a fraction of a step further than the logic.
  assert.ok(Math.abs(man.angle('R',.8)-start-.8)<1e-9);
});

test('Wild random steering never frees the wheel',()=>{
  for(const station of [round,withLever('R'),withLever('L')]){
    const man=new Helmsman(station);
    let seed=5;const random=()=>(seed=seed*16807%2147483647)/2147483647;
    let steer=0,throttle=0;
    run(man,120,t=>{
      if(random()<.04)steer=Math.round(random()*2-1);
      if(random()<.01)throttle=random();
      return {steer,throttle};
    },held);
  }
});

test('The throttle hand helps in a big turn and returns for the throttle and on a straight course',()=>{
  const man=new Helmsman(withLever('R'));
  assert.ok(man.holds('R','lever')&&man.holds('L','wheel'));
  run(man,.6,{steer:.2},held);
  assert.ok(man.holds('R','lever'),'a small correction needs one hand');
  run(man,1,{steer:1},held);
  assert.equal(man.hands.R.place,'wheel','a big turn needs two');
  run(man,.5,t=>({steer:1,throttle:Math.min(1,t*2)}),held);
  assert.ok(man.holds('R','lever'),'nobody works the throttle');
  run(man,1.5,{steer:1,throttle:1},held);
  run(man,2.5,{steer:0,throttle:1},held);
  assert.ok(man.holds('R','lever'));
});

test('A race wheel and a handlebar keep both hands on their grips',()=>{
  for(const type of ['yoke','bar']){
    const man=new Helmsman({wheel:{type,turns:1.39}});
    run(man,3,t=>({steer:Math.sin(6*t),throttle:Math.cos(5*t)}),m=>{
      assert.ok(m.holds('L','grip')&&m.holds('R','grip'));
    });
  }
});

test('A trim change presses the thumb switch for a moment',()=>{
  const man=new Helmsman({wheel:{type:'yoke',turns:1.39}});
  run(man,.1,{trim:3});
  assert.equal(man.press,0);
  man.step(dt,{trim:3.2});
  assert.ok(man.press>0);
  run(man,.3,{trim:3.2});
  assert.equal(man.press,0);
});

test('Reset puts both hands back where they started',()=>{
  const man=new Helmsman(withLever('L'));
  const start=JSON.stringify(man.hands);
  run(man,1,{steer:1,throttle:.4});
  man.reset();
  assert.equal(JSON.stringify(man.hands),start);
  assert.equal(man.wheel,0);
});
