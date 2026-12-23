import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {sunPosition,sunIrradiance,skyIrradiance,waterRadiance} from '../src/daylight.js';
import {solarTransmission} from '../src/atmosphere.js';

const luma=v=>.2126*v.x+.7152*v.y+.0722*v.z;

test('The sun follows the built-in curve or the path of a real place',()=>{
  const noon=sunPosition(12);
  assert.ok(Math.abs(noon.y-Math.sin(.96))<1e-12&&Math.abs(noon.x)<1e-12&&noon.z>0,'South at noon');
  assert.ok(sunPosition(7).x>0&&sunPosition(17).x<0,'East in the morning, west in the evening');
  for(const hour of [0,5,9.3,16,23]){
    const {x,y,z}=sunPosition(hour);
    assert.ok(Math.abs(Math.hypot(x,y,z)-1)<1e-12);
  }
  // Como at 20:30 in June: just north of west, seven degrees up.
  const evening=sunPosition(20.5,()=>({azimuth:297*Math.PI/180,elevation:7*Math.PI/180}));
  assert.ok(evening.x<-.85&&evening.z<-.4&&Math.abs(evening.y-Math.sin(7*Math.PI/180))<1e-12);
});

test('On a clear day the sun outweighs the whole sky several times, and never after sunset',()=>{
  for(const height of [.35,.6,.82]){
    const sun=sunIrradiance(solarTransmission(height,1),height,0),sky=skyIrradiance(height,0,0);
    const ratio=luma(sun)/luma(sky);
    assert.ok(ratio>5&&ratio<18,'clear sky '+ratio);
    const broken=luma(sun)/luma(skyIrradiance(height,.62,0));
    assert.ok(broken>3&&broken<ratio,'broken clouds '+broken);
  }
  assert.equal(luma(sunIrradiance(solarTransmission(-.05,1),-.05,0)),0);
  const closed=sunIrradiance(solarTransmission(.6,1),.6,1);
  assert.ok(luma(closed)<.06*luma(sunIrradiance(solarTransmission(.6,1),.6,0)),'A closed layer hides the disc');
});

test('Low sun is warm, the shade under it blue, and deep water returns only a few percent',()=>{
  const low=sunIrradiance(solarTransmission(.07,1),.07,0),sky=skyIrradiance(.4,0,0);
  assert.ok(low.x>2*low.z&&sky.z>1.8*sky.x);
  const sun=sunIrradiance(solarTransmission(.6,1),.6,0),body=waterRadiance(new Vector3(.00065,.055,.091),sun,.6,skyIrradiance(.6,.6,0));
  const reflectance=Math.PI*luma(body)/(luma(sun)*.6+luma(skyIrradiance(.6,.6,0)));
  assert.ok(reflectance>.01&&reflectance<.09,'reflectance '+reflectance);
});
