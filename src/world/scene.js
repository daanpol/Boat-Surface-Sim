// The scene of a loaded place for one trial, with the interface of CourseScene.
import * as T from 'three';

export class WorldScene{
  constructor(world,course,ghost,context){
    this.world=world;this.course=course;this.context=context;
    this.root=new T.Group();
    this.root.name=world.facts.title;
    this.parts=[];this.marks=[];
    const {sea}=context;
    this.root.add(world.terrain.attach({sea}));
    if(world.bed)sea.setBed?.(world.bed);
  }
  update(trial,sea,visible){
    this.root.visible=visible;
    if(!visible)return;
    for(const part of this.parts)part.update(trial,sea,this.context.camera);
  }
  dispose(){
    this.root.removeFromParent();
    for(const part of this.parts)part.dispose?.();
    this.context.sea.setBed?.(null);
  }
}
