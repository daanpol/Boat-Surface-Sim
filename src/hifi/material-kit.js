// One set of materials per boat or drive. User edits, wetness and X-ray belong
// to one boat, textures and programs are shared by all.
import {Color,CustomBlending,OneFactor,OneMinusSrcAlphaFactor,SrcAlphaFactor,ZeroFactor,DoubleSide,FrontSide,MeshBasicMaterial,MeshPhysicalMaterial} from 'three';
import {finishMaterial,weatherState} from './materials.js';
import {flowState,glassMaterial} from './glass.js';
import {finishOf} from './surfaces.js';

const lampColours={red:0xff2a18,green:0x1dff62,white:0xfff1d6,amber:0xffa21a,blue:0x2f7dff};

// Ink must not disturb the surface tag in the alpha of the frame.
const keepTag={blending:CustomBlending,blendSrc:SrcAlphaFactor,blendDst:OneMinusSrcAlphaFactor,blendSrcAlpha:ZeroFactor,blendDstAlpha:OneFactor};

export class MaterialKit{
  // shelter is the weather behind the screen, where only a part of it lands.
  constructor(id,weather=weatherState(),flow=flowState(),shelter=weather){
    this.id=id;this.weather=weather;this.flow=flow;this.shelter=shelter;this.made=new Map();this.lamps=[];this.screens=[];
    this.make=this.make.bind(this);
  }
  // Material for one merged part of a model under one node.
  make(part,node){
    const {name,material:source,geometry}=part,{look}=finishOf(name);
    if(/^proxy/.test(name))return this.once('proxy',()=>new MeshBasicMaterial({visible:false,vertexColors:!!geometry.attributes.color}));
    if(look.screen)return this.screen(node);
    if(look.lamp&&/^lamp_/.test(node.name))return this.lamp(node.name.slice(5),look.colour,source);
    const has=k=>geometry.attributes[k]!==undefined;
    return this.once([name,has('color'),has('uv')].join(),()=>this.finish(name,look,source,has('color'),!has('uv')));
  }
  once(key,build){
    if(!this.made.has(key))this.made.set(key,build());
    return this.made.get(key);
  }
  finish(name,look,source,contact,box){
    const s=source??new MeshPhysicalMaterial(),side=s.side===DoubleSide?DoubleSide:FrontSide;
    if(look.glass)return glassMaterial(name,look,{color:s.color.clone(),opacity:s.opacity,roughness:s.roughness,side,weather:this.weather,flow:this.flow,box});
    const maps={};
    for(const key of ['map','normalMap','aoMap','roughnessMap','metalnessMap'])if(s[key])maps[key]=s[key];
    if(s.normalMap)maps.normalScale=s.normalScale.clone();
    // PREVIEW ONLY: some skins of the MTI cockpit still face the wrong way (kit-helm handover, step 1).
    const mat=finishMaterial(name,{color:s.color.clone(),roughness:s.roughness,metalness:s.metalness,...maps,side:DoubleSide,contact,box,weather:this.shelter});
    // Print that lies on another surface: ink only, no depth of its own.
    if(look.ink||s.transparent)Object.assign(mat,{transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,...keepTag});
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
    const {page=node.name.replace(/^screen_/,''),px,side}=node.extras;
    const mat=finishMaterial('screen',{color:new Color(0x020203),roughness:.09,metalness:0});
    this.screens.push({page:page.replace(/_[PS]$/,''),px,id:this.id,side:side==='S'||/_S$/.test(node.name)?1:0,material:mat,level:.62});
    return mat;
  }
  get materials(){return [...this.made.values(),...this.lamps.map(l=>l.material),...this.screens.map(s=>s.material)]}
  dispose(){for(const m of this.materials)m.dispose()}
}
