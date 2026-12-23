// Real places. A course with map data gets a World built from the embedded
// terrain. Until its data exists the original stylised scenery is used.
import {hasAsset} from '../assets.js';
import {CourseScene} from '../course-scene.js';

const ready=new Map();
export const courseData=id=>ready.get(id);
export async function prepareCourse(course,renderer){
  if(ready.has(course.id)||!hasAsset('world/'+course.id+'/world.json'))return;
  const {loadWorld}=await import('./world.js');
  ready.set(course.id,await loadWorld(course,renderer));
}
export function makeCourseScene(course,ghost,context){
  const data=courseData(course.id);
  return data?data.scene(course,ghost,context):new CourseScene(course,ghost);
}
