// One boat under fixed light, without the sea. A tool for captures and look
// development, started by tools/showroom.mjs. It is not part of the game.
import * as T from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {configureYard} from '../shipyard.js';
import {loadFleetMesh,prepareBoat} from '../fleet-models.js';
import {makeDesign} from '../fleet.js';
import {makeVessel} from '../vessel.js';
import {Drives,makeDrive} from '../drives.js';
import {powertrain} from '../powertrain.js';
import {finishMaterial,setFinish} from './materials.js';
import {prepareMaterials} from './detail-maps.js';

const canvas=document.createElement('canvas');
document.body.append(canvas);
const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
renderer.toneMapping=T.ACESFilmicToneMapping;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,16/9,.02,4000);
configureYard(loadFleetMesh);

// Photographed skies with the measured sun taken out: the disc comes from the
// directional light. Below the horizon lies a dark sea that mirrors the sky.
const skies={
  sun:{file:'kloofendal_48d_partly_cloudy_puresky',size:'4k',sun:[.5544,.7417,.3776],colour:[1,.97,.9],power:3.3,gain:1.05,hour:14},
  dusk:{file:'table_mountain_2_puresky',size:'4k',sun:[.6402,.1266,.7577],colour:[1,.62,.3],power:2.1,gain:1,hour:18.6,exposure:1.25},
  overcast:{file:'overcast_soil_puresky',size:'1k',sun:[.8,.57,-.17],colour:[1,1,1],power:0,gain:1.15,hour:12},
  night:{file:'table_mountain_2_puresky',size:'1k',sun:[.64,.5,.75],colour:[.5,.65,1],power:.12,gain:.03,hour:23,exposure:2.2},
  studio:{file:'photo_studio_loft_hall',size:'1k',sun:[.3,.8,.5],colour:[1,1,1],power:.6,gain:1,hour:12,room:true}
};
const sunLight=new T.DirectionalLight();
sunLight.castShadow=true;sunLight.shadow.mapSize.set(4096,4096);sunLight.shadow.bias=-.0002;sunLight.shadow.normalBias=.006;
scene.add(sunLight,sunLight.target);
const pmrem=new T.PMREMGenerator(renderer);
const quadCam=new T.OrthographicCamera(-1,1,1,-1,0,1);
const full=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
let environment;
async function light(name){
  const sky=skies[name];
  const hdr=await new HDRLoader().loadAsync('/hdri/'+sky.file+'/'+sky.file+'_'+sky.size+'.hdr');
  const target=new T.WebGLRenderTarget(4096,2048,{type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false});
  const mat=new T.ShaderMaterial({uniforms:{hdr:{value:hdr},gain:{value:sky.gain},room:{value:!!sky.room}},
    vertexShader:'varying vec2 p;void main(){p=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 p;uniform sampler2D hdr;uniform float gain;uniform bool room;
      vec3 look(vec2 q){vec3 c=texture2D(hdr,q).rgb;float m=max(c.r,max(c.g,c.b));return gain*c*min(1.,14./max(m,.001));}
      void main(){
        vec3 c=look(p);
        if(!room&&p.y<.5){
          float down=(.5-p.y)*3.14159;
          float f=.02+.98*pow(1.-sin(down),5.);
          c=mix(gain*vec3(.012,.045,.062),look(vec2(p.x,.5+.86*(.5-p.y)+.03)),f*.75);
        }
        gl_FragColor=vec4(c,1.);
      }`,depthTest:false,depthWrite:false,toneMapped:false});
  renderer.setRenderTarget(target);renderer.render(new T.Mesh(full,mat),quadCam);renderer.setRenderTarget(null);
  target.texture.mapping=T.EquirectangularReflectionMapping;
  environment?.dispose();environment=pmrem.fromEquirectangular(target.texture);
  scene.environment=environment.texture;scene.background=target.texture;scene.environmentIntensity=1;
  sunLight.color.setRGB(...sky.colour);sunLight.intensity=sky.power;
  renderer.toneMappingExposure=sky.exposure??1;
}
// A dark sea, so that the boat does not float in the air.
const water=new T.Mesh(new T.PlaneGeometry(900,900,1,1).rotateX(-Math.PI/2),new T.MeshStandardMaterial({color:0x0a2a34,roughness:.07,metalness:0}));
water.material.onBeforeCompile=s=>{
  s.vertexShader='varying vec3 at;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nat=transformed;');
  s.fragmentShader='varying vec3 at;\n'+s.fragmentShader.replace('#include <normal_fragment_maps>',`
    vec2 q=at.xz,g=vec2(0.);float a=.028,f=1.7,far=1./(1.+.0004*dot(vViewPosition,vViewPosition));
    for(int i=0;i<7;i++){float t=float(i)*2.4;vec2 d=vec2(cos(t),sin(t));g+=d*a*cos(dot(q,d)*f+t*3.1+1.3*sin(dot(q,d.yx)*f*.37));f*=1.55;a*=.83;}
    normal=normalize(mat3(viewMatrix)*normalize(vec3(-g.x*far,1.,-g.y*far)));`);
};
water.receiveShadow=true;
scene.add(water);

const calm={sample(x,z,o){o.h=o.vx=o.vy=o.vz=0;return o},time:0};
const env={hour:14,finishes:{},ao:1,contactAO:1},input={throttle:0,steer:0,lateral:0,bucket:0,trim:0,flap:0};
let group,drives,boat,body,time=0;
// Every finish on a ball and a tile, UV coordinates in metres.
const swatches=[['paint',0x0b2a6b,.05],['paint_metallic',0x9aa3ad,.05],['paint_flake',0xb01020,.05],['paint_pearl',0xe8e6df,.05],['paint_satin',0x2a2c30,.4],['gelcoat',0xe9e7df,.12],
  ['carbon',0x141518,.05],['carbon_forged',0x1a1b1e,.05],['carbon_kevlar',0x7a7345,.4],['mahogany',0x6b2f16,.05],['teak_deck',0xbca785,.75],['teak',0x9a7650,.7],
  ['leather_vinyl',0xe6e3da,.5],['leather_hide',0x101012,.45],['leather_alcantara',0x1c1d20,.9],['leather_perforated',0x8a1c1c,.5],['fabric_weave',0x77766f,.9],['fabric_webbing',0x15161a,.8],
  ['fabric_carpet',0x4a4c52,.95],['rubber_eva',0x24272c,.85],['rubber_ribbed',0x121315,.6],['plastic',0x17181a,.6],['plastic_gloss',0x08080a,.06],['plastic_satin',0x1b1c1f,.42],
  ['chrome',0xc4c6c8,.05,1],['alloy_polished',0xd0d2d4,.12,1],['alloy_brushed',0xb4b6b8,.32,1],['alloy_cast',0x8d9094,.5,1],['alloy_anodised',0x1a3fae,.3,1],['alloy_machined',0xc0c2c4,.25,1],
  ['nonskid_pebble',0xdedcd4,.6],['nonskid_diamond',0xdfddd5,.6],['nonskid_star',0x56555d,.7],['suit',0x1b3f8a,.8],['skin',0xb98363,.5],['paint',0xf2f2ee,.05]];
function sampleBoard(){
  const root=new T.Group(),weather={value:new T.Vector4()};
  swatches.forEach(([name,color,roughness,metalness=0],i)=>{
    const mat=finishMaterial(name,{color:new T.Color(color),roughness,metalness,weather});
    const x=(i%9-4)*.15,y=.62+(1-Math.floor(i/9)+.5)*.17,R=.055;
    const ball=new T.SphereGeometry(R,96,64),tile=new T.PlaneGeometry(.12,.05);
    for(const [g,u,v] of [[ball,Math.PI*2*R,Math.PI*R],[tile,.12,.05]]){const a=g.attributes.uv;for(let k=0;k<a.count;k++)a.setXY(k,a.getX(k)*u,a.getY(k)*v)}
    const a=new T.Mesh(ball,mat),b=new T.Mesh(tile,mat);
    a.position.set(x,y,0);b.position.set(x,y-.078,.045);b.rotation.x=-.9;
    for(const m of [a,b]){m.castShadow=m.receiveShadow=true;root.add(m)}
  });
  root.weather=weather;
  return root;
}
async function load(id){
  if(id==='swatches'){
    if(group){scene.remove(group);drives.dispose()}
    group=sampleBoard();scene.add(group);boat={beam:1,length:1.4,designDraft:.05,group};
    drives=new Drives(new T.Group());body={pos:new T.Vector3(),v:new T.Vector3(),omega:new T.Vector3(),q:new T.Quaternion(),cg:new T.Vector3(),mass:1,rho:1025,length:1,stats:{surge:0}};
    drives.rebuild([],boat);time=0;
    return;
  }
  await prepareBoat(id);
  if(group){scene.remove(group);drives.dispose()}
  const design=id==='aster'?{boat:makeVessel()}:makeDesign(id);
  ({boat}=design);group=boat.group;
  const items=design.items??[-.61,.61].map(x=>({...makeDrive('stern',boat),x,hp:260}));
  scene.add(group);
  drives=new Drives(group);drives.rebuild(items,boat);
  body={pos:new T.Vector3(...boat.cg),v:new T.Vector3(),omega:new T.Vector3(),q:new T.Quaternion(),cg:new T.Vector3(...boat.cg),
    mass:boat.mass,rho:1025,length:boat.length,stats:{surge:0}};
  powertrain(drives).reset();time=0;
}
// Runs the powertrain and the helm for a few seconds. The boat stays level at
// the origin. Only its instruments feel the attitude and the speed.
function run(seconds,{speed=0,heel=0,pitch=0,heading=0,...controls}={}){
  Object.assign(input,controls);
  const q=new T.Quaternion().setFromEuler(new T.Euler(pitch*Math.PI/180,-heading*Math.PI/180,-heel*Math.PI/180,'YXZ')),level=new T.Quaternion();
  body.v.set(0,0,-speed);body.stats.surge=speed;
  for(let i=0;i<Math.max(1,seconds*60);i++){
    body.q.copy(level);drives.update(1/60,body,calm,input);
    powertrain(drives).step(1/60,input,body);
    time+=1/60;body.q.copy(q);
    group.helmRig?.update(body,input,drives,boat,env,time,true,{});
  }
  body.q.copy(level);
}
const cams={
  bow:{pos:[4.4,2.3,-6.4],look:[0,.7,-.6],fov:38},side:{pos:[9.5,1.7,-1],look:[0,.8,0],fov:40},stern:{pos:[4.6,2.6,7.6],look:[0,.7,1.4],fov:40},
  board:{pos:[0,.86,1.62],look:[0,.68,0],fov:30},
  top:{pos:[2.5,8.5,1.5],look:[0,.6,0],fov:44},paint:{pos:[2.3,1.6,-2.4],look:[.7,.95,-1.6],fov:30}
};
function aim({cam='bow',pos,look,fov,yaw=0,pitch=-.26}){
  if(cam==='helm'&&!pos){
    camera.position.set(...group.helmRig?.eye??[0,1.6,.5]);camera.rotation.set(pitch,yaw,0,'YXZ');camera.fov=fov??68;
    return;
  }
  const c={...cams[cam]??cams.bow,...pos?{pos}:{},...look?{look}:{},...fov?{fov}:{}};
  camera.position.set(...c.pos);camera.up.set(0,1,0);camera.lookAt(new T.Vector3(...c.look));camera.fov=c.fov;
}
function shine(name,span){
  const {camera:eye}=sunLight.shadow,close=span&&group.helmRig;
  if(close)sunLight.target.position.set(...group.helmRig.eye);else sunLight.target.position.set(0,.5,0);
  sunLight.position.copy(sunLight.target.position).add(new T.Vector3(...skies[name].sun).multiplyScalar(40));
  span??=boat.length*.62;
  Object.assign(eye,{left:-span,right:span,bottom:-span,top:span,far:90});eye.updateProjectionMatrix();
}
window.show=async o=>{
  const {boat:id='cat',light:name='sun',width=1600,height=900,sea=true,finishes={},wet=0,drops=0,control={},seconds=2}=o;
  renderer.setPixelRatio(1);renderer.setSize(width,height,false);camera.aspect=width/height;
  await prepareMaterials(renderer);
  if(window.loaded!==id){await load(id);window.loaded=id}
  if(window.lit!==name){await light(name);env.hour=skies[name].hour;window.lit=name}
  env.finishes=finishes;
  run(seconds,control);
  const {wetness}=group.helmRig??{};
  if(wetness)wetness.reset(wet,drops);else group.weather?.value.set(wet,drops,0,0);
  group.lightsAtDusk?.(T.MathUtils.smoothstep(Math.abs(env.hour-12),5,6.65));
  scene.traverse(m=>{for(const mat of [m.material].flat())if(mat)setFinish(mat,env)});
  water.visible=sea&&!skies[name].room;water.position.y=o.level??boat.designDraft??.42;
  aim(o);shine(name,o.shadow);
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  group.helmRig?.view?.(camera);
  if(o.eval)new Function(o.eval)();
  // The first pictures compile programs and upload the screens.
  for(let i=0;i<3;i++){run(.05,control);renderer.info.autoReset=false;renderer.info.reset();renderer.render(scene,camera)}
  const {calls,triangles}=renderer.info.render;
  return {calls,triangles,programs:renderer.info.programs.length,textures:renderer.info.memory.textures,near:!!group.helmRig?.near};
};
Object.assign(window,{T,scene,camera,renderer,room:{get group(){return group},get boat(){return boat},get drives(){return drives},get body(){return body},env,run}});
window.ready=true;
