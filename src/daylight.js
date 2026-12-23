import * as T from 'three';
import {SkyProbe} from './sky-probe.js';

const {clamp,smoothstep,lerp}=T.MathUtils;

// One place for the balance of sun, sky and sea light.
//
// The sky shader is the reference: its clouds and its blue set the unit. The
// sun is scaled so that a surface facing it on a clear day receives about five
// times what the whole sky gives a level deck. The sky light itself is the
// captured sky (sky-probe.js), so its colour and direction follow from what
// is overhead. The hemisphere light only serves devices without half-float
// targets and the X-ray view.
export const solarConstant=6.2;

// Unit vector to the sun, x east, y up, z south. A real place brings its own
// path: hour -> azimuth clockwise from true north and elevation, in radians.
// Without one the simulator's curve applies, highest at 55 degrees.
export function sunPosition(hour,path=null){
  if(path){
    const {azimuth,elevation}=path(hour),flat=Math.cos(elevation);
    return {x:Math.sin(azimuth)*flat,y:Math.sin(elevation),z:-Math.cos(azimuth)*flat};
  }
  const t=(hour-12)*Math.PI/12,elevation=.96*Math.cos(t),flat=Math.cos(elevation);
  const turn=-2.24*clamp(Math.sin(t)*1.13,-1,1);
  return {x:Math.sin(turn)*flat,y:Math.sin(elevation),z:Math.cos(turn)*flat};
}

// Irradiance of the sun at normal incidence. beam: transmission of the clean
// air at this height of the sun, cover: closed cloud or rain, 0 to 1.
export function sunIrradiance(beam,height,cover,out=new T.Vector3()){
  return out.copy(beam).multiplyScalar(solarConstant*smoothstep(height,-.01,.03)*(1-.96*clamp(cover,0,1)));
}

// Irradiance of the sky on a level surface, for code that cannot sample the
// probe. Fitted to readings of the probe over the day.
export function skyIrradiance(height,cloud,cover,out=new T.Vector3()){
  const day=smoothstep(height,-.12,.5),low=1-smoothstep(Math.abs(height),.02,.32);
  out.set(.13+.10*low,.34-.10*low,.88-.52*low).multiplyScalar(day);
  // Broken clouds send more light down than the blue they cover.
  const open=clamp(cloud,0,1)*(1-cover);
  out.x+=open*day*(.62+.22*low);out.y+=open*day*(.66-.10*low);out.z+=open*day*(.66-.28*low);
  return out.lerp(new T.Vector3(.72,.80,.95).multiplyScalar(day),.8*cover).addScalar(.004);
}

// Radiance that leaves deep water: the palette colour is its reflectance.
export function waterRadiance(tint,sun,height,sky,out=new T.Vector3()){
  const s=Math.max(0,height);
  return out.set(
    tint.x*(sun.x*s+sky.x),tint.y*(sun.y*s+sky.y),tint.z*(sun.z*s+sky.z)).multiplyScalar(.26);
}

const moonlight=new T.Vector3(.0083,.0150,.0275);
export class Daylight{
  constructor(sea,renderer){
    this.sea=sea;
    this.sun=new T.Vector3();this.sky=new T.Vector3();this.body=new T.Vector3();
    this.tint=new T.Color();
    // An 8-bit device keeps the painted horizon of the old probe.
    if(sea.format.type===T.HalfFloatType&&renderer?.extensions?.has('EXT_color_buffer_float'))this.probe=new SkyProbe(sea);
    sea.daylight=this;
    sea.relight=()=>this.apply();
  }
  apply(){
    const {sea,sun,sky}=this,u=sea.uniforms,s=sea.conditions;
    const inside=s.xray||u.eyeDepth.value>0;
    if(inside&&this.probe)sea.scene.environmentIntensity=s.xray?.12:.35;
    if(s.xray)return;
    const height=u.sun.value.y,cover=clamp(u.overcast.value,0,1),night=u.night.value,flash=u.flash.value;
    sunIrradiance(u.solarBeam.value,height,cover,sun);
    skyIrradiance(height,u.clearSky.value?0:Math.min(1,.62*u.cloudCover.value),cover,sky);
    // The moon takes over the key light after dusk.
    sun.addScaledVector(moonlight,night*(1-.9*cover));
    sky.x+=night*.0016+flash*1.9;sky.y+=night*.0030+flash*2.2;sky.z+=night*.0072+flash*2.9;
    waterRadiance(u.seaTint.value,sun,height,sky,this.body);
    const strength=Math.max(sun.x,sun.y,sun.z,1.e-6);
    sea.light.color.setRGB(sun.x/strength,sun.y/strength,sun.z/strength);
    sea.light.intensity=strength;
    sea.skyIrradiance=.2126*sky.x+.7152*sky.y+.0722*sky.z;
    if(!this.probe||inside)return;
    sea.skyLight.intensity=0;
    sea.skyLight.color.setRGB(sky.x,sky.y,sky.z).multiplyScalar(1/Math.max(1.e-6,sea.skyIrradiance));
  }
  // Refresh the sky light. Runs before anything lit is drawn.
  render(renderer,paused){
    const {sea,probe}=this;
    if(!probe||sea.conditions.xray)return;
    const s=sea.conditions,u=sea.uniforms;
    const key=[Math.round(u.sun.value.x*60),Math.round(u.sun.value.y*60),s.cloud,s.seed,s.cloudCover,s.cloudDetail,s.cirrus,s.rain,s.haze,
      s.lightning>0,s.clear,s.waterColor,s.clarity,u.flash.value>.02,u.eagleDome.value,!!u.cloudLayer.value,paused?sea.visualTime:0].join('/');
    probe.update(renderer,{sunLight:this.sun,body:this.body,slope:.003+.00512*Math.max(1.5,s.wind),key,paused});
    const scene=sea.scene;
    if(scene.environment!==probe.texture){
      scene.environment=probe.texture;
      scene.environmentRotation.set(0,0,0);
    }
    if(!(u.eyeDepth.value>0))scene.environmentIntensity=1;
  }
  dispose(){this.probe?.dispose()}
}
