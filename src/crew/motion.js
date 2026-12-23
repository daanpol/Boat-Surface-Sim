// Where was every pixel of the crew one exposure ago? Arms and cloth move
// relative to the hull, so the rigid motion of the boat is not enough for the
// temporal resolve. One small pass over the crew meshes writes the difference.
import * as T from 'three';

const vertex=/* glsl */`
#include <common>
#include <skinning_pars_vertex>
uniform highp sampler2D lastBones;
uniform mat4 nowView,lastView;
varying vec4 nowClip,lastClip;
mat4 lastBone(float i){
  int size=textureSize(lastBones,0).x,j=int(i)*4,x=j%size,y=j/size;
  return mat4(texelFetch(lastBones,ivec2(x,y),0),texelFetch(lastBones,ivec2(x+1,y),0),
    texelFetch(lastBones,ivec2(x+2,y),0),texelFetch(lastBones,ivec2(x+3,y),0));
}
void main(){
  #include <skinbase_vertex>
  vec4 v=vec4(position,1.);
  vec4 now=(boneMatX*skinWeight.x+boneMatY*skinWeight.y+boneMatZ*skinWeight.z+boneMatW*skinWeight.w)*v;
  vec4 old=(lastBone(skinIndex.x)*skinWeight.x+lastBone(skinIndex.y)*skinWeight.y
    +lastBone(skinIndex.z)*skinWeight.z+lastBone(skinIndex.w)*skinWeight.w)*v;
  nowClip=nowView*vec4(now.xyz,1.);lastClip=lastView*vec4(old.xyz,1.);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(now.xyz,1.);
}`;
const fragment=/* glsl */`
varying vec4 nowClip,lastClip;
void main(){
  vec2 move=.5*(nowClip.xy/nowClip.w-lastClip.xy/lastClip.w);
  gl_FragColor=vec4(lastClip.w>0.?move:vec2(0.),0.,1.);
}`;

export class MotionPass{
  constructor(){
    this.scene=new T.Scene();this.scene.matrixWorldAutoUpdate=false;
    this.target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,format:T.RGFormat,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false});
    this.target.texture.name='Crew motion';
    this.twins=new Map();this.clear=new T.Color();
    this.local=new T.Matrix4();
  }
  // A mesh of the crew once more, with the same skin and this shader.
  twin(mesh,person){
    if(!this.twins.has(mesh)){
      const U=value=>({value});
      const material=new T.ShaderMaterial({name:'Crew motion',vertexShader:vertex,fragmentShader:fragment,
        uniforms:{lastBones:U(null),nowView:U(new T.Matrix4()),lastView:U(new T.Matrix4())},
        side:mesh.material.side,toneMapped:false,blending:T.NoBlending});
      const twin=new T.SkinnedMesh(mesh.geometry,material);
      twin.bindMode=T.DetachedBindMode;twin.skeleton=person.joints;
      twin.frustumCulled=false;twin.matrixAutoUpdate=twin.matrixWorldAutoUpdate=false;
      this.twins.set(mesh,twin);this.scene.add(twin);
    }
    return this.twins.get(mesh);
  }
  render(renderer,camera,{cleanVP,priorCleanVP,hull,priorHull},size,people){
    for(const twin of this.twins.values())twin.visible=false;
    for(const person of people)for(const mesh of person.levels[person.level]){
      if(!mesh.visible||mesh.material.transparent||!mesh.layers.test(camera.layers))continue;
      const twin=this.twin(mesh,person),u=twin.material.uniforms;
      twin.visible=true;twin.layers.mask=mesh.layers.mask;
      twin.matrixWorld.copy(mesh.matrixWorld);
      // Everything between the hull and this mesh stands still.
      this.local.copy(hull).invert().multiply(mesh.matrixWorld);
      u.lastBones.value=person.joints.lastTexture;
      u.nowView.value.multiplyMatrices(cleanVP,mesh.matrixWorld);
      u.lastView.value.multiplyMatrices(priorCleanVP,priorHull).multiply(this.local);
    }
    this.target.setSize(size.x,size.y);
    const target=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),shadows=renderer.shadowMap.autoUpdate;
    renderer.getClearColor(this.clear);
    try{
      renderer.shadowMap.autoUpdate=false;
      renderer.setRenderTarget(this.target);renderer.setClearColor(0,0);renderer.clear();
      renderer.render(this.scene,camera);
    }finally{
      renderer.setRenderTarget(target);renderer.setClearColor(this.clear,alpha);renderer.shadowMap.autoUpdate=shadows;
    }
    return this.target.texture;
  }
  dispose(){
    this.target.dispose();
    for(const twin of this.twins.values())twin.material.dispose();
  }
}
