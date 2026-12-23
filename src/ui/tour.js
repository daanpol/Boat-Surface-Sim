// A trip without marks and without a clock: what lies ahead, and a caption
// like a film title when it comes near. Once per place and trip.
import {Way,placesAlong,nextPlace} from '../world/como/guide.js';

const near=600;
export class Tour{
  constructor({line,names}){
    this.way=new Way(line);
    this.places=placesAlong(line,names).map(p=>({...p,note:p.note??''}));
    this.told=new Set();this.next=this.places[0]??null;this.far=0;
  }
  // Returns a place the first time it is near, or null.
  step(x,z){
    const s=this.way.follow(x,z).s,away=p=>Math.hypot(p.x-x,p.z-z);
    this.next=nextPlace(this.places,s);
    this.far=this.next?away(this.next):0;
    const p=this.places.find(q=>!this.told.has(q.name)&&away(q)<near);
    if(!p)return null;
    this.told.add(p.name);
    return p;
  }
}
export const hasTour=course=>!!course?.chart&&!course.laps&&course.chart.names.length>2&&course.chart.line.length>2;
