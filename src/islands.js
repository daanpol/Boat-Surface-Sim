import {crestGLSL} from './crest-shape.js';
import {BufferGeometry,Color,Float32BufferAttribute,Group,Mesh,MeshStandardMaterial,MathUtils} from 'three';
import {islands} from './atoll.js';
import {islandHeight} from './sandbanks.js';
import {islandForest} from './palms.js';

const {sin,cos}=Math;
const {smoothstep}=MathUtils;
const dry=new Color(0xffedc4),grass=new Color(0x87a33a),shade=new Color(0x314920);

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
    colour.copy(dry)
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
  build(water){
    const sand=new MeshStandardMaterial({vertexColors:true,roughness:.96});
    // A swash proxy at the beach, where the depth-limited water itself
    // has zero amplitude. Follow the actual incoming sea at each vertex.
    // The thin film recedes faster than the saturated sand underneath.
    const {harmonics,orbital,waveCount,localHs}=water??{};
    const count=harmonics?harmonics.value.length/4:1;
    sand.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{
        crestBias:water?.crestBias??{value:0},swashWaves:harmonics??{value:new Float32Array(4)},swashMotion:orbital??{value:new Float32Array(2)},
        swashCount:waveCount??{value:0},swashHs:localHs??{value:0}
      });
      shader.vertexShader=`
        ${crestGLSL}
        uniform vec4 swashWaves[${count}];
        uniform vec2 swashMotion[${count}];
        uniform int swashCount;
        uniform float swashHs;
        varying vec3 shore;
        varying vec2 runup;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        shore=(modelMatrix*vec4(position,1.)).xyz;
        vec2 wetLine=vec2(0.);
        if(shore.y<1.4 && swashHs>0.){
          for(int i=0;i<${count};i++){
            if(i>=swashCount)break;
            vec4 k=swashWaves[i];
            // Filter short waves that this one-metre beach grid cannot
            // resolve. The second sample trails the crest by 0.9 seconds.
            float a=k.z*(1.-smoothstep(.85,2.85,length(k.xy)));
            float phase=dot(shore.xz,k.xy)+k.w;
            vec2 samples=cos(vec2(phase,phase+.90*swashMotion[i].y));
            wetLine+=a*vec2(crestProfile(samples.x,0.,length(k.xy)).x,
                            crestProfile(samples.y,0.,length(k.xy)).x);
          }
        }
        float film=clamp(.035+.38*swashHs+1.50*wetLine.x,.01,.77);
        float damp=clamp(.125+.76*swashHs+.73*max(wetLine.y,wetLine.x),.11,.94);
        runup=vec2(film,max(film+.075,damp));`);
      shader.fragmentShader='varying vec3 shore;\nvarying vec2 runup;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
        // The optically traced bottom covers the deeper part of the shelf.
        if(shore.y<-.035)discard;
        float grain=fract(52.982*fract(dot(floor(shore.xz*86.),vec2(.06711,.00584))));
        float band=sin(dot(shore.xz,vec2(4.,2.))+sin(shore.z*2.7)+shore.y*3.);
        float sand=1.-smoothstep(.72,1.52,shore.y);
        float edge=shore.y+.012*band+.008*(grain-.5);
        float width=.022+.5*fwidth(shore.y);
        float film=1.-smoothstep(runup.x-width,runup.x+width,edge);
        float damp=1.-smoothstep(runup.y-.145-width,runup.y+width,edge);
        diffuseColor.rgb*=1.+sand*(.045*band+.16*(grain-.5));
        diffuseColor.rgb*=mix(vec3(1.),vec3(.57,.48,.39),damp);
        diffuseColor.rgb*=1.-.18*film;`).replace(
        '#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.62,damp);
        roughnessFactor=mix(roughnessFactor,.19,film);`);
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
  update(eye,on,water){
    this.root.visible=on;
    if(!on)return;
    if(!this.groves)this.build(water);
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
