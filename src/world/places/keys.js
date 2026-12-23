// What only the Keys have: birds of the flats and the bridge, rows of crab pots.
import {Birds} from '../birds.js';
import {CrabPots} from '../pots.js';

export function dress(world,scene){
  const {sea}=scene.context,{line}=scene.course.chart;
  // Fishermen keep out of the racing lane, and pots stand in two to seven metres.
  const free=(x,z)=>{
    const y=world.height(x,z);
    return y<-1.8&&y>-7.5&&line.every(([a,b])=>Math.hypot(a-x,b-z)>45);
  };
  scene.add(new CrabPots([
    {x:-700,z:-110,heading:4.6,count:26,spacing:34},{x:-1500,z:170,heading:4.35,count:18,spacing:36},
    {x:-1900,z:760,heading:4.2,count:14,spacing:30},{x:-2300,z:2350,heading:2.4,count:18,spacing:34},
    {x:-900,z:3010,heading:1.6,count:26,spacing:36},{x:200,z:3000,heading:1.1,count:18,spacing:34},
    {x:760,z:1900,heading:0,count:16,spacing:32},{x:330,z:700,heading:6.1,count:12,spacing:28}
  ],free));
  scene.add(new Birds([
    {kind:'line',x:-1500,z:420,y:1.7,heading:4.45,r:1500,count:7,speed:9.5,size:1,flap:1},
    {kind:'line',x:-300,z:2700,y:2.6,heading:1.4,r:1700,count:5,speed:10,size:1,flap:1},
    {kind:'line',x:350,z:600,y:1.8,heading:6.1,r:900,count:6,speed:9,size:1,flap:1},
    {kind:'circle',x:-2900,z:1770,y:26,r:38,count:14,speed:8,size:.55,flap:.8},
    {kind:'circle',x:-1450,z:1290,y:24,r:55,count:16,speed:8,size:.55,flap:.8},
    {kind:'circle',x:500,z:1100,y:18,r:42,count:12,speed:8,size:.55,flap:.8},
    {kind:'circle',x:-1200,z:1000,y:120,r:90,count:3,speed:11,size:1.05,flap:.1}
  ],sea));
}
