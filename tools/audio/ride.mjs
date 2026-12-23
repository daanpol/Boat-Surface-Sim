// A scripted ride of the real simulator in Node: hull, drives, wind, sea and
// the real cameras, without a page. The sound tools drive the sound with it.
import {Group,PerspectiveCamera,Scene,Vector3} from 'three';
import {Hydro} from '../../src/hydro.js';
import {Ocean} from '../../src/ocean.js';
import {Drives,makeDrive} from '../../src/drives.js';
import {WindLoad} from '../../src/aero.js';
import {PilotNeck} from '../../src/neck.js';
import {Pilot} from '../../src/pilot.js';
import {makeDesign} from '../../src/fleet.js';
import {makeVessel} from '../../src/vessel.js';
import {adventures} from '../../src/courses.js';
import {powertrain} from '../../src/powertrain.js';

// The trial defaults live next to file imports that only the bundler knows.
// In a page the bundler has already dealt with them.
if(typeof process!=='undefined')(await import('node:module')).registerHooks({load(url,context,next){
  return /\.(png|jpg|glsl|gz|dat|wasm)$/.test(url)?{format:'module',source:'export default new Uint8Array()',shortCircuit:true}:next(url,context);
}});
const {defaults}=await import('../../src/storage.js');

export const dt=1/60;
const zero=()=>new Vector3();

// The camera rigs are used as they are. Only their page listeners are left out.
export function camera(mode){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{throttle:0,steer:0,lateral:0,bucket:0,trim:0,flap:0},held:null,returnAt:0,
    focus:zero(),forward:zero(),here:zero()
  });
  pilot.view(mode);
  const lens=new PerspectiveCamera(38,16/9,.05,15000);
  lens.viewportWidth=1920;lens.viewportHeight=1080;
  return {pilot,lens};
}

export class Ride{
  constructor({boat:id='cat',course,env={},speed=0,throttle=0,position,wake=128}={}){
    const place=adventures.find(c=>c.id===course);
    const {boat,items}=id==='aster'?{boat:makeVessel(),items:[]}:makeDesign(id);
    if(id==='aster')for(const x of [-.61,.61])items.push({...makeDrive('stern',boat),x,hp:260});
    this.env={...defaults,islands:false,seabed:'deep',wakeResolution:wake,...place?.env,...env};
    if(this.env.windLinked)this.env.windDirection=this.env.direction;
    this.course=place;
    this.boat=boat;this.items=items;
    this.body=new Hydro(boat.triangles,boat);
    boat.designDraft=this.body.designDraft;
    this.group=new Group();
    this.drives=new Drives(this.group);
    this.drives.rebuild(items,boat);
    this.air=new WindLoad(boat);
    this.sea=new Ocean(new Scene());
    this.sea.set(this.env);
    this.input={throttle,steer:0,lateral:0,bucket:0,trim:0,flap:0};
    this.neck=this.body.neck=new PilotNeck(boat);
    if(position)this.body.pos.set(position[0],this.body.pos.y,position[1]);
    if(speed){
      this.body.v.set(0,0,-speed);
      this.body.pos.y=this.body.cg.y-.12;
    }
    this.sea.time=0;
    this.loads=()=>{
      const out=this.drives.update(dt,this.body,this.sea,this.input);
      this.air.apply(out,this.body,this.env,this.sea);
      return out;
    };
    this.drives.update(0,this.body,this.sea,this.input);
    this.body.prime(this.sea);
    this.neck.reset(this.body);
    this.train=powertrain(this.drives);
    if(throttle)this.train.settle(this.input,this.body);
    this.time=0;this.cameras=[];
    this.place();
  }
  place(){
    const {group,body}=this;
    group.quaternion.copy(body.q);
    group.position.copy(body.cg).applyQuaternion(body.q).negate().add(body.pos);
  }
  // Smoothed controls like the app, or set directly with fast=true.
  control(target,fast=false){
    for(const [k,v] of Object.entries(target)){
      const rate=fast?1:k==='throttle'?1-Math.exp(-dt*5.2):k==='steer'?1-Math.exp(-dt*6.8):1;
      this.input[k]+=(v-this.input[k])*rate;
    }
  }
  step(){
    this.time+=dt;this.sea.time=this.time;
    this.neck.begin(this.body);
    this.body.step(dt,this.sea,this.loads);
    this.neck.step(dt,this.body,this.env);
    this.train.step(dt,this.input,this.body,this.sea);
    this.sea.weather?.update(this.time);
    this.place();
  }
  aim(cam){
    cam.pilot.aim(cam.lens,dt,this.group,this.body,this.boat,0,false,this.sea,this.env);
    cam.lens.updateMatrixWorld();
    return cam;
  }
  dispose(){this.drives.dispose();this.sea.dispose?.()}
}

// Lever and wheel over time: [from second, throttle, steer].
export const scripts={
  full:[[0,0,0],[4,1,0],[24,1,.55],[29,1,0],[34,0,0]],
  idle:[[0,0,0]],
  cruise:[[0,0,0],[2,.55,0]],
  jumps:[[0,1,0]],
  turns:[[0,1,0],[8,1,.7],[13,1,-.7],[18,1,0]]
};
export function follow(ride,plan){
  const now=[...plan].reverse().find(p=>ride.time>=p[0])??plan[0];
  ride.control({throttle:now[1],steer:now[2]});
  ride.step();
}
