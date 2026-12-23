// The displays of the fleet by name. See design/CONTRACT.md 6.4 for the meshes
// that carry them: screen_<page> with the extras page and px.
import {Screen} from './screen.js';
import {garminEngine,garminNav} from './garmin.js';
import {vesselView,vesselView4} from './mercury.js';
import {raymarineChart,raymarineSonar,p70} from './raymarine.js';
import {evc} from './volvo.js';

export const pages={garmin_engine:garminEngine,garmin_nav:garminNav,vesselview:vesselView,vesselview4:vesselView4,
  raymarine_chart:raymarineChart,raymarine_sonar:raymarineSonar,p70,evc};
const alias={raymarine:'raymarine_chart'};
export const pageName=page=>Object.hasOwn(pages,page)?page:Object.hasOwn(alias,page)&&Object.hasOwn(pages,alias[page])?alias[page]:'garmin_engine';

// id: boat of the fleet, it decides units and ranges. side: 0 port, 1 starboard,
// for devices that exist once per engine (evc). See Screen for draw() and dispose().
export function createScreen(page,{px,id='',side=0}={}){
  const name=pageName(page);
  return new Screen(name,pages[name],{px:px??pages[name].px,id,side});
}
