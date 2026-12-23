import {MathUtils} from 'three';
import {shoreRadius} from '../courses.js';
const {clamp,smoothstep}=MathUtils;
const unit=x=>clamp(x,0,1);

// What lives and stands along each course. The numbers are sound pressure
// levels at 1 m in dB for single calls and at the ear for beds. All of it is
// quiet and rare: under way the boat covers it, at rest the place comes alive.
//
// `place` is the loaded world of a course with map data (src/world/world.js):
// height(x,z) gives the ground for the nearest shore, lists may hold
//   bells:[[x,y,z,name],...], crowd:[[x,z],...], speakers:[[x,z],...]
const lives={
  keys:{calls:[
    {clips:['gull-0','gull-1','gull-2','gull-3','gull-6'],every:[6,17],level:97,range:[22,95],high:[5,26],fly:7,wet:true},
    {clips:['gull-4','gull-5'],every:[24,60],level:98,range:[45,150],high:[8,30],fly:5,wet:true},
    {clips:['osprey-0','osprey-1'],every:[35,95],level:98,range:[60,200],high:[15,40],fly:6,day:true}],
    beds:{},echo:{far:900,hard:.05}},
  hydro:{calls:[{clips:['gull-1','gull-6','gull-5'],every:[18,55],level:96,range:[50,160],high:[8,30],fly:6}],
    beds:{crowd:52},crowd:true,echo:{far:1500,hard:.10}},
  f1:{calls:[{clips:['redwing-0','redwing-1'],every:[7,24],level:93,range:[18,70],high:[1.5,5],fly:0},
    {clips:['osprey-1'],every:[50,120],level:97,range:[60,160],high:[14,30],fly:5}],
    beds:{cicada:49,frogs:26},echo:{far:500,hard:.12,wood:.05}},
  jam:{calls:[{clips:['redwing-0','redwing-1'],every:[5,16],level:93,range:[12,48],high:[1.5,6],fly:0},
    {clips:['marsh-0','marsh-1'],every:[6,20],level:90,range:[10,40],high:[2,9],fly:0}],
    beds:{frogs:47,peepers:41,cicada:36},echo:{far:350,hard:.1,wood:.09}},
  como:{calls:[],bells:[[-760,28,-420]],beds:{cicada:30},echo:{far:2600,hard:.07,wood:.012}}
};
const openSea={calls:[{clips:['gull-0','gull-2','gull-3'],every:[25,80],level:96,range:[40,140],high:[6,28],fly:7,wet:true}],beds:{},echo:null};

// Repeatable random numbers, apart from those of the simulation.
class Luck{
  constructor(seed=9){this.s=seed}
  next(){this.s=(Math.imul(this.s,1664525)+1013904223)>>>0;return this.s/4294967296}
  span(a,b){return a+(b-a)*this.next()}
  pick(list){return list[Math.min(list.length-1,Math.floor(this.next()*list.length))]}
}
export {Luck};

const level=db=>10**((db-120)/20);

export class Places{
  constructor(){this.reset()}
  reset(){this.luck=new Luck(41);this.calls=[];this.due=null;this.id=undefined;this.clock=0;this.caps=[0,0];this.talk=undefined;this.bank=null}
  // The nearest shore: from the terrain, or from the ellipse of a course that
  // has no map. Looked up twice a second, the boat does not move far.
  shore(course,place,x,z){
    if(place?.height){
      if(this.bank&&this.clock-this.bank.time<.5)return this.bank;
      let best=null;
      for(const r of [25,50,90,150,250,400,650,1000,1600]){
        for(let i=0;i<20;i++){
          const a=(i+.5*(r%4))*Math.PI/10,px=x+r*Math.cos(a),pz=z+r*Math.sin(a);
          if(place.height(px,pz)>.4){best={x:px,z:pz,d:r};break}
        }
        if(best)break;
      }
      return this.bank={...(best??{d:2500,x:x+2500,z}),time:this.clock};
    }
    if(!course?.shore||course.islands)return null;
    const [cx,cz,rx,rz]=course.shore,a=Math.atan2((z-cz)/rz,(x-cx)/rx),r=shoreRadius(a);
    const px=cx+rx*r*Math.cos(a),pz=cz+rz*r*Math.sin(a);
    return {x:px,z:pz,d:Math.hypot(px-x,pz-z)};
  }
  // Everything the scene needs from the surroundings at this moment.
  step({course,place,env,eye,right,dt}){
    const id=course?.id??'',life=lives[id]??openSea,{luck}=this;
    if(id!==this.id){this.id=id;this.calls=[];this.due=life.calls.map(c=>luck.span(.4,.8)*c.every[0]);this.toll=luck.span(9,20);this.strikes=0;this.crests=[]}
    this.clock+=dt;
    const events=[],hour=env.hour??12,day=smoothstep(hour,5.2,6.5)*(1-smoothstep(hour,18.6,19.8));
    const quiet=1-unit(((env.rain??0)/100)*1.6)*.9-unit(((env.wind??0)-14)/12)*.6;
    life.calls.forEach((c,i)=>{
      this.due[i]-=dt;
      if(this.due[i]>0)return;
      this.due[i]=luck.span(...c.every);
      if(luck.next()>day*quiet)return;
      const used=this.calls.map(v=>v.slot),slot=['call0','call1','call2'].find(s=>!used.includes(s));
      if(!slot)return;
      const a=luck.span(0,2*Math.PI),r=luck.span(...c.range),h=luck.span(...c.high),turn=luck.span(0,2*Math.PI);
      this.calls.push({slot,x:eye.x+r*Math.cos(a),y:h,z:eye.z+r*Math.sin(a),vx:c.fly*Math.cos(turn),vz:c.fly*Math.sin(turn),left:7.5,gain:1});
      events.push({type:'call',slot,clip:luck.pick(c.clips),gain:level(c.level+luck.span(-4,3)),speed:luck.span(.93,1.07)});
    });
    for(const c of this.calls){c.x+=c.vx*dt;c.z+=c.vz*dt;c.left-=dt}
    this.calls=this.calls.filter(c=>c.left>0);
    const calls=[...this.calls],beds={};
    // Crests that break near the ear. More wind, more of them.
    const wind=env.wind??0,often=clamp(.0016*Math.max(0,wind-4.5)**2,0,1.1);
    for(const i of [0,1]){
      const slot='cap'+i,c=this.crests?.[i];
      if(c){calls.push({slot,x:c.x,y:c.y,z:c.z,gain:1});c.left-=dt;if(c.left<0)this.crests[i]=null}
      else if(often>0&&(this.caps[i]-=dt)<0){
        this.caps[i]=-Math.log(1-luck.next()*.999)/often;
        const a=luck.span(0,2*Math.PI),r=luck.span(8,45),big=luck.next();
        (this.crests??=[])[i]={x:eye.x+r*Math.cos(a),y:.3,z:eye.z+r*Math.sin(a),left:5};
        calls.push({slot,...this.crests[i],gain:1});
        events.push({type:'cap',i,rise:.25+.6*big,fall:.5+1.1*big,gain:level(80+9*big+.5*wind),hz:4200-1700*big});
      }
    }
    for(const [k,db] of Object.entries(life.beds)){
      if(k==='crowd')continue;
      const when=k==='cicada'?day:k==='frogs'||k==='peepers'?1-.6*day*smoothstep(hour,8.5,10.5):1;
      beds[k]=level(db)*when*Math.max(.1,quiet);
    }
    const shore=this.shore(course,place,eye.x,eye.z),lists=place?.lists??{};
    if(shore){
      // The woods stand on the bank. Out on the water they are only a haze.
      const near=1/(1+(shore.d/70)**2);
      for(const k in beds)beds[k]*=.35+.65*Math.sqrt(near);
    }
    if(life.crowd){
      const nearest=(list,x,z)=>list?.length?list.reduce((a,b)=>Math.hypot(b[0]-eye.x,b.at(-1)-eye.z)<Math.hypot(a[0]-eye.x,a.at(-1)-eye.z)?b:a):[x,z];
      const [cx,cz]=nearest(lists.crowd,-60,260),d=Math.max(20,Math.hypot(cx-eye.x,cz-eye.z));
      beds.crowd=level(96)*6/d;
      const [sx,sz]=nearest(lists.speakers,cx-20,cz-60);
      this.talk=(this.talk??luck.span(4,10))-dt;
      if(this.talk<0){this.talk=luck.span(16,42);events.push({type:'call',slot:'speaker',clip:luck.pick(['speaker-0','speaker-1']),gain:level(112),speed:1,cut:2600})}
      calls.push({slot:'speaker',x:sx,y:7,z:sz,gain:1});
    }
    if(life.bells){
      // One tower at a time, one of the three nearest, each with its own bell.
      const towers=lists.bells??life.bells;
      this.toll-=dt;
      if(this.toll<0){
        if(!this.strikes){
          this.strikes=Math.round(luck.span(5,9));
          const near=towers.map((b,i)=>[Math.hypot(b[0]-eye.x,b[2]-eye.z),i]).sort((a,b)=>a[0]-b[0]).slice(0,3);
          this.tower=luck.pick(near)[1];
        }
        this.strikes--;
        this.toll=this.strikes?2.1+.12*(this.tower%5):luck.span(55,130);
        events.push({type:'call',slot:'call2',clip:'bell',gain:level(120),speed:.86+.055*(this.tower*3%7)});
      }
      // Keep the way alive as long as the last stroke may still travel.
      const at=towers[this.tower]??towers[0];
      calls.push({slot:'call2',x:at[0],y:at[1],z:at[2],gain:1});
    }
    return {events,calls,beds,echo:this.echo(life,shore,eye,right)};
  }
  echo(life,shore,eye,right){
    const e=life.echo;
    if(!e)return null;
    const walls=[];
    if(shore){
      // One way back from the nearest bank, a weaker one from the far side.
      const pan=clamp(((shore.x-eye.x)*right.x+(shore.z-eye.z)*right.z)/Math.max(1,shore.d),-.85,.85);
      const near=e.hard*Math.min(1,30/Math.max(12,shore.d));
      walls.push([2*shore.d+6,near,clamp(3600-6*shore.d,500,3400),pan]);
      walls.push([2*shore.d+e.far*.6,near*.35,900,-pan]);
    }else walls.push([e.far,e.hard*.25,700,.4]);
    return {walls,tail:e.wood?[e.wood,1.1,1500]:null};
  }
}
