// What moves or gathers: cars on the bridges, people on beaches, stands and
// rails. Pure functions, the batch only gets rows and new seats.
import {hash,quaternion} from './bridges.js';

const {hypot,atan2,sin,cos,floor}=Math;

// A road as a ruler: place, height and direction at every metre.
export class Track{
  constructor(line){
    this.line=line;this.at=[0];
    for(let i=1;i<line.length;i++)this.at.push(this.at[i-1]+hypot(line[i][0]-line[i-1][0],line[i][2]-line[i-1][2]));
    this.length=this.at[this.at.length-1];
  }
  // hint: segment of the last call. A car never jumps, so the search is one step.
  sample(s,hint=0,out={}){
    const {at,line}=this;
    let i=Math.min(Math.max(hint,0),line.length-2);
    while(i>0&&s<at[i])i--;
    while(i<line.length-2&&s>at[i+1])i++;
    const a=line[i],b=line[i+1],l=at[i+1]-at[i]||1,t=(s-at[i])/l;
    out.x=a[0]+(b[0]-a[0])*t;out.y=a[1]+(b[1]-a[1])*t;out.z=a[2]+(b[2]-a[2])*t;
    out.heading=atan2(b[0]-a[0],-(b[2]-a[2]));out.slope=(b[1]-a[1])/l;out.segment=i;
    return out;
  }
}

const fleet=[['car_sedan',.24],['car_suv',.28],['car_pickup',.22],['car_van',.12],['car_sports',.05],['truck_box',.06],['motorhome',.03]];
const choose=(list,x)=>{let t=0;for(const [n,p] of list){t+=p;if(x<t)return n}return list[0][0]};

// Two lanes, cars in loose groups. Returns rows and the state that drive() moves.
export function trafficOn(line,{perKm=9,lane=1.83,speed=24}={}){
  const track=new Track(line),n=floor(track.length/1000*perKm),cars=[];
  for(let i=0;i<n;i++){
    const r=hash(i*7.3,line[0][0]),way=i%2?1:-1;
    // Slow leaders gather a queue behind them.
    const group=floor(i/6),pace=speed*(.88+.2*hash(group*3.1,way*5)),s=(track.length*hash(group*17.1,way*3.7)+(i%6)*(28+40*r))%track.length;
    cars.push({kind:choose(fleet,hash(i*3.7,1.9)),s,way,pace,lane,segment:0,seed:r});
  }
  return {track,cars};
}
const spot={};
export function drive({track,cars},time,place){
  for(const c of cars){
    let s=(c.s+c.pace*time)%track.length;
    if(c.way<0)s=track.length-s;
    track.sample(s,c.segment,spot);c.segment=spot.segment;
    const h=spot.heading+(c.way<0?Math.PI:0);
    // Drive on the right.
    place(c,spot.x+c.lane*cos(h),spot.y-.03,spot.z+c.lane*sin(h),quaternion(h,spot.slope*c.way));
  }
}

const inside=(ring,x,z)=>{
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[d,e]=ring[j];if(b>z!==e>z&&x<(d-a)*(z-b)/(e-b)+a)hit=!hit}
  return hit;
};
const habits={
  beach:[['stand_man',.2],['stand_woman',.22],['sit_ground',.24],['sit_chair',.12],['child',.1],['shade_eyes',.06],['cheer',.06]],
  stand:[['sit_bench',.5],['sit_clap',.22],['cheer',.12],['stand_woman',.08],['stand_man',.08]],
  rail:[['lean_rail',.42],['stand_man',.14],['stand_woman',.14],['photo',.12],['shade_eyes',.08],['cheer',.06],['child',.04]],
  fishing:[['fisher',.55],['stand_man',.2],['sit_chair',.15],['lean_rail',.1]]
};
// People in an area or along a line. They come in twos and threes and look one way.
export function crowd({ring,line,count,kind='beach',heading,y},n=0){
  const rows=[],list=habits[kind]??habits.beach;
  if(ring){
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(const [x,z] of ring){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z)}
    for(let i=0,tries=0;rows.length<count&&tries<count*12;tries++){
      const cx=x0+(x1-x0)*hash(tries*5.1,n+.3),cz=z0+(z1-z0)*hash(tries*3.3,n+7.7),k=1+floor(3*hash(tries,9.1));
      for(let j=0;j<k&&rows.length<count;j++,i++){
        const a=hash(i*2.9,4.4)*6.28,x=cx+.8*j*cos(a),z=cz+.8*j*sin(a);
        if(inside(ring,x,z))rows.push([choose(list,hash(i*1.7,n+2.2)),x,y??null,z,(heading??a)+(hash(i,6.6)-.5)*.9]);
      }
    }
  }else if(line){
    const track=new Track(line.map(p=>p.length>2?p:[p[0],0,p[1]])),p={};
    for(let i=0;i<count;i++){
      const s=track.length*((i+.15+.7*hash(i*3.1,n+1.1))/count);
      track.sample(s,0,p);
      rows.push([choose(list,hash(i*1.7,n+2.2)),p.x,y??(line[0].length>2?p.y:null),p.z,(heading??p.heading+Math.PI/2)+(hash(i,6.6)-.5)*.5]);
    }
  }
  return rows;
}
