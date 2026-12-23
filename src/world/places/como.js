// What only Lake Como has: the true evening sun and the shade of the western
// mountains that climbs the east shore.
import {sunPath} from '../sun-path.js';
import {RidgeShade,ridgeField} from '../ridge-shade.js';

// The mountains that can stand between the sun and the cruise. The sun sets
// behind summits 16 km to the west.
const valley={x:-17000,z:-13500,cols:768,rows:640,cell:36};

export function dress(world,{context:{sea}}){
  sea.sunPath=sunPath(world.facts.sun);
  sea.set?.({});
  const shade=sea.ridgeShade=new RidgeShade(ridgeField(world.ground.tiles,world.ground.n,valley));
  shade.update(sea.uniforms.sun.value);
  return {
    update(){if(sea.uniforms.sun.value.y>-.02)shade.update(sea.uniforms.sun.value)},
    dispose(){shade.dispose();sea.ridgeShade=null;sea.sunPath=null}
  };
}
