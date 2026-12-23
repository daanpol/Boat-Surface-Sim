// Sound pressure level of every bus at steady running, per boat and camera.
//   node tools/audio/balance.mjs [boats] [views] [throttle] [speed m/s] [wave]
import {Ride,camera,dt} from './ride.mjs';
import {loadClips,RATE,BLOCK,views,engineVoice} from './render.mjs';
import {Scene} from '../../src/audio/scene.js';
import {Blows,slamEvent} from '../../src/audio/blows.js';
import {hullSound} from '../../src/audio/boats.js';
import {makeWorld} from '../../src/audio/dsp/index.js';

const [ids='warpath,cat,aquarama,pwc,unlimited,f1',which='3,1',throttle='1',speed='',wave='.35']=process.argv.slice(2);
const top={aster:16,warpath:34,offshore:33,b24:24,aquarama:24,sport:14.5,cat:24,pwc:36,f1:30,unlimited:55};
const clips=await loadClips();
console.log('boat       view     m/s  total | engines water blow wind heli places room | ear dB');
for(const id of ids.split(',')){
  const v=speed?+speed:top[id];
  const ride=new Ride({boat:id,speed:v,throttle:+throttle,env:{wave:+wave,wind:4}}),blows=new Blows();
  const ears=which.split(',').map(mode=>{
    const {world}=makeWorld(RATE);world.message({clips});world.message({boat:hullSound(ride.boat)});
    return {mode:+mode,world,scene:new Scene(),cam:camera(+mode)};
  });
  const voices=ride.train.engines.slice(0,4).map(engineVoice),L=new Float32Array(BLOCK),R=new Float32Array(BLOCK);
  let next=0;
  for(let k=0;k<5*RATE/BLOCK;k++){
    const now=k*BLOCK/RATE;
    if(now>=next){
      ride.step();for(const v of voices)v.update(ride.body.stats.surge/v.speed);blows.step(ride.body,dt);const hits=blows.take();next+=dt;
      for(const e of ears){
        ride.aim(e.cam);
        e.world.message({frame:e.scene.frame({body:ride.body,boat:ride.boat,drives:ride.drives,sea:ride.sea,env:ride.env,camera:e.cam.lens,pilot:e.cam.pilot,powertrain:ride.train,
          real:dt,rate:1,events:hits.map(b=>slamEvent(b,hullSound(ride.boat).blow,0)),blow:0},now)});
      }
    }
    const inputs=[];voices.forEach((v,i)=>v.render().forEach((x,j)=>{inputs[i*4+j]=x}));
    for(const e of ears)e.world.render(inputs,L,R,now);
  }
  for(const e of ears){
    const b=e.world.levels();
    console.log(id.padEnd(10),views[e.mode].padEnd(8),ride.body.v.length().toFixed(0).padStart(4),(e.world.stats.level+120).toFixed(0).padStart(6),' |',
      Object.values(b).map(x=>x.toFixed(0).padStart(6)).join(' '),' |',e.world.stats.ear.toFixed(1));
  }
}
