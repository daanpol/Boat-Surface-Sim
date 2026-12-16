import {CatmullRomCurve3,Vector3,MathUtils} from 'three';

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

export const adventures=[
  {
    id:'hydro',title:'Hydroplane race',location:'Lake Washington',region:'Seattle, USA',
    fleet:['unlimited'],laps:3,length:3218.688,pace:46,
    description:'Sweep left around a two-mile oval. Keep the nose down on the long straights.',
    env:{wave:.08,period:4.7,wind:4,direction:180,hour:15.6,waterColor:'atlantic',haze:.72},
    gates:gates(oval(),84),shore:[-172,0,585,1090],trees:[]
  },{
    id:'keys',title:'Offshore race',location:'Florida Keys',region:'Florida, USA',
    fleet:['offshore','warpath','cat'],laps:2,pace:25,
    description:'Pick an offshore boat and ride the long swells past the islands and causeway.',
    env:{wave:2.35,period:9.6,swell:1.75,spread:.58,wind:9,direction:152,hour:14.3,waterColor:'tropical',choppiness:.36},
    gates:gates([[0,0],[0,-465],[170,-865],[545,-1180],[1030,-1090],[1320,-720],
      [1280,-120],[1080,295],[780,715],[305,770],[25,524]],145),
    shore:[625,-200,1270,1620],trees:[],
    islands:[[-390,-1360,210,276],[-412,-570,164,218],[-450,187,209,207],
      [-358,1020,214,287],[265,1405,313,107],[344,-1620,392,154],
      [1241,-1607,293,89],[508,-275,123,238],[765,-536,112,89]]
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
    fleet:['aquarama'],laps:0,
    description:'Take the Riva Aquarama past lakeside villas and mountain ridges in the evening sun.',
    env:{wave:.14,period:4.9,wind:2,direction:48,hour:17.26,waterColor:'nordic',
      haze:.55,fog:.018,cloudCover:.62,rays:1.5,exposure:.38},
    gates:[],shore:[-310,-155,670,1560],trees:[]
  }
];
for(const course of adventures)course.length??=course.gates.reduce((sum,g)=>sum+g.leg,0);

export function shoreRadius(angle){
  return 1+.067*Math.sin(5*angle+.3)+.032*Math.sin(9*angle)+.019*Math.cos(17*angle);
}
export function onLand(course,x,z,margin=0){
  if(course.islands){
    if(Math.abs(x+389)<8.5+margin&&Math.abs(z+160)<1333)return true;
    return course.islands.some(([cx,cz,rx,rz])=>Math.hypot((x-cx)/(rx+margin),(z-cz)/(rz+margin))<1);
  }
  const [cx,cz,rx,rz]=course.shore;
  const u=(x-cx)/(rx-margin),v=(z-cz)/(rz-margin);
  return Math.hypot(u,v)>=shoreRadius(Math.atan2(v,u));
}

// A non-contact reference lap. Sample the spline in equal pieces per
// gate interval, then integrate travel time with a corner speed limit.
// The same timing table drives the visible ghost and split comparisons.
export class PaceLine{
  constructor(course){
    const division=36,n=course.gates.length*division;
    const points=course.gates.map(({x,z,dx,dz,half})=>
      new Vector3(x-.36*half*dz,0,z+.36*half*dx));
    const curve=this.curve=new CatmullRomCurve3(points,true);
    this.times=[0];this.gateTimes=[0];
    this.direction=new Vector3();this.position=new Vector3();
    const lengths=curve.getLengths(n);
    this.speeds=[];
    const dt=.009;
    for(let i=1;i<=n;i++){
      const t=(i-.5)/n;
      const a=curve.getTangent((1+t-dt)%1),b=curve.getTangent((t+dt)%1);
      const bend=a.angleTo(b);
      const span=curve.getPoint((1+t-dt)%1).distanceTo(curve.getPoint((t+dt)%1));
      const speed=Math.min(course.pace,Math.sqrt(9*span/Math.max(.0001,bend)));
      this.speeds.push(speed);
      this.times.push(this.times[i-1]+(lengths[i]-lengths[i-1])/speed);
      if(i%division===0)this.gateTimes.push(this.times[i]);
    }
    this.period=this.times[n];
    this.finish=this.timeAt(course.laps,0);
  }
  // Ramp up linearly over four seconds from the standing start.
  timeAt(lap,gate){
    const t=lap*this.period+this.gateTimes[gate];
    return t<2?Math.sqrt(t*8):t+2;
  }
  sample(time){
    const phase=(time<4?time*time/8:time-2)%this.period;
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

export class TimeTrial{
  constructor(course,beam,pace=false){
    this.course=course;
    this.radius=beam*.5;
    if(pace&&course.laps)this.pace=new PaceLine(course);
    this.reset();
  }
  reset(){
    this.next=1;this.splits=[];this.time=0;this.started=false;
    this.result='';this.x=0;this.z=0;this.delta=null;
  }
  get target(){return this.course.gates[this.next]}
  step(dt,body,throttle){
    if(this.result)return;
    const {x,z}=body.pos,{gates,trees,laps}=this.course;
    if(!this.started&&Math.abs(throttle)>.01)this.started=true;
    const dx=x-this.x,dz=z-this.z;
    // Sweep the hull centre over the whole tick to avoid tunnelling.
    for(const [tx,tz] of trees){
      const k=Math.min(1,Math.max(0,((tx-this.x)*dx+(tz-this.z)*dz)/(dx*dx+dz*dz||1)));
      if(Math.hypot(this.x+k*dx-tx,this.z+k*dz-tz)<this.radius+.65){
        this.result='Tree strike';return;
      }
    }
    if(onLand(this.course,x,z,this.radius)){this.result='Aground';return}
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
