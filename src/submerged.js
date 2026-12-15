import {bankGLSL} from './sandbanks.js';
import {colourTarget} from './cinema.js';
import * as T from 'three';

// Depth-resolved water-column lighting. Use the actual scene depth so a hull
// passing the lens stays crisp while objects across the basin lose contrast.
// A camera below the free surface sees a second, inverted mirror at the
// interface. The Snell cone and mirror are shaded in water-light.js.
const vertex=/* glsl */`
varying vec2 screen;
void main(){
  screen=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`;
const fragment=/* glsl */`
varying vec2 screen;
uniform sampler2D frame,depthMap,foamMap;
uniform mat4 invProject,eyeToWorld;
uniform vec3 keyDir,keyRGB,seaTint,crestTint;
uniform float time,day,eyeDepth,mirrorLevel,flash,overcast;
${bankGLSL}
vec2 illum(vec2 p,float lod){
  // Radiance on a plane normal to the refracted sun. Ripples of different
  // scale move past each other to form transient, thin bands of focused light.
  vec2 a=textureLod(foamMap,p*.042+time*vec2(.013,-.009),lod).rb;
  vec2 b=textureLod(foamMap,p*.081+.12*(a-.5)+time*vec2(-.011,.016),lod).rg;
  return vec2(1.-smoothstep(.0,.062,abs(a.x+.37*b.x-.71)),b.y);
}
void main(){
  float depth=texture2D(depthMap,screen).x;
  vec4 hit=invProject*vec4(screen*2.-1.,depth*2.-1.,1.);
  vec3 ray=normalize(mat3(eyeToWorld)*hit.xyz);
  float path=depth>.999999?110.:min(110.,length(hit.xyz)/max(.000001,hit.w));
  vec3 origin=eyeToWorld[3].xyz;
  bool isBed=false;
  if(shallows>0.){
    float floorHit=traceBank(origin,ray,path);
    if(floorHit<path){
      isBed=true;
      path=floorHit;
    }
  }
  vec3 point=origin+ray*path;
  vec3 sunlight=sunInWater();
  vec2 project=sunlight.xz/max(.2,sunlight.y);
  float sun=day*smoothstep(-.05,.64,keyDir.y);
  float down=max(.0,mirrorLevel-point.y);
  float viewUp=smoothstep(-.42,.78,ray.y);
  float trans=exp(-.060*(eyeDepth+max(0.,-ray.y)*min(path,24.)*.8));
  // Integrate small variations in incident light down the view ray,
  // stopping at the first visible surface. Motion is in world coordinates.
  float veil=0.;
  float segment=min(23.,path);
  for(int j=0;j<5;j++){
    vec3 loc=origin+ray*((float(j)+.5)*.2*segment);
    vec2 patchUV=loc.xz+(mirrorLevel-loc.y)*project;
    vec2 light=textureLod(foamMap,.022*patchUV+time*vec2(.002,-.0017),2.).rb;
    veil+=.2*max(.0,.65*light.x+.35*light.y-.35);
  }
  float forward=pow(max(0.,dot(ray,sunlight)),5.);
  vec3 fog=(seaTint*(.056+.98*viewUp)+crestTint*(.009+.094*viewUp))
          *(.054+.946*day)*(.10+.90*trans)*vec3(.79,.81,1.23);
  fog+=(.002+.24*veil)*(.10+.90*viewUp+1.8*forward)*sun*trans*vec3(.18,.76,.96);
  vec4 raw=texture2D(frame,screen);
  vec3 rgb;
  if(isBed){
    float pixelWidth=max(.001,2.*path*invProject[1].y/float(textureSize(frame,0).y));
    rgb=sandRadiance(point,pixelWidth,1.-.86*overcast);
  }else{
    vec2 caustic=illum(point.xz+down*project,clamp(log2(max(.05,path)*.097),.0,5.));
    float focus=(.68*caustic.x+.46*caustic.y)*exp(-.24*down)*sun*smoothstep(.04,.44,down);
    rgb=raw.rgb*exp(-down*vec3(.14,.059,.038))*(1.+focus*vec3(.58,.94,1.05));
    rgb+=focus*vec3(.013,.045,.055);
  }
  vec3 light=depth>.999999&&!isBed?vec3(0.):exp(-extinction*path);
  vec3 result=mix(fog,rgb,light);
  gl_FragColor=vec4(result,depth<1.?raw.a:0.);
  #include <colorspace_fragment>
}`;

export class WaterColumn{
  constructor(shared,format){
    const uniforms={};
    for(const k of ['islandsOn','hullMask','hullRect','lensActivity','bankMap','bankDepth','waterIOR','extinction','shallows','flash','overcast','foamMap','keyDir','keyRGB','seaTint','crestTint','time','day','eyeDepth','mirrorLevel'])
      uniforms[k]=shared[k];
    this.target=colourTarget(1,1,format,true);
    this.size=new T.Vector2();
    Object.assign(uniforms,{
      frame:{value:this.target.texture},depthMap:{value:this.target.depthTexture},
      invProject:{value:new T.Matrix4()},eyeToWorld:{value:new T.Matrix4()}
    });
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.screen=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Underwater light',uniforms,vertexShader:vertex,fragmentShader:fragment,
      depthWrite:false,depthTest:false,toneMapped:false
    }));
    this.screen.frustumCulled=false;
  }
  render(renderer,scene,camera,sky){
    const sceneTarget=renderer.getRenderTarget();
    if(sceneTarget)this.size.set(sceneTarget.width,sceneTarget.height);
    else renderer.getDrawingBufferSize(this.size);
    const samples=sceneTarget?.samples??0;
    if(samples!==this.target.samples){this.target.dispose();this.target.samples=samples}
    this.target.setSize(this.size.x,this.size.y);
    const u=this.screen.material.uniforms;
    u.invProject.value.copy(camera.projectionMatrixInverse);
    u.eyeToWorld.value.copy(camera.matrixWorld);
    const previous=renderer.getRenderTarget(),visible=sky.visible;
    try{
      sky.visible=false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene,camera);
    }finally{
      sky.visible=visible;
      renderer.setRenderTarget(previous);
    }
    renderer.render(this.screen,this.camera);
  }
  dispose(){
    this.target.dispose();
    this.screen.material.dispose();
    this.screen.geometry.dispose();
  }
}
