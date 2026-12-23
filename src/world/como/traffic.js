// Boats that sail a line of the timetable: out, a stop at the pier, back. They
// give way to nobody, but they slow down for a boat in their path. Pure.
import {Way} from './guide.js';

const {min,max,hypot,atan2,PI}=Math;
const smooth=x=>{const t=min(1,max(0,x));return t*t*(3-2*t)};
const turn=a=>((a+PI)%(2*PI)+2*PI)%(2*PI)-PI;

// line: [[x,z],...] from pier to pier. speed in m/s, stop in seconds, start:
// where on its round trip the boat is when the cruise begins, 0 to 1.
export class Liner{
  constructor({line,speed,stop=60,start=0,length=30}){
    this.way=new Way(line);this.full=speed;this.stop=stop;this.length=length;
    const trip=this.way.length/speed+stop,at=(start%1)*2*trip;
    this.back=at>=trip;
    const s=min(this.way.length,(at%trip)*speed);
    this.s=this.back?this.way.length-s:s;
    this.wait=s>=this.way.length?stop*.5:0;
    this.speed=this.wait?0:speed;
    this.spot=[0,0,0,0];
    this._pose(0);
  }
  _pose(dt){
    // Look half a length ahead and astern, so a long hull turns like one.
    const {way,length,back}=this,a=way.point(this.s-.5*length),ax=a[0],az=a[1],b=way.point(this.s+.5*length);
    this.x=.5*(ax+b[0]);this.z=.5*(az+b[1]);
    const want=atan2(b[0]-ax,az-b[1])+(back?PI:0);
    // Double ended ferries do not turn at the pier, others swing round slowly.
    const rate=dt?min(1,dt*(.05+.02*this.speed)):1;
    this.heading=dt?this.heading+turn(want-this.heading)*rate:want;
  }
  // near: the player, {x,z}. Returns itself with x, z, heading and speed.
  step(dt,near){
    if(this.wait>0){
      this.wait-=dt;
      if(this.wait<=0)this.back=this.s>.5*this.way.length;
      this._pose(dt);
      return this;
    }
    const left=this.back?this.s:this.way.length-this.s;
    let want=this.full*max(.12,smooth(left/(6*this.length)));
    want=min(want,this.full*(.2+.8*smooth((this.way.length-left)/(5*this.length))));
    if(near){
      const dx=near.x-this.x,dz=near.z-this.z,ahead=dx*Math.sin(this.heading)-dz*Math.cos(this.heading),beside=Math.abs(dx*Math.cos(this.heading)+dz*Math.sin(this.heading));
      if(ahead>0&&ahead<9*this.length&&beside<1.5*this.length)want*=smooth((hypot(dx,dz)-.9*this.length)/(6*this.length));
    }
    this.speed+=max(-.5*dt,min(.35*dt,want-this.speed));
    this.s+=(this.back?-1:1)*this.speed*dt;
    if(left<=this.speed*dt+.2){this.s=this.back?0:this.way.length;this.speed=0;this.wait=this.stop}
    this._pose(dt);
    return this;
  }
}

// Which boats sail tonight. ferries: rows of lists.bin with the surveyed lines.
const services=[
  {name:'Traghetto Bellagio - Varenna',kind:'car_ferry',speed:5.4,stop:120,start:.32,length:50},
  {name:'Traghetto Menaggio - Varenna',kind:'car_ferry',speed:5.4,stop:120,start:.86,length:50},
  {name:'Traghetto Bellagio - Cadenabbia',kind:'car_ferry',speed:5.2,stop:150,start:.60,length:50},
  {name:'Tremezzo - Menaggio',kind:'hydrofoil',speed:16,stop:90,start:.22,length:28},
  {name:'Lenno - Menaggio',kind:'passenger_boat',speed:6.5,stop:90,start:.12,length:38}
];
export function evening(ferries){
  return services.flatMap(({name,...s})=>{
    const f=ferries.find(q=>q.name===name);
    if(!f)return [];
    const line=[];
    for(let i=0;i<f.p.length;i+=2)line.push([f.p[i],f.p[i+1]]);
    return [{...s,name,line}];
  });
}
