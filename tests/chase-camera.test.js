import test from 'node:test';
import assert from 'node:assert/strict';
import {rig,boats} from './camera-rig.js';
import {rigOf} from '../src/camera/rigs.js';

test('Chase and Far chase look over the boat at the course, horizon at 38 to 45 percent',()=>{
  for(const id of Object.keys(boats))for(const mode of [1,12])for(const share of [0,.5,1]){
    const r=rig(id,mode),name=id+' view '+mode+' at '+share,speed=share*rigOf(r.boat).pace;
    r.aim();r.run(4,{speed});
    const h=r.horizon(),{length:L,beam:B,height:H}=r.boat;
    assert.ok(h>.38&&h<.45,name+' horizon '+h);
    const stern=r.project(0,.5*H,.5*L),bow=r.project(0,H,-.5*L),middle=r.project(0,.5*H,0);
    assert.ok(stern.inside&&bow.inside,name+' stern '+JSON.stringify(stern)+' bow '+JSON.stringify(bow));
    assert.ok(middle.y>h+.05&&middle.y<.82,name+' middle '+middle.y);
    assert.ok(Math.abs(middle.x-.5)<.17,name+' across '+middle.x);
    const width=Math.abs(r.project(.5*B,H*.6,.5*L).x-r.project(-.5*B,H*.6,.5*L).x);
    assert.ok(mode===1?width>.15&&width<.36:width>.09&&width<.24,name+' width '+width);
    const high=(r.camera.position.y)/(rigOf(r.boat).top-r.boat.designDraft);
    assert.ok(high>1.1&&high<2.4,name+' eye at '+high+' boat heights');
  }
});

test('The lens opens with speed and the arm stretches under acceleration and shortens under braking',()=>{
  const r=rig('cat',1);r.aim();r.run(3,{speed:9});
  const steady=r.behind(),lens=r.camera.fov;
  let speed=9;r.run(1.5,{each:()=>{speed+=7/60;r.body.v.set(0,0,-speed)}});
  const stretched=r.behind();
  assert.ok(stretched>steady+.4,stretched+' after '+steady);
  assert.ok(r.camera.fov>lens+2);
  r.run(3,{speed});const cruise=r.behind();
  r.run(1,{each:()=>{speed-=9/60;r.body.v.set(0,0,-speed)}});
  assert.ok(r.behind()<cruise-.4);
});

test('A leap happens in the picture: the boat rises in the frame and the lens hardly follows',()=>{
  const r=rig('cat',1);r.aim();r.run(4,{speed:40});
  const y=r.camera.position.y,before=r.project(0,.7,0).y;
  r.body.stats.wetted=0;r.run(.45,{speed:40,climb:4});
  const rise=r.camera.position.y-y,after=r.project(0,.7,0);
  assert.ok(rise>=0&&rise<.45*1.8,'lens rose '+rise);
  assert.ok(before-after.y>.06&&after.inside,'boat rose '+(before-after.y));
});

test('The lens stays over every crest and keeps the boat in sight of a steep head sea',()=>{
  for(const mode of [1,12]){
    const r=rig('offshore',mode);
    r.sea.wave=(x,z,t)=>1.7*Math.sin(z*.13+t*1.1)+.5*Math.sin(.31*z-.2*x+t*1.7);
    r.aim();
    r.run(20,{speed:26,each:()=>{
      r.group.position.y=r.sea.wave(r.group.position.x,r.group.position.z,r.sea.time)-.5;
      const p=r.camera.position,clear=p.y-r.sea.wave(p.x,p.z,r.sea.time);
      assert.ok(clear>.3,'clearance '+clear);
      assert.ok(r.project(0,1,0).inside);
    }});
  }
});

test('Slow and fast displays see the same ride, and a frozen trial holds the lens still',()=>{
  const ends=[30,144].map(fps=>{
    const r=rig('f1',1);r.aim();r.run(3,{speed:30,fps});r.run(2,{speed:30,turn:.6,fps});
    const p=r.camera.position.clone().sub(r.group.position);
    const still=r.camera.position.clone(),q=r.camera.quaternion.clone();
    for(let i=0;i<9;i++)r.aim();
    assert.ok(still.distanceTo(r.camera.position)<1e-9,'moved '+still.distanceTo(r.camera.position));
      assert.ok(q.angleTo(r.camera.quaternion)<1e-6,'turned '+q.angleTo(r.camera.quaternion));
    return p;
  });
  assert.ok(ends[0].distanceTo(ends[1])<.12,'apart by '+ends[0].distanceTo(ends[1]));
});

test('The hydroplane is filmed from windward, out of its rooster tail',()=>{
  for(const [windDirection,side] of [[90,-1],[270,1]]){
    const r=rig('unlimited',1);r.env.windDirection=windDirection;r.env.wind=6;
    r.aim();r.run(8,{speed:55});
    // The wind blows towards the bearing. Heading north, 90 pushes the tail to starboard.
    const x=r.camera.position.x-r.group.position.x;
    assert.ok(x*side>2&&x*side<5,'aside '+x);
    assert.ok(r.camera.getWorldDirection(r.pilot.here).x*side<0,'looks across the wake at the boat');
  }
});

test('In a bend the view turns into the corner and leans a little',()=>{
  const r=rig('cat',1);r.aim();r.run(3,{speed:30});r.run(2,{speed:30,turn:.35});
  const ahead=r.camera.getWorldDirection(r.pilot.here),view=Math.atan2(ahead.x,-ahead.z);
  const from=Math.atan2(r.group.position.x-r.camera.position.x,r.camera.position.z-r.group.position.z);
  assert.ok(view>from+.05,'view '+view+' boat '+from);
});

test('A pier between boat and lens pulls the camera in front of it',()=>{
  const r=rig('cat',12);
  r.pilot.trial={course:{gates:[],solids:[{x:0,z:12,r:1.2}]}};
  r.aim();r.run(1.5,{speed:0});
  assert.ok(r.camera.position.z<10.5,'lens at '+r.camera.position.z);
  assert.ok(r.camera.position.z>r.boat.length*.5-1);
});

test('Look back shows the bow from ahead and dragging turns around the boat',()=>{
  const r=rig('aquarama',1);r.aim();r.run(1,{speed:10});
  assert.ok(r.camera.position.z>r.group.position.z);
  r.pilot.keys.add('ShiftLeft');r.run(.02,{speed:10});
  assert.ok(r.camera.position.z<r.group.position.z-r.boat.length*.5);
  r.pilot.keys.clear();r.pilot.orbit(Math.PI/2,.3);r.run(.02,{speed:10});
  const p=r.camera.position.clone().sub(r.group.position);
  assert.ok(Math.abs(p.x)>Math.abs(p.z)&&p.y>2.2,p.toArray().join());
});
