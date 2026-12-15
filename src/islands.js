import {BufferGeometry,Color,Float32BufferAttribute,Group,Mesh,MeshStandardMaterial,MathUtils} from 'three';
import {islands} from './atoll.js';
import {islandHeight} from './sandbanks.js';
import {islandForest} from './palms.js';

const {sin,cos}=Math;
const {smoothstep}=MathUtils;
const wet=new Color(0xb19465),dry=new Color(0xffedc4),grass=new Color(0x87a33a),shade=new Color(0x314920);

// Opaque moving hardware and static land need different reprojection.
// Only tag the main temporal pass. The secondary views use real opacity.
function markShore(material,enabled){
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.temporalShore=enabled;
    shader.fragmentShader='uniform bool temporalShore;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>', '#include <opaque_fragment>\nif(temporalShore)gl_FragColor.a=.5;');
  };
  material.customProgramCacheKey=()=>key+'-temporal-shore';
}

// Coordinates at the same texel centres as the surface shader. Extend
// below low water to overlap the optically traced, submerged shelf.
function beach({x,z,rx,rz,seed},material){
  const w=Math.ceil(1.3*rx+10),d=Math.ceil(1.3*rz+10),stride=2*w+1;
  const pos=[],rgb=[],index=[],colour=new Color();
  for(let j=-d;j<=d;j++)for(let i=-w;i<=w;i++){
    const X=x+i,Z=z+j,h=islandHeight(X,Z);
    pos.push(X,h,Z);
    const patch=sin(.61*i+.27*j+seed)*cos(.78*j)+.42*cos(1.43*i-1.11*j);
    const grain=.5+.5*sin(X*317.17+Z*243.77+seed);
    colour.copy(wet).lerp(dry,smoothstep(h+.04*patch,.06,.52))
      .lerp(grass,smoothstep(h+.24*patch,.88,1.52))
      .lerp(shade,smoothstep(h-.32*patch,1.41,2.1))
      .multiplyScalar(.93+.14*grain);
    rgb.push(colour.r,colour.g,colour.b);
    if(i===-w||j===-d)continue;
    const c=rgb.length/3-1,a=c-stride-1,b=a+1,e=c-1;
    if(Math.max(h,pos[3*a+1],pos[3*b+1],pos[3*e+1])<-.8)continue;
    index.push(a,e,b,b,e,c);
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new Float32BufferAttribute(rgb,3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mesh=new Mesh(geo,material);
  mesh.receiveShadow=mesh.castShadow=true;
  return mesh;
}

export class Archipelago{
  constructor(scene){
    this.shoreTag={value:false};
    this.root=new Group();
    this.root.name='Tropical islands';
    this.root.visible=false;
    scene.add(this.root);
  }
  get temporal(){return this.shoreTag.value}
  set temporal(enabled){this.shoreTag.value=enabled}
  build(){
    const sand=new MeshStandardMaterial({vertexColors:true,roughness:.96});
    // Stop rasterizing the skirt just below the tideline. Deeper sand
    // is traced through the water, including in the reflected view.
    sand.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 shore;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nshore=position;');
      shader.fragmentShader='varying vec3 shore;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
        if(shore.y<-.035)discard;
        float grain=fract(52.982*fract(dot(floor(shore.xz*86.),vec2(.06711,.00584))));
        float band=sin(dot(shore.xz,vec2(4.,2.))+sin(shore.z*2.7)+shore.y*3.);
        float sand=1.-smoothstep(.72,1.52,shore.y);
        diffuseColor.rgb*=1.+sand*(.045*band+.16*(grain-.5));`);
    };
    markShore(sand,this.shoreTag);
    this.groves=islands.map(island=>{
      const land=new Group();
      const trees=islandForest(island,islandHeight);
      trees.traverse(o=>{if(o.isMesh)markShore(o.material,this.shoreTag)});
      land.add(beach(island,sand),trees);
      // Reuse the same geometry in all four nearby quadrants. No instance
      // changes tile until its previous location is beyond the view radius.
      const copies=[land,land.clone(),land.clone(),land.clone()];
      this.root.add(...copies);
      return {copies,x:island.x,z:island.z};
    });
  }
  update(eye,on){
    this.root.visible=on;
    if(!on)return;
    if(!this.groves)this.build();
    for(const {copies,x,z} of this.groves){
      const a=Math.floor((eye.x-x)/512),b=Math.floor((eye.z-z)/512);
      for(let i=0;i<4;i++){
        const mesh=copies[i],dx=(a+(i&1))*512,dz=(b+(i>>1))*512;
        mesh.position.set(dx,0,dz);
        mesh.visible=Math.hypot(x+dx-eye.x,z+dz-eye.z)<508;
      }
    }
  }
}
