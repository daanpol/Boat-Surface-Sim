// What only Lake Como has: the shade of the western mountains that climbs the
// east shore in the evening.
import {RidgeShade,ridgeField} from '../ridge-shade.js';
import {Guide} from '../como/guide.js';

// The mountains that can stand between the sun and the cruise. The sun sets
// behind summits 16 km to the west.
const valley={x:-17000,z:-13500,cols:768,rows:640,cell:36};

export function dress(world,scene){
  const {sea}=scene.context,sun=sea.uniforms.sun.value;
  // Summer haze fills the valley to the summits: extinction at the water, scale height.
  sea.placeAir={extinction:9e-5,height:900};
  const shade=sea.ridgeShade=new RidgeShade(ridgeField(world.ground.tiles,world.ground.n,valley));
  shade.update(sun);
  scene.add({
    update(){if(sun.y>-.02)shade.update(sun)},
    dispose(){shade.dispose();sea.ridgeShade=null;sea.placeAir=null}
  });
  scene.add(new Guide(scene.course.chart,sea));
}
