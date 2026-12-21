import {makeClassic} from './fleet-classic.js';
import {makeBatboat} from './batboat.js';
import {makeRace} from './fleet-race.js';

// Persist the design id separately from the editable hull name, mass and
// hardware. Each selection rebuilds a fresh shell and independent materials.
export const designs=[
  ['warpath','Apache 41 Warpath','Offshore deep V','Twin sterndrives'],
  ['b24','Ocke Mannerfelt B24','V24 stepped deep V','Single sterndrive'],
  ['aquarama','Riva Aquarama Special','Classic runabout','Twin shafts and rudders'],
  ['sport','Sea Ray SPX 190 OB','Open speedboat','Mercury outboard'],
  ['pwc','Sea-Doo RXP-X 325','Personal watercraft','Waterjet'],
  ['offshore','Cigarette 42X','Offshore powerboat','Twin Mercury Racing 860s'],
  ['cat','MTI 340X','Offshore twin catamaran','Twin Mercury Racing 400R'],
  ['unlimited','U-11 Miss FLAV-R-PAC','H1 Unlimited hydroplane','Surface drive approximation'],
  ['f1','DAC F1 · Team Vietnam 1','Single-seat tunnel hull','Mercury racing outboard']
];
export function makeDesign(id){
  if(typeof id!=='string'||!designs.some(d=>d[0]===id))throw Error('Unknown fleet design.');
  const project=id==='b24'?makeBatboat():(['warpath','aquarama','sport','offshore'].includes(id)?makeClassic:makeRace)(id);
  project.boat.fleetId=id;
  return project;
}
