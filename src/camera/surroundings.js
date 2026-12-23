// Solid things near the lens: piers, trees and bridge decks of a course, land
// and sea. Pure geometry, the boat's own collisions live in courses.js.
import {MathUtils} from 'three';
const {clamp}=MathUtils;

// Distance in plan from a round pile {x,z,r} or a block {x,z,w,l,heading}.
function away(o,x,z){
  const dx=x-o.x,dz=z-o.z;
  if(o.r!==undefined)return Math.hypot(dx,dz)-o.r;
  const s=Math.sin(o.heading),c=Math.cos(o.heading);
  const along=Math.abs(dx*s-dz*c)-o.l/2,across=Math.abs(dx*c+dz*s)-o.w/2;
  return Math.hypot(Math.max(0,along),Math.max(0,across))+Math.min(0,Math.max(along,across));
}
const low=o=>o.y0??-Infinity,high=o=>o.y1??(o.y0===undefined?Infinity:o.y0+2);

export class Surroundings{
  constructor(course,ground){
    this.course=course;this.ground=ground;this.sample={};this.near=null;
    this.solids=[...(course?.solids??[]),...(course?.trees??[]).map(([x,z])=>({x,z,r:1.1}))];
  }
  // Only what lies within reach of the cameras around this place.
  list(x,z){
    if(!this.near||Math.hypot(x-this.near.x,z-this.near.z)>60)
      this.near={x,z,solids:this.solids.filter(o=>away(o,x,z)<260)};
    return this.near.solids;
  }
  // Free share of the way from the boat to the lens at one height.
  reach(ax,az,bx,bz,y,margin=.9){
    const l=Math.hypot(bx-ax,bz-az);
    let free=1;
    for(const o of this.list(ax,az)){
      if(low(o)>y+1||high(o)<y-1)continue;
      for(let t=0;t<l;){
        const d=away(o,ax+(bx-ax)*t/l,az+(bz-az)*t/l)-margin;
        // The boat may brush past a pier itself. Start clear of it.
        if(d<=0&&t>.5){free=Math.min(free,t/l);break}
        t+=Math.max(.25,Math.abs(d));
      }
    }
    return free;
  }
  // Height that clears every deck, pier and tree under a flying camera. It
  // rises long before the obstacle, so an aircraft climbs and does not jump.
  over(x,z,run=70,margin=7){
    let y=-Infinity;
    for(const o of this.list(x,z)){
      const top=high(o)===Infinity?6:high(o),d=away(o,x,z);
      if(d<run){const k=clamp(d/run,0,1);y=Math.max(y,(top+margin)*(1-k*k*(3-2*k)))}
    }
    return y;
  }
  land(x,z,sea){
    return Math.max(this.ground?.height?.(x,z)??-Infinity,sea?.bedHeight?.(x,z)??-Infinity);
  }
  // Water or ground under one point.
  floor(x,z,sea){
    return Math.max(sea?.sample(x,z,this.sample).h??0,this.land(x,z,sea));
  }
}
