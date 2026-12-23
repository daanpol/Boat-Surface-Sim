import {CatmullRomCurve3,Vector3,MathUtils} from 'three';
import {openChart} from './world/chart.js';
import keysChart from './world/keys-chart.js';
import comoChart from './world/como-chart.js';

// East and south in metres. The launch faces north at the timing line.
// Two straights and two semicircles make a two-statute-mile lap.
function oval(){
  const r=172,straight=1609.344-Math.PI*r,points=[];
  for(const sign of [1,-1]){
    for(let i=0;i<6;i++)points.push([r*(sign-1),sign*straight*(.5-i/6)]);
    for(let i=0;i<8;i++){
      const a=i*Math.PI/8;
      points.push([r*(sign*Math.cos(a)-1),-sign*(straight*.5+r*Math.sin(a))]);
    }
  }
  return points.slice(3).concat(points.slice(0,3));
}

function gates(points,width){
  const n=points.length;
  return points.map(([x,z],i)=>{
    const [px,pz]=points[(i+n-1)%n],[nx,nz]=points[(i+1)%n];
    const a=Math.hypot(x-px,z-pz),b=Math.hypot(nx-x,nz-z);
    const dx=(x-px)/a+(nx-x)/b,dz=(z-pz)/a+(nz-z)/b;
    const length=Math.hypot(dx,dz);
    return {x,z,dx:dx/length,dz:dz/length,half:width/2,leg:b};
  });
}

// A real place brings its own gates, start pose, racing line and depths. A gate
// in an opening of a bridge counts for every span nearby, the piers are solid.
function charted(table){
  const chart=openChart(table),n=table.gates.length;
  return {
    chart,start:table.start,laps:table.laps,length:table.length,trees:[],
    gates:table.gates.map(([x,z,heading,half,clear=half],i)=>{
      const [nx,nz]=table.gates[(i+1)%n];
      return {x,z,dx:Math.sin(heading),dz:-Math.cos(heading),half,clear,leg:Math.hypot(nx-x,nz-z)};
    })
  };
}

export const adventures=[
  {
    id:'hydro',title:'Hydroplane race',location:'Lake Washington',region:'Seattle, USA',
    fleet:['unlimited'],laps:3,length:3218.688,pace:46,
    description:'Sweep left around a two-mile oval. Keep the nose down on the long straights.',
    env:{wave:.08,period:4.7,wind:4,direction:180,hour:15.6,waterColor:'atlantic',haze:.72},
    gates:gates(oval(),84),shore:[-172,0,585,1090],trees:[]
  },{
    id:'keys',title:'Offshore race',location:'Seven Mile Bridge',region:'Marathon, Florida Keys',
    fleet:['offshore','warpath','cat'],pace:38,
    description:'Round Pigeon Key. Flat out down the Gulf side, through the old swing span, then into the Atlantic swell and back between the bridge piers.',
    env:{wave:2.35,period:9.6,swell:1.75,spread:.58,wind:9,direction:300,hour:14.5,waterColor:'gulfstream',choppiness:.36},
    ...charted(keysChart)
  },{
    id:'f1',title:'F1 tunnel race',location:'Florida backwaters',region:'Florida, USA',
    fleet:['f1'],laps:3,pace:34,
    description:'Thread the cypress stands. Ease off before the two tight hairpins.',
    env:{wave:.105,period:3.3,wind:2.5,direction:65,hour:16.3,waterColor:'coastal',fog:.26},
    gates:gates([[0,0],[0,-167],[-65,-248],[-166,-203],[-165,-58],[-232,30],
      [-341,-2],[-385,-145],[-491,-161],[-548,-41],[-500,148],[-348,209],[-191,143],[-45,167]],55),
    shore:[-257,-12,487,394],
    trees:[[-69,-100],[-96,-130],[-103,-49],[-58,79],[-246,-71],[-294,-95],
      [-288,94],[-374,69],[-439,-33],[-424,20],[-78,229],[50,-92],[-227,-149]]
  },{
    id:'jam',title:'Waterscooter jam',location:'Cypress swamp',region:'Florida, USA',
    fleet:['pwc'],laps:3,pace:17,
    description:'Carve a short slalom through flooded woodland. Watch the trunks on the inside line.',
    env:{wave:.055,period:2.6,wind:1.6,direction:20,hour:7.7,waterColor:'coastal',fog:.39},
    gates:gates([[0,0],[0,-46],[32,-79],[81,-70],[112,-98],[148,-68],[129,-21],
      [78,-26],[58,8],[100,39],[100,77],[47,93],[-7,55]],23),
    shore:[67,0,144,157],
    trees:[[21,-27],[55,-43],[101,-50],[123,-66],[27,29],[46,46],[70,62],
      [102,3],[-25,-15],[75,-106],[125,59],[36,9],[7,83],[160,0]]
  },{
    id:'como',title:'Pleasure cruise',location:'Lake Como',region:'Lombardy, Italy',
    fleet:['aquarama'],
    description:'An evening on the real lake. Varenna glows in the last sun, then Bellagio, Villa Melzi, Villa Carlotta, Tremezzo and Villa del Balbianello light their lamps.',
    env:{wave:.09,period:2.6,wind:2.2,direction:20,hour:20.45,waterColor:'nordic',
      haze:.62,fog:.018,cloudCover:.35,rays:1.2},
    ...charted(comoChart)
  }
];
for(const course of adventures)course.length??=course.gates.reduce((sum,g)=>sum+g.leg,0);

export function shoreRadius(angle){
  return 1+.067*Math.sin(5*angle+.3)+.032*Math.sin(9*angle)+.019*Math.cos(17*angle);
}
// Dry land, or so little water that no hull of the fleet can float there.
export function onLand(course,x,z,margin=0){
  if(course.chart)return course.chart.depth(x,z)<.25;
  const [cx,cz,rx,rz]=course.shore;
  const u=(x-cx)/(rx-margin),v=(z-cz)/(rz-margin);
  return Math.hypot(u,v)>=shoreRadius(Math.atan2(v,u));
}

// The path of the pace boat as a closed curve, and the place of every gate on
// it as a fraction. Courses with a chart follow the surveyed racing line, a boat
// width beside the player, and move to the middle for a narrow opening.
function pacePath(course){
  const {gates,chart}=course;
  if(!chart)return {curve:new CatmullRomCurve3(gates.map(({x,z,dx,dz,half})=>
    new Vector3(x-.36*half*dz,0,z+.36*half*dx)),true),at:gates.map((g,i)=>i/gates.length),samples:36*gates.length};
  const {line}=chart,n=line.length;
  const points=line.map(([x,z],i)=>{
    const [px,pz]=line[(i+n-1)%n],[qx,qz]=line[(i+1)%n],l=Math.hypot(qx-px,qz-pz);
    const room=Math.min(14,...gates.map(g=>.3*g.clear+.05*Math.hypot(g.x-x,g.z-z)));
    return new Vector3(x-room*(qz-pz)/l,0,z+room*(qx-px)/l);
  });
  const curve=new CatmullRomCurve3(points,true),samples=8*n,p=new Vector3();
  // Where the path crosses the plane of each gate, nearest to its middle.
  const at=gates.map(g=>{
    const across=u=>{curve.getPoint(u,p);return (p.x-g.x)*g.dx+(p.z-g.z)*g.dz};
    let best=0,range=Infinity;
    for(let i=0;i<samples;i++){
      curve.getPoint(i/samples,p);
      const d=Math.hypot(p.x-g.x,p.z-g.z);
      if(d<range){range=d;best=i}
    }
    let a=(best-3)/samples,b=(best+3)/samples;
    for(let i=0;i<24;i++){const m=(a+b)/2;if(across((m+1)%1)<0)a=m;else b=m}
    return (a+b)/2;
  });
  return {curve,at,samples};
}

// A non-contact reference lap. Sample the path in equal pieces, then integrate
// travel time with a corner speed limit. The same timing table drives the
// visible ghost and split comparisons.
export class PaceLine{
  constructor(course){
    const {curve,at,samples:n}=pacePath(course);
    this.curve=curve;
    this.times=[0];
    this.direction=new Vector3();this.position=new Vector3();
    const lengths=curve.getLengths(n);
    this.speeds=[];
    const dt=course.chart?2/n:.009;
    for(let i=1;i<=n;i++){
      const t=(i-.5)/n;
      const a=curve.getTangent((1+t-dt)%1),b=curve.getTangent((t+dt)%1);
      const bend=a.angleTo(b);
      const span=curve.getPoint((1+t-dt)%1).distanceTo(curve.getPoint((t+dt)%1));
      const speed=Math.min(course.pace,Math.sqrt(9*span/Math.max(.0001,bend)));
      this.speeds.push(speed);
      this.times.push(this.times[i-1]+(lengths[i]-lengths[i-1])/speed);
    }
    this.period=this.times[n];
    // The timing line is gate 0. A path need not start exactly on it.
    const when=u=>{const s=u*n,i=Math.floor(s);return MathUtils.lerp(this.times[i],this.times[i+1]??this.period,s-i)};
    this.offset=at[0]<0?when(1+at[0])-this.period:when(at[0]);
    this.gateTimes=[...at.map((u,i)=>i?when(u)-this.offset:0),this.period];
    this.finish=this.timeAt(course.laps,0);
  }
  // Ramp up linearly over four seconds from the standing start.
  timeAt(lap,gate){
    const t=lap*this.period+this.gateTimes[gate];
    return t<2?Math.sqrt(t*8):t+2;
  }
  sample(time){
    const phase=((time<4?time*time/8:time-2)+this.offset+this.period)%this.period;
    const t=this.times;
    let a=0,b=t.length-1;
    while(b-a>1){
      const mid=(a+b)>>1;
      if(t[mid]>phase)b=mid;else a=mid;
    }
    const u=(a+(phase-t[a])/(t[b]-t[a]))/(t.length-1);
    this.curve.getPoint(u,this.position);
    this.curve.getTangent(u,this.direction);
    this.speed=this.speeds[a]*MathUtils.clamp(time/4,0,1);
    return this.position;
  }
}

// Solid things in the water that a race can end on. A round pile {x,z,r}, or a
// block {x,z,w,l,heading} with its length along the heading. Anything that
// starts higher above the water than a boat is a bridge deck and does not count.
const headroom=2.5;
function gap(solid,x,z){
  const dx=x-solid.x,dz=z-solid.z;
  if(solid.r!==undefined)return Math.hypot(dx,dz)-solid.r;
  const s=Math.sin(solid.heading),c=Math.cos(solid.heading);
  const along=Math.abs(dx*s-dz*c)-solid.l/2,across=Math.abs(dx*c+dz*s)-solid.w/2;
  return Math.hypot(Math.max(0,along),Math.max(0,across))+Math.min(0,Math.max(along,across));
}

export class TimeTrial{
  constructor(course,beam,pace=false){
    this.course=course;
    this.radius=beam*.5;
    this.solids=[...course.trees.map(([x,z])=>({x,z,r:.65,name:'Tree strike'})),
      ...(course.solids??[]).filter(o=>!(o.y0>headroom))];
    if(pace&&course.laps)this.pace=new PaceLine(course);
    this.reset();
  }
  reset(){
    const {x=0,z=0}=this.course.start??{};
    this.next=1;this.splits=[];this.time=0;this.started=false;
    this.result='';this.x=x;this.z=z;this.delta=null;this.near=null;
  }
  get target(){return this.course.gates[this.next]}
  // The hull is a row of circles from bow to stern. Sweep them over the whole
  // tick, so that a fast boat cannot jump a pier.
  collides(body,x,z,dx,dz){
    const travel=Math.hypot(dx,dz);
    if(!this.near||travel>20||Math.hypot(x-this.near.x,z-this.near.z)>40)
      this.near={x,z,list:this.solids.filter(o=>gap(o,x,z)<60+travel+(body.length??0))};
    const {list}=this.near;
    if(!list.length)return '';
    const {q,length}=body,half=q&&length?length*.5-this.radius:0;
    const fx=q?-2*(q.x*q.z+q.w*q.y):0,fz=q?2*(q.x*q.x+q.y*q.y)-1:-1;
    const steps=Math.max(1,Math.ceil(travel/.7)),rings=half>0?Math.ceil(2*half/(1.6*this.radius)):0;
    for(const solid of list)for(let i=1;i<=steps;i++)for(let j=0;j<=rings;j++){
      const k=i/steps-1,r=rings?half*(2*j/rings-1):0;
      if(gap(solid,x+k*dx+r*fx,z+k*dz+r*fz)<this.radius)return solid.name??'Hit a pier';
    }
    return '';
  }
  step(dt,body,throttle){
    if(this.result)return;
    const {x,z}=body.pos,{gates,laps}=this.course;
    if(!this.started&&Math.abs(throttle)>.01)this.started=true;
    const dx=x-this.x,dz=z-this.z;
    this.result=this.collides(body,x,z,dx,dz)||(onLand(this.course,x,z,this.radius)?'Aground':'');
    if(this.result)return;
    const g=this.target;
    if(g&&this.started){
      const from=(this.x-g.x)*g.dx+(this.z-g.z)*g.dz;
      const travel=dx*g.dx+dz*g.dz;
      if(from<0&&from+travel>=0){
        const f=-from/travel;
        const across=(this.x+f*dx-g.x)*g.dz-(this.z+f*dz-g.z)*g.dx;
        if(Math.abs(across)<=g.half){
          if(this.pace)this.delta=this.time+dt*f-this.pace.timeAt(this.splits.length+(this.next?0:1),this.next);
          if(!this.next){
            this.splits.push(this.time+dt*f);
            if(this.splits.length===laps){
              this.time=this.splits.at(-1);this.result='Finished';return;
            }
          }
          this.next=(this.next+1)%gates.length;
        }
      }
      this.time+=dt;
    }
    this.x=x;this.z=z;
  }
}
