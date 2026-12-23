// The scene of a loaded place for one trial, with the interface of CourseScene.
import * as T from 'three';
import {Plants} from './plants.js';

export class WorldScene{
  constructor(world,course,ghost,context){
    this.world=world;this.course=course;this.context=context;
    this.root=new T.Group();
    this.root.name=world.facts.title;
    this.parts=[];
    const {sea}=context,{terrain,flora,trees}=world;
    this.root.add(terrain.attach({sea}));
    if(world.bed)sea.setBed(world.bed);
    if(flora){
      const plants=new Plants(flora,trees,{sea,ground:world.height});
      this.add({root:plants.root,update:(trial,s,camera)=>plants.update(camera,s),dispose:()=>plants.dispose()});
    }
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
  }
}
