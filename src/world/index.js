// Real places. A course with map data gets a World built from the embedded
// terrain. Until its data exists the original stylised scenery is used.
import {hasAsset} from '../assets.js';
import {CourseScene} from '../course-scene.js';

let ready=null;             // one place at a time: maps are large
export const courseData=id=>ready?.course.id===id?ready:undefined;

export async function prepareCourse(course,renderer,progress){
  if(courseData(course.id)||!hasAsset('world/'+course.id+'/world.json'))return;
  const {loadWorld}=await import('./world.js');
  const next=await loadWorld(course,renderer,progress);
  // The old scene can still be on screen while the next place loads.
  const old=ready;
  ready=next;
  if(old)old.retired=true;
  if(old&&!old.shown)old.dispose();
}
export function makeCourseScene(course,ghost,context){
  const data=courseData(course.id);
  if(!data)return new CourseScene(course,ghost);
  const scene=data.scene(course,ghost,context),dispose=scene.dispose;
  data.shown=true;
  scene.dispose=function(){
    dispose.call(this);
    data.shown=false;
    if(data.retired)data.dispose();
  };
  return scene;
}
