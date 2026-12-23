// Vegetation of the real coasts: loads the plant kit, takes the pictures for the
// far levels, and draws several hundred thousand plants with two calls.
//
//   const kit=await loadPlants(renderer,['red_mangrove','coconut_palm']);
//   const plants=new Plants(kit,list,{sea});
//   place.add(plants.root);
//   plants.update(camera,sea);          once per frame, before anything renders
//
// list = {species:[names], data:Float32Array(n*6), kind:Uint8Array(n)} with
// x, y of the ground, z, height in metres, yaw, tint 0..1 per plant. Variant and
// scale follow from the height. See design/log/plants.md for the rules of use.
import * as T from 'three';
import {assetBytes,assetJSON,assetTexture,releaseAsset} from '../assets.js';
import {readPlant,Sink,atlasOf,expand,hasNear} from './plant-mesh.js';
import {shaders,DRAWS,LIST,PER_ROW,AZIMUTHS,ELEVATIONS} from './plant-shaders.js';
import {arrange,chooseVariants,surroundings,LEVELS,MIRROR} from './plant-layout.js';

const {floor,ceil,min,max,sqrt}=Math;
const PHOTO=128,SCRATCH=2048,ATLAS=4096,KIND=5;
const smallest=T.NearestFilter;

async function inflate(bytes){
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------------------------------------------------------- textures

// Straight RGBA bytes of an image. A canvas would premultiply them.
function pixelsOf(renderer,texture){
  const {width:w,height:h}=texture.image,target=new T.WebGLRenderTarget(w,h,{depthBuffer:false,minFilter:smallest,magFilter:smallest});
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:{map:{value:texture}},depthTest:false,blending:T.NoBlending,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D map;void main(){gl_FragColor=texelFetch(map,ivec2(gl_FragCoord.xy),0);}'}));
  const old=renderer.getRenderTarget(),out=new Uint8Array(4*w*h);
  try{
    renderer.setRenderTarget(target);
    renderer.render(quad,new T.Camera());
    renderer.readRenderTargetPixels(target,0,0,w,h,out);
  }finally{
    renderer.setRenderTarget(old);
    target.dispose();quad.geometry.dispose();quad.material.dispose();
  }
  return out;
}

// Mip levels that keep the covered area of every tile. Plain averaging thins
// out needles and grass until they vanish. Colour is averaged by coverage.
export function coverageMips(base,width,height,tiles,levels=6){
  const mips=[{data:base,width,height}],goal=tiles.map(([x,y,w,h])=>{
    let sum=0;
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)sum+=base[4*(j*width+i)+3];
    return sum/255;
  });
  const fit=(m,k)=>tiles.forEach(([x,y,w,h],t)=>{
    const {data}=m,count=new Uint32Array(256),want=goal[t]/4**k,x0=x>>k,y0=y>>k,x1=(x+w)>>k,y1=(y+h)>>k;
    for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++)count[data[4*(j*m.width+i)+3]]++;
    let cut=255,seen=count[255];
    while(cut>1&&seen<want)seen+=count[--cut];
    const gain=127.5/cut;
    for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){const p=4*(j*m.width+i)+3;data[p]=min(255,data[p]*gain)}
  });
  for(let k=1;k<levels;k++){
    const a=mips[k-1],w=a.width>>1,h=a.height>>1,data=new Uint8Array(4*w*h),{data:s,width:W}=a;
    for(let j=0,o=0;j<h;j++)for(let i=0;i<w;i++,o+=4){
      const p=4*(2*j*W+2*i),q=p+4,r=p+4*W,t=r+4,A=s[p+3]+1,B=s[q+3]+1,C=s[r+3]+1,D=s[t+3]+1,n=A+B+C+D;
      for(let c=0;c<3;c++)data[o+c]=sqrt((A*s[p+c]**2+B*s[q+c]**2+C*s[r+c]**2+D*s[t+c]**2)/n);
      data[o+3]=(n-4)/4;
    }
    mips.push({data,width:w,height:h});
  }
  mips.forEach((m,k)=>fit(m,k));
  return mips;
}

async function leafTextures(renderer,layout){
  const image=await assetTexture('plants/leaf-color.webp',{repeat:false,mipmaps:false});
  const {width:w,height:h}=image.image;
  const cells=Object.values(layout.tiles).map(t=>t.cell.map(v=>v*layout.cell));
  const mips=coverageMips(pixelsOf(renderer,image),w,h,cells);
  image.dispose();
  const colour=new T.DataTexture(mips[0].data,w,h);
  colour.mipmaps=mips;
  colour.colorSpace=T.SRGBColorSpace;
  colour.minFilter=T.LinearMipmapLinearFilter;colour.magFilter=T.LinearFilter;
  colour.anisotropy=4;colour.needsUpdate=true;
  const data=await assetTexture('plants/leaf-normal.webp',{repeat:false,anisotropy:2});
  return {leafColour:{value:colour},leafData:{value:data}};
}

// Cut the sheet of barks into layers. Normals come from the height map.
async function barkTextures(renderer,count){
  const [colour,height]=await Promise.all(['color','height'].map(n=>assetTexture(`plants/bark-${n}.webp`,{repeat:false,mipmaps:false})));
  const W=256,H=512,sheet=pixelsOf(renderer,colour),relief=pixelsOf(renderer,height),across=colour.image.width/W;
  colour.dispose();height.dispose();
  const rgb=new Uint8Array(4*W*H*count),data=new Uint8Array(4*W*H*count);
  for(let k=0,o=0;k<count;k++){
    const at=(x,y)=>4*(((floor(k/across)*H)+(y+H)%H)*W*across+(k%across)*W+(x+W)%W);
    for(let y=0;y<H;y++)for(let x=0;x<W;x++,o+=4){
      const p=at(x,y);
      rgb[o]=sheet[p];rgb[o+1]=sheet[p+1];rgb[o+2]=sheet[p+2];rgb[o+3]=255;
      const dx=(relief[at(x+1,y)]-relief[at(x-1,y)])/70,dy=(relief[at(x,y-1)]-relief[at(x,y+1)])/70,l=127/sqrt(1+dx*dx+dy*dy);
      data[o]=128-dx*l;data[o+1]=128-dy*l;data[o+2]=relief[p];data[o+3]=255;
    }
  }
  const array=(bytes,srgb)=>{
    const t=new T.DataArrayTexture(bytes,W,H,count);
    t.wrapS=t.wrapT=T.RepeatWrapping;
    t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;
    t.generateMipmaps=true;t.anisotropy=4;
    if(srgb)t.colorSpace=T.SRGBColorSpace;
    t.needsUpdate=true;
    return {value:t};
  };
  return {barkColour:array(rgb,true),barkData:array(data,false)};
}

function dataTexture(array,w,h,format=T.RGBAFormat,type=T.FloatType,internal=null){
  const t=new T.DataTexture(array,w,h,format,type);
  if(internal)t.internalFormat=internal;
  t.minFilter=t.magFilter=smallest;
  t.needsUpdate=true;
  return t;
}

// ---------------------------------------------------------------- drawing

function geometryOf(mesh){
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(mesh.position,3));
  g.setAttribute('uv',new T.BufferAttribute(mesh.uv,2,true));
  g.setAttribute('bent',new T.BufferAttribute(mesh.normal,4,true));
  g.setAttribute('move',new T.BufferAttribute(mesh.move,4,true));
  g.setAttribute('open',new T.BufferAttribute(mesh.open,4,true));
  g.setIndex(new T.BufferAttribute(mesh.index,1));
  g.instanceCount=0;
  return g;
}

// Many index ranges, each with its own number of instances, in one call.
// Three.js prepares the state and draws nothing, this adds the real draw.
export class Ranges{
  constructor(size){
    this.count=0;
    this.first=new Int32Array(size);this.length=new Int32Array(size);this.copies=new Int32Array(size);
  }
  add(first,length,copies){
    const i=this.count++;
    this.first[i]=4*first;this.length[i]=length;this.copies[i]=copies;
    return i;
  }
  draw(renderer,material){
    if(!this.count)return;
    const gl=renderer.getContext(),ext=renderer.extensions.get('WEBGL_multi_draw');
    if(ext)ext.multiDrawElementsInstancedWEBGL(gl.TRIANGLES,this.length,0,gl.UNSIGNED_INT,this.first,0,this.copies,0,this.count);
    else{
      const program=renderer.properties.get(material).currentProgram.program,at=gl.getUniformLocation(program,'drawIndex');
      for(let i=0;i<this.count;i++){
        gl.uniform1i(at,i);
        gl.drawElementsInstanced(gl.TRIANGLES,this.length[i],gl.UNSIGNED_INT,this.first[i],this.copies[i]);
      }
    }
    let n=0;
    for(let i=0;i<this.count;i++)n+=this.length[i]*this.copies[i];
    renderer.info.render.calls++;renderer.info.render.triangles+=n/3;
  }
}
const multi=renderer=>renderer.extensions.has('WEBGL_multi_draw')?{extensions:{multiDraw:true}}:{defines:{SINGLE_DRAWS:1}};

// ---------------------------------------------------------------- pictures

// Rows of equal height, tall blocks first.
function shelves(items,width){
  let x=0,y=0,row=0;
  for(const it of [...items].sort((a,b)=>b.h-a.h)){
    if(x+it.w>width){x=0;y+=row;row=0}
    it.x=x;it.y=y;x+=it.w;row=max(row,it.h);
  }
  return y+row;
}

function takePhotos(renderer,kit,textures){
  const rows=ELEVATIONS.length,{variants}=kit;
  for(const v of variants){v.photo={size:v.height<1.2?PHOTO/2:PHOTO};v.photo.w=AZIMUTHS*v.photo.size;v.photo.h=rows*v.photo.size}
  const height=2**ceil(Math.log2(max(64,shelves(variants.map(v=>v.photo),ATLAS))));
  const make=(w,h,depthBuffer,minFilter,magFilter)=>new T.WebGLRenderTarget(w,h,{count:3,depthBuffer,generateMipmaps:false,minFilter,magFilter});
  const atlas=make(ATLAS,height,false,T.LinearMipmapLinearFilter,T.LinearFilter),scratch=make(SCRATCH,SCRATCH,true,smallest,smallest);
  // Fill the scratch sheet with views until it is full, shrink it into place, go on.
  const camera=new T.Camera(),scene=new T.Scene(),old=renderer.getRenderTarget(),auto=renderer.autoClear;
  const clear=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
  const jobs=dataTexture(new Float32Array(4*4*1024),4,1024),common={jobs:{value:jobs},kinds:{value:kit.kinds},sunDir:{value:new T.Vector3()}};
  const material=(name,wood)=>new T.ShaderMaterial({name,glslVersion:T.GLSL3,uniforms:{...common,...textures},side:T.DoubleSide,toneMapped:false,
    vertexShader:wood?shaders.photoWoodVertex:shaders.photoLeafVertex,fragmentShader:wood?shaders.photoWoodFragment:shaders.photoLeafFragment,...multi(renderer)});
  const parts=[['leaf',material('Plant picture',false)],['bark',material('Plant picture wood',true)]].map(([key,mat])=>{
    const mesh=new T.Mesh(kit[key],mat),ranges=new Ranges(1024);
    mesh.frustumCulled=false;
    mesh.onAfterRender=()=>ranges.draw(renderer,mat);
    scene.add(mesh);
    return {key,ranges,mat};
  });
  const shrink=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({glslVersion:T.GLSL3,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
    uniforms:{a:{value:scratch.textures[0]},b:{value:scratch.textures[1]},c:{value:scratch.textures[2]},origin:{value:[0,0]}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:shaders.shrinkFragment}));
  shrink.frustumCulled=false;
  const list=jobs.image.data;
  const flush=batch=>{
    if(!batch.length)return;
    jobs.needsUpdate=true;
    atlas.scissorTest=false;
    renderer.setRenderTarget(scratch);
    renderer.setClearColor(0,0);renderer.clear();
    renderer.render(scene,camera);
    renderer.setRenderTarget(atlas);
    for(const {x,y,w,h,sx,sy} of batch){
      atlas.viewport.set(x,y,w,h);
      renderer.setRenderTarget(atlas);
      shrink.material.uniforms.origin.value=[x-sx/2,y-sy/2];
      renderer.render(shrink,camera);
    }
    for(const p of parts)p.ranges.count=0;
    batch.length=0;
  };
  try{
    renderer.autoClear=false;
    renderer.setRenderTarget(atlas);renderer.setClearColor(0,0);renderer.clear();
    const batch=[];
    let x=0,y=0,row=0;
    for(const v of variants){
      const {photo:p}=v,w=2*p.w,h=2*p.h;
      if(w>SCRATCH)throw Error('A plant picture does not fit.');
      if(x+w>SCRATCH){x=0;y+=row;row=0}
      const need=AZIMUTHS*rows;
      if(y+h>SCRATCH||parts[0].ranges.count+need>1024){flush(batch);x=y=row=0}
      batch.push({...p,sx:x,sy:y});
      for(let e=0;e<rows;e++)for(let a=0;a<AZIMUTHS;a++){
        const s=4*p.size/SCRATCH,cx=-1+2*x/SCRATCH+s*(a+.5),cy=-1+2*y/SCRATCH+s*(e+.5);
        let i;
        for(const {key,ranges} of parts){const [first,length]=v.levels[1][key];i=ranges.add(first,length,1)}
        list.set([cx,cy,s*.5,a, 0,0,0,0, e,v.height,v.crown,v.depth, 1,0,0,.5],16*i);
      }
      x+=w;row=max(row,h);
    }
    flush(batch);
    // Mip levels once, after the last picture.
    atlas.viewport.set(0,0,1,1);
    for(const t of atlas.textures)t.generateMipmaps=true;
    renderer.setRenderTarget(atlas);
    renderer.render(new T.Scene(),camera);
  }finally{
    renderer.setRenderTarget(old);renderer.autoClear=auto;renderer.setClearColor(clear,alpha);
    scratch.dispose();jobs.dispose();shrink.geometry.dispose();shrink.material.dispose();
    for(const p of parts)p.mat.dispose();
  }
  ['photoColour','photoShape','photoOpen'].forEach((name,i)=>{atlas.textures[i].name=name});
  for(const v of variants){
    const o=4*(KIND*v.id+2),k=kit.kinds.image.data;
    k[o]=v.photo.x/ATLAS;k[o+1]=v.photo.y/height;k[o+2]=v.photo.size/ATLAS;k[o+3]=v.photo.size;
  }
  kit.kinds.needsUpdate=true;
  kit.photoAspect=ATLAS/height;
  return atlas;
}

// ---------------------------------------------------------------- loading

// Unpack the wanted species. Everything else of the kit stays on disk.
// tints: {bald_cypress:[r,g,b]} multiplies the leaf colour, for the season.
export async function loadPlants(renderer,species,{tints={}}={}){
  const [head,maps,raw]=await Promise.all([assetJSON('plants/plants.json'),assetJSON('plants/maps.json'),assetBytes('plants/plants.bin').then(inflate)]);
  releaseAsset('plants/plants.bin');
  const atlas=atlasOf(head,maps.leaf),barks=head.barks.map(n=>maps.bark[n]);
  const leaf=new Sink(),bark=new Sink(),kit={species:new Map(),variants:[],renderer};
  for(const name of new Set(species)){
    const info=head.species[name];
    if(!info)throw Error('Unknown plant '+name);
    const variants=info.variants.map(entry=>{
      const plant=readPlant(raw,entry),near=hasNear(plant),levels=[];
      // Dead wood is cheap and its outline is all there is: no coarse level.
      for(let level=near?0:1;level<LEVELS;level++)levels[level]=level===2&&info.solid?levels[1]:expand(plant,level,leaf,bark,atlas,barks);
      const {height,radius}=entry;
      const v={id:kit.variants.length,name,levels,near,height,size:entry.length??height,crown:radius,base:height*info.base,low:info.low,depth:Math.hypot(height*.5,radius)};
      kit.variants.push(v);
      return v;
    });
    kit.species.set(name,{...info,name,variants});
  }
  const k=new Float32Array(4*KIND*max(1,kit.variants.length)),{columns,rows}=maps.leaf;
  for(const v of kit.variants){
    const {tint,gloss,vary,fine}=kit.species.get(v.name),t=atlas.tiles.find(t=>t.name===fine);
    k.set([...tint.map((c,i)=>c*(tints[v.name]?.[i]??1)),gloss, v.height,v.crown,v.depth,vary, 0,0,0,0, v.crown*.9,v.base,v.low,0],4*KIND*v.id);
    // The middle half of one cell of the leaf tile, without its ragged rim.
    if(t)k.set([(t.u0+t.u1)/2,(t.v0+t.v1)/2,.25/columns,head.tiles[fine][2]/t.w],4*(KIND*v.id+4));
  }
  kit.leafStretch=columns/rows;
  kit.kinds=dataTexture(k,KIND,max(1,kit.variants.length));
  kit.leaf=geometryOf(leaf.trim());kit.bark=geometryOf(bark.trim());
  kit.triangles={leaf:leaf.indices/3,bark:bark.indices/3};
  const [a,b]=await Promise.all([leafTextures(renderer,maps.leaf),barkTextures(renderer,head.barks.length)]);
  kit.textures={...a,...b};
  kit.photos=takePhotos(renderer,kit,kit.textures);
  kit.dispose=()=>{
    for(const t of Object.values(kit.textures))t.value.dispose();
    kit.photos.dispose();kit.kinds.dispose();kit.leaf.dispose();kit.bark.dispose();
  };
  return kit;
}

// ---------------------------------------------------------------- in the scene

const probes=new WeakMap();
// The filtered environment of the scene. Older builds hand over a panorama.
function environment(renderer,scene){
  const map=scene.environment;
  if(!map)return null;
  if(map.mapping===T.CubeUVReflectionMapping)return map;
  if(!probes.has(map)){
    const maker=new T.PMREMGenerator(renderer);
    probes.set(map,maker.fromEquirectangular(map).texture);
    maker.dispose();
  }
  return probes.get(map);
}
function envDefines(texture){
  const size=texture.image.height,top=Math.log2(size)-2;
  return {CUBEUV_TEXEL_WIDTH:1/(3*max(2**top,7*16)),CUBEUV_TEXEL_HEIGHT:1/size,CUBEUV_MAX_MIP:top.toFixed(1)};
}

const frustum=new T.Frustum(),matrix=new T.Matrix4(),sphere=new T.Sphere(),euler=new T.Euler();

export class Plants{
  // light: {mainView, sunField} of the light pipeline, shared uniforms. Without
  // them the plants tell the main view by themselves and see no cloud shadow.
  constructor(kit,list,{sea=null,light={}}={}){
    this.kit=kit;this.sea=sea;
    const {renderer}=kit,U=value=>({value});
    const chosen=chooseVariants(kit,list);
    surroundings(chosen);
    this.field=arrange(chosen);
    const n=this.field.count,rows=max(1,ceil(n/PER_ROW)),packed=new Float32Array(8*PER_ROW*rows);
    packed.set(this.field.packed);
    this.instances=dataTexture(packed,2*PER_ROW,rows);
    this.ids=new Uint32Array(LIST*LIST);
    this.visible=dataTexture(this.ids,LIST,LIST,T.RedIntegerFormat,T.UnsignedIntType,'R32UI');
    // Start and level of every draw range, for the main view and for the mirror.
    this.nearDraws=new Float32Array(4*DRAWS);this.farDraws=new Float32Array(4*DRAWS);
    this.nearMirror=new Float32Array(4*DRAWS);this.farMirror=new Float32Array(4*DRAWS);
    this.shadeDraws=new Float32Array(4*DRAWS);
    this.nearModel=id=>kit.variants[id].near;
    this.seen=(x,y,z,r)=>{sphere.center.set(x,y,z);sphere.radius=r;return frustum.intersectsSphere(sphere)};
    // The mirror sees the coast upside down and a little wider.
    this.seenMirrored=(x,y,z,r)=>this.seen(x,2*this.level-y,z,1.05*r+.1*Math.hypot(x-this.uniforms.eye.value.x,z-this.uniforms.eye.value.z));
    this.level=0;
    const shared=this.uniforms={instances:U(this.instances),visible:U(this.visible),kinds:U(kit.kinds),eye:U(new T.Vector3()),zoom:U(1),frame:U(0),
      hashed:U(1),breeze:U(new T.Vector4(1,0,0,0)),sunDir:U(new T.Vector3(0,1,0)),envMap:U(null),envTurn:U(new T.Matrix3()),envGain:U(1),
      mainView:light.mainView??U(true),wet:U(0),...light.sunField};
    this.marksView=!light.mainView;
    const lit=(name,vertexShader,fragmentShader,uniforms)=>{
      const m=new T.ShaderMaterial({name,vertexShader,fragmentShader,lights:true,toneMapped:false,side:T.DoubleSide,
        uniforms:{...T.UniformsUtils.clone(T.UniformsLib.lights),...shared,...uniforms},...multi(renderer)});
      m.forceSinglePass=true;
      return m;
    };
    this.root=new T.Group();
    this.root.name='Vegetation';
    this.leaf={ranges:new Ranges(DRAWS),mirror:new Ranges(DRAWS)};
    this.bark={ranges:new Ranges(DRAWS),mirror:new Ranges(DRAWS)};
    this.far={ranges:new Ranges(DRAWS),mirror:new Ranges(DRAWS),shade:new Ranges(DRAWS)};
    const add=(part,geometry,material,order)=>{
      const mesh=part.mesh=new T.Mesh(geometry,material);
      mesh.name=material.name;mesh.frustumCulled=false;mesh.renderOrder=order;mesh.receiveShadow=true;
      mesh.matrixAutoUpdate=false;
      mesh.onBeforeRender=(r,scene,camera)=>this.prepare(material,r,scene,camera);
      mesh.onAfterRender=(r,scene,camera)=>(this.mirrored?part.mirror:this.skipped?NONE:part.ranges).draw(r,material);
      this.root.add(mesh);
    };
    add(this.bark,kit.bark,lit('Wood',shaders.woodVertex,shaders.woodFragment,{draws:U(this.nearDraws),barkColour:kit.textures.barkColour,barkData:kit.textures.barkData}),1);
    add(this.leaf,kit.leaf,lit('Leaves',shaders.leafVertex,shaders.leafFragment,{draws:U(this.nearDraws),leafColour:kit.textures.leafColour,leafData:kit.textures.leafData}),2);
    const quad=new T.InstancedBufferGeometry();
    quad.setAttribute('position',new T.BufferAttribute(new Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]),3));
    quad.setIndex(new T.BufferAttribute(new Uint32Array([0,1,2,0,2,3]),1));
    quad.instanceCount=0;
    const [colour,shape,open]=kit.photos.textures;
    add(this.far,quad,lit('Distant plants',shaders.farVertex,shaders.farFragment,{draws:U(this.farDraws),photoColour:U(colour),photoShape:U(shape),
      photoOpen:U(open),leafColour:kit.textures.leafColour,photoStretch:U(kit.photoAspect),leafStretch:U(kit.leafStretch),nearest:U(0),pixels:U(1000)}),3);
    const caster=this.far.mesh;
    caster.castShadow=true;caster.userData.coast=true;
    caster.customDepthMaterial=new T.ShaderMaterial({name:'Plant shadows',vertexShader:shaders.casterVertex,fragmentShader:shaders.casterFragment,
      uniforms:{...shared,draws:U(this.shadeDraws),photoColour:U(colour),photoStretch:U(kit.photoAspect)},side:T.DoubleSide,...multi(renderer)});
    caster.onAfterShadow=r=>this.far.shade.draw(r,caster.customDepthMaterial);
    this.stats={plants:n,near:0,ranges:0};
  }

  // Runs before each draw call of each pass.
  prepare(material,renderer,scene,camera){
    const u=material.uniforms,{sea}=this,target=renderer.getRenderTarget();
    this.mirrored=sea?.pass==='mirror'||(!!sea&&camera===sea.reflectionCam);
    this.skipped=sea?.pass==='refraction'||(!!sea?.underwater&&target===sea.underwater);
    const env=environment(renderer,scene);
    if(env&&u.envMap.value!==env){
      this.uniforms.envMap.value=env;
    }
    if(env&&!material.defines.CUBEUV_TEXEL_WIDTH){
      Object.assign(material.defines,envDefines(env));
      material.needsUpdate=true;
    }
    if(env){
      euler.copy(scene.environmentRotation);euler.set(-euler.x,-euler.y,-euler.z,euler.order);
      u.envTurn.value.setFromMatrix4(matrix.makeRotationFromEuler(euler));
      u.envGain.value=scene.environmentIntensity;
    }
    if(this.marksView)u.mainView.value=!this.mirrored&&!this.skipped;
    const far=!!u.nearest;
    u.draws.value=far?this.mirrored?this.farMirror:this.farDraws:this.mirrored?this.nearMirror:this.nearDraws;
    if(far){
      u.nearest.value=this.mirrored?MIRROR:0;
      const h=target?target.height:renderer.getDrawingBufferSize(size2).y;
      u.pixels.value=.5*h*Math.abs(camera.projectionMatrix.elements[5]);
    }
    material.uniformsNeedUpdate=true;
  }

  update(camera,sea=this.sea){
    this.sea=sea;
    const u=this.uniforms,s=sea?.uniforms,p=camera.projectionMatrix.elements;
    u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    // Distances count at the normal lens of 38 degrees. A long lens brings plants closer.
    u.zoom.value=2.904/Math.abs(p[5])*(this.zoomBias??1);
    u.frame.value=(u.frame.value+1)%1024;
    u.hashed.value=Math.abs(p[8])+Math.abs(p[9])>1e-7?1:0;
    if(s){
      u.sunDir.value.copy(s.keyDir.value);
      u.breeze.value.set(s.windDir.value.x,s.windDir.value.y,min(2.2,(s.wind.value/9)**1.3),s.time.value);
      u.wet.value=min(1,(sea.conditions?.rain??0)*1.4);
      this.level=s.mirrorLevel?.value??0;
    }
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(matrix,camera.coordinateSystem,camera.reversedDepth);
    this.collect(u.eye.value,u.zoom.value);
  }

  // Choose the cells that can be seen, and for the near ones the plants of
  // every level. Writes index ranges only, no objects are created.
  collect(eye,zoom){
    const {field,kit,leaf,bark,far,ids,nearDraws,nearMirror}=this;
    for(const r of [leaf.ranges,leaf.mirror,bark.ranges,bark.mirror,far.ranges,far.mirror,far.shade])r.count=0;
    field.select(eye,zoom,this.nearModel,this.seen,this.seenMirrored);
    let used=0;
    const put=(draws,a,b,range,from,level)=>{
      const o=4*a.add(range.leaf[0],range.leaf[1],used-from);
      b.add(range.bark[0],range.bark[1],used-from);
      draws[o]=from;draws[o+1]=level;
    };
    for(let b=0;b<field.buckets&&leaf.ranges.count<DRAWS;b++){
      if(field.head[b]<0)continue;
      const level=b%LEVELS,v=kit.variants[(b-level)/LEVELS],from=used;
      used=field.fill(b,ids,used,eye,zoom,v.near);
      if(used>from)put(nearDraws,leaf.ranges,bark.ranges,v.levels[level],from,level===1&&!v.near?-1:level);
    }
    this.stats.near=used;
    for(let v=0;v<kit.variants.length&&leaf.mirror.count<DRAWS;v++){
      const from=used;
      used=field.close(v,ids,used,eye,zoom);
      if(used>from)put(nearMirror,leaf.mirror,bark.mirror,kit.variants[v].levels[1],from,4);
    }
    leaf.mesh.userData.mirror=bark.mesh.userData.mirror=leaf.mirror.count>0;
    if(used)this.visible.needsUpdate=true;
    this.spans(field.far,far.ranges,this.farDraws);
    this.spans(field.mirror,far.mirror,this.farMirror);
    this.spans(field.shade,far.shade,this.shadeDraws);
    this.stats.ranges=far.ranges.count;
  }

  // Stretches of blocks to draw ranges. When there are too many, the last one
  // takes the rest of the coast.
  spans(list,ranges,draws){
    for(let i=0;i<list.n;i++){
      const rest=i===DRAWS-1&&list.n>DRAWS,count=rest?list.first[list.n-1]+list.count[list.n-1]-list.first[i]:list.count[i];
      ranges.add(0,6,count);
      draws[4*i]=list.first[i];draws[4*i+1]=3;
      if(rest)break;
    }
  }

  dispose(){
    this.root.removeFromParent();
    this.instances.dispose();this.visible.dispose();
    for(const part of [this.leaf,this.bark,this.far])part.mesh.material.dispose();
    this.far.mesh.geometry.dispose();this.far.mesh.customDepthMaterial.dispose();
  }
}
const NONE=new Ranges(1),size2=new T.Vector2();
