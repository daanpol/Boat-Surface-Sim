// The way round a course as a line of points, for everything that has to know
// where the boat will be in a few seconds: camera places, the television
// director and the helmsman of the attract mode.
import {CatmullRomCurve3,Vector3,MathUtils} from 'three';
import {wrap} from './motion.js';
const {clamp}=MathUtils;

const routes=new WeakMap();
export function routeOf(course){
  if(!course||!(course.chart?.line||course.gates?.length>2))return null;
  if(!routes.has(course))routes.set(course,new Route(course));
  return routes.get(course);
}
function pointsOf({chart,gates}){
  if(chart?.line)return chart.line;
  const curve=new CatmullRomCurve3(gates.map(g=>new Vector3(g.x,0,g.z)),true);
  return curve.getSpacedPoints(Math.max(48,gates.length*14)).slice(0,-1).map(p=>[p.x,p.z]);
}
export class Route{
  constructor(course){
    const p=this.points=pointsOf(course),n=p.length;
    this.at=[0];
    for(let i=0;i<n;i++){const a=p[i],b=p[(i+1)%n];this.at.push(this.at[i]+Math.hypot(b[0]-a[0],b[1]-a[1]))}
    this.length=this.at[n];
  }
  // Metres along the line of the point nearest to x, z.
  locate(x,z){
    const p=this.points,n=p.length;
    let best=Infinity,s=0;
    for(let i=0;i<n;i++){
      const a=p[i],b=p[(i+1)%n],dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz||1;
      const t=clamp(((x-a[0])*dx+(z-a[1])*dz)/l,0,1),d=(a[0]+t*dx-x)**2+(a[1]+t*dz-z)**2;
      if(d<best){best=d;s=this.at[i]+t*Math.sqrt(l)}
    }
    this.off=Math.sqrt(best);
    return s;
  }
  point(s,out={}){
    s=((s%this.length)+this.length)%this.length;
    let a=0,b=this.points.length;
    while(b-a>1){const m=(a+b)>>1;if(this.at[m]>s)b=m;else a=m}
    const p=this.points[a],q=this.points[b%this.points.length],l=this.at[a+1]-this.at[a]||1,t=(s-this.at[a])/l;
    out.x=p[0]+t*(q[0]-p[0]);out.z=p[1]+t*(q[1]-p[1]);out.heading=Math.atan2(q[0]-p[0],p[1]-q[1]);
    return out;
  }
  // Mean turn of the line per metre over a stretch, clockwise positive.
  bend(s,run){return wrap(this.point(s+run,ahead).heading-this.point(s,back).heading)/run}
}
const ahead={},back={};

// Where the boat will be in t seconds. A recording knows it exactly. On a
// course it follows the line and keeps its distance from it, elsewhere it
// goes on turning as now.
export function forecast(track,course,recorded){
  if(recorded)return (t,out={})=>recorded(track.time+t,out);
  const route=routeOf(course);
  if(route){
    const s=route.locate(track.x,track.z),here=route.point(s);
    const side=(track.x-here.x)*Math.cos(here.heading)+(track.z-here.z)*Math.sin(here.heading);
    if(Math.abs(side)<90&&Math.cos(track.path-here.heading)>.3)return (t,out={})=>{
      route.point(s+Math.max(3,track.speed)*t,out);
      const k=side*Math.exp(-t/9);
      out.x+=k*Math.cos(out.heading);out.z+=k*Math.sin(out.heading);
      return out;
    };
  }
  return (t,out={})=>{
    // Nobody circles for ever. The turn fades within three seconds.
    const a=track.path+track.turn*1.5*(1-Math.exp(-t/3))*.5,d=track.speed*t;
    out.x=track.x+d*Math.sin(a);out.z=track.z-d*Math.cos(a);out.heading=a;
    return out;
  };
}
