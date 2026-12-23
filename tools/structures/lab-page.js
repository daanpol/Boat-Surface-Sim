// Page for looking at structures outside the simulator: sun with a shadow map,
// a sky for reflections, dark water, pictures averaged over jittered frames.
import * as T from 'three';
import {loadStructures,Structures} from '../../src/world/structures.js';
import {mainView} from '../../src/surface-tag.js';
import '../../src/sun-shadow.js';
import {matchDepth} from '../../src/scene-depth.js';

const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,antialias:false,reversedDepthBuffer:true,powerPreference:'high-performance'});
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
renderer.toneMapping=T.NoToneMapping;
const kits=new Map();
const skyShader=`
vec3 skyAt(vec3 d,vec3 sun){
  float h=max(d.y,0.),m=max(dot(d,sun),0.);
  vec3 c=mix(vec3(.62,.74,.86),vec3(.10,.24,.56),pow(h,.45))*1.05;
  c+=vec3(1.,.8,.55)*(.25*pow(m,8.)+.6*pow(m,64.));
  vec2 q=d.xz/(h+.12);float w=0.,a=.5;for(int i=0;i<6;i++){w+=a*(sin(q.x*1.7+sin(q.y*1.3+float(i)))*sin(q.y*1.9+cos(q.x*1.1-float(i)*2.)));q=mat2(1.6,1.2,-1.2,1.6)*q+3.1;a*=.55;}
  c=mix(c,vec3(1.25),.6*smoothstep(.12,.55,w)*smoothstep(.03,.25,h));
  return d.y<0.?mix(vec3(.05,.10,.12),vec3(.45,.58,.66),exp(d.y*9.)):c;
}`;
function sky(sun){
  const scene=new T.Scene(),m=new T.Mesh(new T.SphereGeometry(500,48,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{sun:{value:sun}},
    vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 d;uniform vec3 sun;${skyShader}void main(){gl_FragColor=vec4(skyAt(normalize(d),sun),1.);}`}));
  scene.add(m);return scene;
}
const water=sun=>new T.ShaderMaterial({uniforms:{sun:{value:sun},deep:{value:new T.Color(.012,.06,.075)}},
  vertexShader:'varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 w;uniform vec3 sun,deep;${skyShader}
  void main(){vec3 v=normalize(w-cameraPosition);float d=length(w-cameraPosition),k=1./(1.+d*.02);
    vec2 s=vec2(sin(w.x*.9+w.z*.5)+.7*sin(w.x*2.3-w.z*1.9)+.5*sin(w.x*5.1+w.z*4.3),sin(w.z*1.1-w.x*.4)+.7*sin(w.z*2.7+w.x*1.7)+.5*sin(w.z*4.7-w.x*5.3))*.055*k;
    vec3 n=normalize(vec3(-s.x,1.,-s.y)),r=reflect(v,n);r.y=abs(r.y);
    float f=.02+.98*pow(1.-max(0.,dot(n,-v)),5.);
    gl_FragColor=vec4(mix(deep,skyAt(r,sun),f),.2);}`});

window.lab={async shoot(o){
  const {place='keys',lists={},eye=[10,3,20],look=[0,3,0],fov=45,sun=[150,45],night=0,time=10,frames=24,land=false,exposure=1.05,far=20000}=o;
  const [az,el]=sun.map(v=>v*Math.PI/180),dir=new T.Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),-Math.cos(az)*Math.cos(el));
  const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);
  if(!kits.has(place))kits.set(place,await loadStructures(renderer,place));
  const scene=new T.Scene(),s=new Structures(kits.get(place),lists,{ground:()=>0,course:o.course});
  scene.add(s.root);
  const back=sky(dir),pm=new T.PMREMGenerator(renderer);
  scene.environment=pm.fromScene(back,0,.1,1000).texture;scene.background=null;
  const light=new T.DirectionalLight(0xfff1de,3.6);
  light.position.copy(dir).multiplyScalar(400).add(new T.Vector3(...look));light.target.position.set(...look);
  light.castShadow=true;light.shadow.mapSize.set(4096,4096);
  const span=o.span??Math.max(30,Math.min(260,1.2*Math.hypot(...eye.map((v,i)=>v-look[i]))));
  Object.assign(light.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:10,far:900});
  matchDepth(renderer,light.shadow.camera);
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.normalBias=span/2048;scene.add(light,light.target);
  const ground=new T.Mesh(new T.PlaneGeometry(24000,24000).rotateX(-Math.PI/2),land?new T.MeshStandardMaterial({color:0x9c9379,roughness:.95}):water(dir));
  ground.receiveShadow=land;scene.add(ground);
  const camera=new T.PerspectiveCamera(fov,w/h,.2,far);
  matchDepth(renderer,camera);
  camera.position.set(...eye);camera.lookAt(...look);camera.updateMatrixWorld();
  // Average jittered frames in half float, then a plain film curve.
  const target=new T.WebGLRenderTarget(w,h,{type:T.HalfFloatType}),sum=new T.WebGLRenderTarget(w,h,{type:T.FloatType,depthBuffer:false});
  const quad=new T.Mesh(new T.PlaneGeometry(2,2)),flat=new T.Scene(),cam=new T.Camera();quad.frustumCulled=false;flat.add(quad);
  const add=new T.ShaderMaterial({depthTest:false,depthWrite:false,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,uniforms:{map:{value:target.texture},k:{value:1/frames}},
    vertexShader:'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'varying vec2 u;uniform sampler2D map;uniform float k;void main(){gl_FragColor=vec4(min(texture2D(map,u).rgb,vec3(30.))*k,k);}'});
  const film=new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:{map:{value:sum.texture},e:{value:exposure}},vertexShader:add.vertexShader,
    fragmentShader:`varying vec2 u;uniform sampler2D map;uniform float e;void main(){vec3 x=texture2D(map,u).rgb*e*.72;x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);x=clamp(x,0.,1.);
      gl_FragColor=vec4(mix(12.92*x,1.055*pow(x,vec3(1./2.4))-.055,step(.0031308,x)),1.);}`});
  s.uniforms.nightLights.value=night;
  renderer.setRenderTarget(sum);renderer.setClearColor(0,0);renderer.clear();renderer.autoClear=false;
  const halton=(i,b)=>{let f=1,r=0;while(i){f/=b;r+=f*(i%b);i=Math.floor(i/b)}return r};
  let draws=0;
  const p=camera.projectionMatrix;
  const clean=p.clone();
  for(let i=0;i<frames;i++){
    p.copy(clean);p.elements[8]+=(2*halton(i+1,2)-1)/w;p.elements[9]+=(2*halton(i+1,3)-1)/h;camera.projectionMatrixInverse.copy(p).invert();
    s.update(camera,null,time);s.uniforms.nightLights.value=night;
    mainView.value=true;
    renderer.setRenderTarget(target);renderer.clear();
    const sc=back.children[0];sc.position.copy(camera.position);sc.renderOrder=-1;sc.material.depthTest=false;
    const bc=camera.clone();bc.near=.1;
    renderer.render(back,camera);
    renderer.info.autoReset=false;renderer.info.reset();
    renderer.render(scene,camera);draws=renderer.info.render.calls;
    renderer.info.autoReset=true;
    quad.material=add;renderer.setRenderTarget(sum);renderer.render(flat,cam);
  }
  renderer.setRenderTarget(null);quad.material=film;renderer.render(flat,cam);renderer.autoClear=true;
  const out={items:s.count,draws,...s.batch.stats,cut:s.batch.cutStats?.items,error:renderer.getContext().getError()};
  let ms;
  if(o.timing){
    const gl=renderer.getContext(),one=new Uint8Array(4),spend=n=>{const t=performance.now();for(let i=0;i<n;i++){s.update(camera,null,time);renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,camera)}gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,one);return performance.now()-t};
    spend(20);const with_=spend(200)/200;s.root.visible=false;spend(20);const without=spend(200)/200;ms={frame:+with_.toFixed(3),structures:+(with_-without).toFixed(3)};
    renderer.setRenderTarget(null);renderer.render(flat,cam);
  }
  s.dispose();target.dispose();sum.dispose();scene.environment.dispose();pm.dispose();light.shadow.dispose();
  return {...out,ms};
},
// The synthesised layers as flat pictures for Blender and for a look.
async layer(i,kind){
  const {surfaces:s}=kits.get('keys')??(kits.set('keys',await loadStructures(renderer,'keys')),kits.get('keys'));
  renderer.setSize(1024,1024,false);
  const m=new T.ShaderMaterial({glslVersion:T.GLSL3,uniforms:{map:{value:kind==='albedo'?s.colour:s.relief},layer:{value:i}},depthTest:false,
    vertexShader:'out vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`precision highp sampler2DArray;in vec2 u;out vec4 o;uniform sampler2DArray map;uniform float layer;void main(){vec4 t=texture(map,vec3(u,layer));
      ${kind==='albedo'?'vec3 c=min(t.rgb*2.,1.);o=vec4(mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)),1.);':kind==='normal'?'vec2 s=(t.xy-.5)*3.;o=vec4(.5+.5*normalize(vec3(s,1.)),1.);':'o=vec4(vec3(t.z*2.*.8),1.);'}}`});
  const flat=new T.Scene(),quad=new T.Mesh(new T.PlaneGeometry(2,2),m);quad.frustumCulled=false;flat.add(quad);
  renderer.setRenderTarget(null);renderer.render(flat,new T.Camera());
  m.dispose();
}};
