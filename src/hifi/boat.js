// Put one prepared boat into the vessel group: exterior and helm from their
// glTF files, materials by name, levels per pass, a living helm.
import {Box3,Color,DoubleSide,FrontSide,Group,MeshBasicMaterial,MeshPhysicalMaterial,Vector3} from 'three';
import {instantiate} from './parts.js';
import {finishMaterial,weatherState} from './materials.js';
import {glassMaterial} from './glass.js';
import {finishOf} from './surfaces.js';
import {Levels} from './lod.js';
import {HelmRig} from './helm.js';

const lampColours={red:0xff2a18,green:0x1dff62,white:0xfff1d6,amber:0xffa21a,blue:0x2f7dff};

// One set of materials per boat: user edits, wetness and X-ray belong to a boat,
// textures and programs are shared.
class MaterialKit{
  constructor(id){
    this.id=id;this.weather=weatherState();this.made=new Map();this.lamps=[];this.screens=[];
    this.make=this.make.bind(this);
  }
  make(part,node){
    const {name,material:source,geometry}=part,{look}=finishOf(name);
    if(/^proxy/.test(name))return this.once('proxy',()=>new MeshBasicMaterial({visible:false}));
    if(look.screen)return this.screen(node);
    if(look.lamp&&/^lamp_/.test(node.name))return this.lamp(node.name.slice(5),look.colour,source);
    const has=k=>geometry.attributes[k]!==undefined,key=[name,has('color'),has('uv')].join();
    return this.once(key,()=>this.finish(name,look,source,has('color'),!has('uv')));
  }
  once(key,build){
    if(!this.made.has(key))this.made.set(key,build());
    return this.made.get(key);
  }
  finish(name,look,source,contact,box){
    const s=source??new MeshPhysicalMaterial(),side=s.side===DoubleSide?DoubleSide:FrontSide;
    if(look.glass)return glassMaterial(name,look,{color:s.color.clone(),opacity:s.opacity,roughness:s.roughness,side});
    const maps={};
    for(const key of ['map','normalMap','aoMap','roughnessMap','metalnessMap'])if(s[key])maps[key]=s[key];
    if(s.normalMap)maps.normalScale=s.normalScale.clone();
    const mat=finishMaterial(name,{color:s.color.clone(),roughness:s.roughness,metalness:s.metalness,...maps,side,contact,box,weather:this.weather});
    if(look.ink||s.transparent){
      // Print that lies on another surface: ink only, no depth of its own.
      Object.assign(mat,{transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    }
    return mat;
  }
  lamp(signal,colour,source){
    const tint=new Color(lampColours[colour]);
    const mat=finishMaterial('light',{color:source?.color?.clone()??tint.clone().multiplyScalar(.3),roughness:.25,metalness:0});
    mat.emissive.copy(tint);mat.emissiveIntensity=0;
    this.lamps.push({signal,material:mat,day:1.1,night:2.4});
    return mat;
  }
  screen(node){
    const {page=node.name.replace(/^screen_/,''),px,side}=node.userData;
    const mat=finishMaterial('screen',{color:new Color(0x020203),roughness:.09,metalness:0});
    this.screens.push({page:page.replace(/_[PS]$/,''),px,id:this.id,side:side==='S'||/_S$/.test(page)?1:0,material:mat,level:.62});
    return mat;
  }
}

// fill(what) adds the parts of the older model that this one does not bring yet
// and returns {rig, lamps}. fleet-models.js supplies it.
export function installHifi(id,group,{exterior,helm,station},fill){
  const kit=new MaterialKit(id),nodes=new Map(),root=new Group();
  root.name='hifi';group.add(root);
  if(exterior)root.add(instantiate(exterior,kit.make,nodes));
  if(helm)root.add(instantiate(helm,kit.make,nodes));
  const near=nodes.get('near')?.[0]??null,far=nodes.get('far')?.[0]??null;
  root.traverse(o=>{if(o.isMesh)o.userData.trace=o.material.visible===false});
  root.updateMatrixWorld(true);
  const levels=new Levels(group,new Box3().setFromObject(root));
  levels.attach(root);
  const old=exterior&&helm?null:fill?.({helm:!helm,exterior:!exterior,station});
  const eye=station?.eye??exterior?.extras?.eye??old?.eye??[0,1.5,0];
  group.crewStation=station??undefined;
  group.helmRig=helm?new HelmRig(id,group,{nodes,near,far,station,eye,...kit}):old.rig;
  group.helmRig.levels=levels;
  const running=kit.lamps.filter(l=>/^(port|starboard|white|anchor)/.test(l.signal));
  group.lightsAtDusk=night=>{
    old?.lamps?.(night);
    for(const lamp of running)lamp.material.emissiveIntensity=.08+night*3;
  };
  group.weather=kit.weather;
}
export {Vector3};
