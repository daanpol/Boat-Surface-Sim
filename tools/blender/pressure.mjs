// Prints the closed pressure hull of one boat as JSON: {id, length, beam, draft, triangles:[x,y,z,...]}.
// The visible skin has to follow this shape under water. kf.legacy.pressure() calls it.
//   node tools/blender/pressure.mjs cat
import {makeVessel} from '../../src/vessel.js';
import {makeDesign} from '../../src/fleet.js';

const id=process.argv[2];
const made=id==='aster'?makeVessel():makeDesign(id),boat=made.boat??made;
process.stdout.write(JSON.stringify({id,length:boat.length,beam:boat.beam,mass:boat.mass,cg:boat.cg,
  triangles:[...boat.triangles].map(v=>+v.toFixed(5))}));
