// What only Lake Washington has: the sun of race Sunday over Seattle.
import {sunPath} from '../sun-path.js';

export function dress(world,scene){
  const {sea}=scene.context;
  sea.sunPath=sunPath(world.facts.sun);
  sea.set?.({});
  scene.add({dispose(){sea.sunPath=null}});
}
