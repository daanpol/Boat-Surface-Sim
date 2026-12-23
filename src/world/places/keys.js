// What only the Keys have: birds of the flats and the bridge.
import {Birds} from '../birds.js';

export function dress(world,scene){
  const {sea}=scene.context;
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
