import * as T from 'three';
import noise from '../vendor/cloud-lab/cells.dat';
import fragment from './spray-volume.glsl';
import {sunVisibility} from './sun-mask.js';
import {colourTarget} from './cinema.js';
import {MistField} from './mist-field.js';

export class SprayVolume{
  constructor(format,shared,bow,tail,crests){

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
    const u=this.uniforms={cells:U(cells),invProject:U(null),eyeToWorld:U(null),opaqueDepth:U(null),
      quality:U(1)};
    const layer=(pool,name,sampler)=>({
      pool,field:new MistField(),density:u[sampler]=U(null),
      min:u[name+'Min']=U(new T.Vector3()),extent:u[name+'Extent']=U(new T.Vector3())
    });
    this.layers=[layer(bow,'bow','sprayDensity'),layer(tail,'tail','tailDensity'),
      layer(crests,'crest','crestDensity')];
    for(const k of ['sun','keyDir','keyRGB','day','dusk','overcast','flash','time','windDir','wind','sunMask','cloudShadow'])
      u[k]=shared[k];
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Cloud Lab spray transport',uniforms:u,
      vertexShader:'varying vec2 uvSpray;void main(){uvSpray=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:fragment.replace('#include <sun_visibility>',sunVisibility),
      depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
    }));
    this.mesh.frustumCulled=false;
  }
  prepare(mode){
    const u=this.uniforms;
    const quality=u.quality.value=['performance','high','ultra'].indexOf(mode);
    this.active=false;
    for(const {pool,field,density,min,extent} of this.layers){
      const active=quality>=0&&pool.mesh.visible&&field.update(pool,quality);
      pool.mesh.material.uniforms.volumeMist.value=active;
      if(!active){extent.value.setScalar(0);continue}
      this.active=true;
      min.value.copy(field.min);
      extent.value.copy(field.span);
      density.value=field.texture;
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
    this.target.dispose();this.uniforms.cells.value.dispose();
    this.mesh.geometry.dispose();this.mesh.material.dispose();
    for(const {field} of this.layers)field.dispose();
  }
}
