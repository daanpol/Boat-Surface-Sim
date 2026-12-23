import * as T from 'three';
import noise from '../vendor/cloud-lab/cells.dat';
import fragment from './spray-volume.glsl';
import {sunVisibility} from './sun-mask.js';
import {colourTarget} from './cinema.js';
import {MistField} from './mist-field.js';
import {dryInteriorGLSL} from './dry-interior.js';
import {depthGLSL} from './scene-depth.js';
import {sprayAirGLSL} from './spray-air.js';

export class SprayVolume{
  constructor(format,shared,bow,tail,crests,interior){

    this.drops=colourTarget(1,1,format);
    this.drops.depthBuffer=false;
    this.drops.texture.name='Spray droplets and film';
    this.clear=new T.Color();
    this.target=colourTarget(1,1,format);
    this.target.depthBuffer=false;
    this.target.texture.name='Spray radiance and opacity';
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    // Same tile and sampler state as the cloud renderer. WebGL contexts
    // cannot share texture handles, but the standalone file stores it once.
    const cells=new T.Data3DTexture(noise,96,96,96);
    cells.wrapS=cells.wrapT=cells.wrapR=T.RepeatWrapping;
    cells.minFilter=cells.magFilter=T.LinearFilter;
    cells.needsUpdate=true;
    const U=value=>({value});
    const u=this.uniforms={...interior,cells:U(cells),invProject:U(null),eyeToWorld:U(null),opaqueDepth:U(null),
      quality:U(1),sprayAir:U(new T.Vector3())};
    const layer=(pool,name,sampler)=>({
      pool,field:new MistField(),density:u[sampler]=U(null),
      min:u[name+'Min']=U(new T.Vector3()),extent:u[name+'Extent']=U(new T.Vector3())
    });
    this.layers=[layer(bow,'bow','sprayDensity'),layer(tail,'tail','tailDensity'),
      layer(crests,'crest','crestDensity')];
    // Fan materials copy uniforms at construction. Bind every child once,
    // including the fallback path when volume transport is disabled.
    for(const {pool} of this.layers)pool.mesh.traverse(obj=>{
      if(obj.material?.uniforms)Object.assign(obj.material.uniforms,interior);
    });
    for(const k of ['sun','keyDir','keyRGB','day','dusk','overcast','flash','time','windDir','wind','sunMask','cloudShadow'])
      u[k]=shared[k];
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Cloud Lab spray transport',uniforms:u,
      vertexShader:'varying vec2 uvSpray;void main(){uvSpray=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:depthGLSL+fragment.replace('#include <sun_visibility>',sunVisibility)
        .replace('#include <spray_air>',sprayAirGLSL)
        .replace('#include <dry_interior>',dryInteriorGLSL),
      depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
    }));
    this.mesh.frustumCulled=false;
  }
  prepare(mode){
    const u=this.uniforms;
    const quality=u.quality.value=['performance','high','ultra'].indexOf(mode);
    this.active=false;
    for(const layer of this.layers){
      const {pool,field,density,min,extent}=layer;
      let active=false;
      const bowSheets=pool.isBow&&pool.fans.count;
      if(quality>=0&&pool.mesh.visible&&(pool.count||bowSheets)){
        // Reuse world-space density, never the projected plume. Camera,
        // light and occlusion are evaluated on every displayed frame.
        const version=pool.buffer.version,fanVersion=bowSheets?pool.fans.buffer.version:0;
        if(!pool.flight||layer.version!==version||layer.fanVersion!==fanVersion||layer.quality!==quality){
          layer.occupied=field.update(pool,quality);
          layer.version=version;layer.fanVersion=fanVersion;layer.quality=quality;
        }
        active=layer.occupied;
      }
      const spray=pool.mesh.material.uniforms;
      spray.volumeMist.value=active;
      spray.dropDensity.value=active?field.texture:null;
      if(!active){extent.value.setScalar(0);continue}
      this.active=true;
      min.value.copy(field.min);
      extent.value.copy(field.span);
      spray.dropMin.value=field.min;
      spray.dropExtent.value=field.span;
      density.value=field.texture;
    }
  }
  // Keep the splash out of the opaque scene and its depth-based fog.
  // The secondary reflection/refraction cameras retain the original
  // meshes, including the mist proxy, and the original alpha masks.
  defer(){
    this.hasDrops=false;
    for(const layer of this.layers){
      const mesh=layer.pool.mesh;
      layer.visible=mesh.visible;
      if(mesh.visible)this.hasDrops=true;
      mesh.visible=false;
    }
  }
  restore(){
    for(const layer of this.layers)layer.pool.mesh.visible=layer.visible;
  }
  renderDrops(renderer,camera,depth,size,air,priorVP,shutter,delta,jitter){
    const fog=this.uniforms.sprayAir.value.set(air.mistExt.value,air.aerosolExt.value,air.heightScale.value);
    this.drops.setSize(size.x,size.y);
    const previous=renderer.getRenderTarget(),automatic=renderer.autoClear,alpha=renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    try{
      renderer.autoClear=false;
      renderer.setRenderTarget(this.drops);
      renderer.setClearColor(0,0);
      renderer.clear(true,false,false);
      for(const {pool} of this.layers){
        const {mesh}=pool;
        if(!mesh.visible)continue;
        const u=mesh.material.uniforms;
        u.sprayDepth.value=depth;
        u.dropPrior.value.copy(priorVP);
        u.dropExposure.value.set(shutter,shutter>0?Math.min(3,shutter/delta):0,jitter?.x??0,jitter?.y??0);
        u.sprayAir.value.copy(fog);
        // Accumulate premultiplied light and coverage. Switch back to
        // the scene's custom alpha-preserving blend for mirror views.
        mesh.traverse(obj=>{obj.material.blending=T.NormalBlending});
        try{renderer.render(mesh,camera)}
        finally{
          mesh.traverse(obj=>{obj.material.blending=T.CustomBlending});
          u.dropExposure.value.setScalar(0);
          u.sprayDepth.value=null;
          u.sprayAir.value.x=-1;
        }
      }
    }finally{
      renderer.autoClear=automatic;
      renderer.setClearColor(this.clear,alpha);
      renderer.setRenderTarget(previous);
    }
  }
  render(renderer,camera,depth,size,hardware){
    const u=this.uniforms,q=u.quality.value;
    const cap=(hardware?[170000,530000,1500000]:[58000,154000,390000])[q];
    const scale=Math.min([.45,.73,1][q],Math.sqrt(cap/(size.x*size.y)));
    this.target.setSize(Math.max(1,Math.ceil(size.x*scale)),Math.max(1,Math.ceil(size.y*scale)));
    u.invProject.value=camera.projectionMatrixInverse;
    u.eyeToWorld.value=camera.matrixWorld;
    u.opaqueDepth.value=depth;
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);
      renderer.render(this.mesh,this.camera);
    }finally{renderer.setRenderTarget(previous)}
  }
  dispose(){
    this.drops.dispose();this.target.dispose();this.uniforms.cells.value.dispose();
    this.mesh.geometry.dispose();this.mesh.material.dispose();
    for(const {field} of this.layers)field.dispose();
  }
}
