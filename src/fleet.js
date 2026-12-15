import {makeClassic} from './fleet-classic.js';
import {makeRace} from './fleet-race.js';

// Persist the design id separately from the editable hull name, mass and
// hardware. Each selection rebuilds a fresh shell and independent materials.
export const designs=[
  ['warpath','Apache 41 Warpath','Offshore deep V','Twin sterndrives'],
  ['aquarama','Riva Aquarama','Classic runabout','Twin shafts and rudders'],
  ['sport','Sport 19','Open speedboat','Mercury outboard'],
  ['pwc','Water scooter','Personal watercraft','Waterjet'],
  ['offshore','Vortex 38','Offshore powerboat','Twin Arneson surface drives'],
  ['cat','Offshore tunnel cat','Tunnel catamaran','Twin Mercury outboards'],
  ['unlimited','Unlimited hydroplane','Turbine hydroplane','Surface drive approximation'],
  ['f1','F1 tunnel racer','Single-seat tunnel hull','Mercury racing outboard']
];
export function makeDesign(id){
  if(typeof id!=='string'||!designs.some(d=>d[0]===id))throw Error('Unknown fleet design.');
  const project=(['warpath','aquarama','sport','offshore'].includes(id)?makeClassic:makeRace)(id);
  project.boat.fleetId=id;
  return project;
}
