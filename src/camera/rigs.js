// Everything the cameras know about one boat. Lengths in metres, hull axes,
// lens angles vertical in degrees, tilts in radians.
//
// pace  speed at which the lens is fully open, m/s
// top   highest thing that must stay in the picture, crew included, above the keel
// width correction of the chase distance for slim or tiny boats
// tail  0 to 1, how far the chase camera steps out of the rooster tail
const rigs={
  aster:{pace:21,top:3.0,tail:0},
  warpath:{pace:36,top:2.35,tail:.3},
  b24:{pace:33,top:1.55,tail:.35},
  aquarama:{pace:22,top:1.95,tail:0},
  sport:{pace:23,top:1.9,tail:.15},
  pwc:{pace:29,top:1.8,tail:0,width:.8},
  offshore:{pace:40,top:2.35,tail:.35},
  cat:{pace:50,top:1.95,tail:.35},
  unlimited:{pace:72,top:2.15,tail:1},
  f1:{pace:52,top:1.35,tail:1}
};
export function rigOf(boat){
  return rigs[boat.fleetId]??{pace:9*Math.sqrt(boat.length),top:1.35*boat.height,tail:0};
}
