// The scene of a loaded place for one trial, with the interface of CourseScene.
import * as T from 'three';
import {Plants} from './plants.js';
import {RaceMarks} from './buoys.js';
import {PaceBoat} from './pace-boat.js';
import {makeCanopy} from './canopy.js';
import {Structures} from './structures.js';
import {sunPath} from './sun-path.js';
import {dress as dressKeys} from './places/keys.js';
import {dress as dressComo} from './places/como.js';

// Gear that only one place has.
const dressers={keys:dressKeys,como:dressComo};

export class WorldScene{
  constructor(world,course,ghost,context){
    this.world=world;this.course=course;this.context=context;
    this.root=new T.Group();
    this.root.name=world.facts.title;
    this.root.userData.world={part:world,scene:this};       // for developer tools
    this.parts=[];
    const {sea,renderer}=context,{terrain,flora,trees,facts}=world;
    // The sun of the real day at the real place.
    if(facts.sun){sea.sunPath=sunPath(facts.sun);sea._sunlight()}
    const canopy=facts.canopy?this.add(makeCanopy(renderer)):undefined;
    this.root.add(terrain.attach({sea,canopy}));
    if(world.bed)sea.setBed(world.bed);
    if(flora){
      const plants=new Plants(flora,trees,{sea,ground:world.height});
      this.add({root:plants.root,update:(trial,s,camera)=>plants.update(camera,s),dispose:()=>plants.dispose()});
    }
    if(world.kit){
      const built=this.built=new Structures(world.kit,world.lists,{sea,ground:world.height,course:course.chart?.line??[]});
      let time=0,last=performance.now();
      this.add({root:built.root,dispose:()=>built.dispose(),update:(trial,s,camera)=>{
        const now=performance.now();time+=Math.min(.1,(now-last)/1000);last=now;
        // Lamps ask the sun, not the clock: hours of the structures kit with dusk at 18.1 to 18.9.
        const low=T.MathUtils.clamp((.075-s.uniforms.sun.value.y)/.11,0,1);
        built.update(camera,s,time,{hour:18.1+.8*low});
      }});
    }
    if(course.gates.length)this.add(new RaceMarks(course));
    if(ghost)this.add(new PaceBoat(ghost,sea));
    dressers[course.id]?.(world,this);
  }
  // A part is {root?, update(trial,sea,camera)?, dispose()?}.
  add(part){
    this.parts.push(part);
    if(part.root)this.root.add(part.root);
    return part;
  }
  update(trial,sea,visible){
    this.root.visible=visible;
    if(!visible)return;
    for(const part of this.parts)part.update?.(trial,sea,this.context.camera);
  }
  dispose(){
    this.root.removeFromParent();
    for(const part of this.parts)part.dispose?.();
    this.context.sea.setBed(null);
    this.context.sea.sunPath=null;
  }
}
