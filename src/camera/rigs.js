// Everything the cameras know about one boat. Lengths in metres, hull axes,
// lens angles vertical in degrees, tilts in radians.
//
// pace  top speed in the simulator with stock engines, m/s. The lens is fully open there
// top   highest thing that must stay in the picture, crew included, above the keel
// low   lowest place of the chase lens in boat heights, where 1.2 is too high
// width correction of the chase distance for slim or tiny boats
// tail  0 to 1, how far the chase camera steps out of the rooster tail
const rigs={
  aster:{pace:13.5,top:3.0,tail:0},
  warpath:{pace:36,top:2.35,tail:.3},
  b24:{pace:25,top:1.55,tail:.35},
  aquarama:{pace:25,top:1.95,tail:0},
  sport:{pace:15,top:1.9,tail:.15},
  pwc:{pace:44,top:1.8,tail:0,width:.6,low:.85},
  offshore:{pace:35,top:2.35,tail:.35},
  cat:{pace:25,top:1.95,tail:.35},
  unlimited:{pace:58,top:2.15,tail:1},
  f1:{pace:31,top:1.35,tail:1}
};
export function rigOf(boat){
  return rigs[boat.fleetId]??{pace:9*Math.sqrt(boat.length),top:1.35*boat.height,tail:0};
}
