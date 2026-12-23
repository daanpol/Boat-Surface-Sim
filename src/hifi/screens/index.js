// The displays of the fleet by name. See design/CONTRACT.md 6.4 for the meshes
// that carry them: screen_<page> with the extras page and px.
import {Screen} from './screen.js';
import {garminEngine,garminNav} from './garmin.js';
import {gpsmapMono} from './gpsmap.js';
import {vesselView,vesselView4} from './mercury.js';
import {raymarineChart,raymarineSonar,p70} from './raymarine.js';
import {evc} from './volvo.js';
import {seaDoo} from './seadoo.js';
import {aimF1,aimH1} from './aim.js';
import {simrad} from './simrad.js';
import {livorsiTrim,stopwatch,fusion} from './small.js';

export const pages={garmin_nav:garminNav,garmin_engine:garminEngine,vesselview:vesselView,vesselview4:vesselView4,raymarine_chart:raymarineChart,
  raymarine_sonar:raymarineSonar,evc,p70,seadoo:seaDoo,aim_f1:aimF1,aim_h1:aimH1,simrad,gpsmap_mono:gpsmapMono,livorsi_trim:livorsiTrim,stopwatch,fusion};
const alias={raymarine:'raymarine_chart'};
// A model with a page that nobody drew still gets a working display.
export const pageName=page=>Object.hasOwn(pages,page)?page:Object.hasOwn(alias,page)?alias[page]:'garmin_engine';

// id: boat of the fleet, it decides units and ranges. side: 0 port, 1 starboard,
// for devices that exist once per engine (evc). See Screen for draw() and dispose().
export function createScreen(page,{px,id='',side=0}={}){
  const name=pageName(page);
  return new Screen(name,pages[name],{px:px??pages[name].px,id,side});
}
