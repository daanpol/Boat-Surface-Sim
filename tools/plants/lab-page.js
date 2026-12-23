// Page for looking at the plants outside the simulator: a sun, a sky, a plain
// ground, and pictures that are averaged over many jittered frames, as temporal
// AA does. Built and driven by tools/plants/lab.mjs.
import * as T from 'three';
import {loadPlants,Plants} from '../../src/world/plants.js';
import {shoreList,shoreGround} from '../../src/world/plants-lab.js';

const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.1,12000);
const sun=new T.DirectionalLight(0xffffff,1);
sun.castShadow=true;
Object.assign(sun.shadow.camera,{left:-160,right:160,top:160,bottom:-160,near:1,far:900});
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0008;
scene.add(sun,sun.target);

// A clear marine sky over sunlit ground, in linear light.
function sky(dir,ground){
  const w=256,h=128,data=new Float32Array(4*w*h),v=new T.Vector3();
  for(let y=0,o=0;y<h;y++)for(let x=0;x<w;x++,o+=4){
    const el=((y+.5)/h-.5)*Math.PI,az=((x+.5)/w-.5)*2*Math.PI;
    v.set(Math.cos(el)*Math.cos(az),Math.sin(el),Math.cos(el)*Math.sin(az));
    const haze=Math.exp(-5*Math.max(0,v.y)),halo=.9*Math.max(0,v.dot(dir))**24;
    data.set([...(v.y<0?ground:[.20+.50*haze+halo,.33+.46*haze+.92*halo,.60+.34*haze+.8*halo]),1],o);
  }
  const t=new T.DataTexture(data,w,h,T.RGBAFormat,T.FloatType);
  t.mapping=T.EquirectangularReflectionMapping;t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;
  return t;
}

const flat='void main(){gl_Position=vec4(position.xy,0.,1.);}';
const show=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:{map:{value:null},gain:{value:1}},depthTest:false,vertexShader:flat,
  fragmentShader:`uniform sampler2D map;
#define toneMappingExposure gain
#include <tonemapping_pars_fragment>
void main(){gl_FragColor=vec4(ACESFilmicToneMapping(texelFetch(map,ivec2(gl_FragCoord.xy),0).rgb),1.);
#include <colorspace_fragment>
}`}));
const add=new T.Mesh(show.geometry,new T.ShaderMaterial({uniforms:{map:{value:null},k:{value:1}},depthTest:false,transparent:true,blending:T.CustomBlending,
  blendSrc:T.OneFactor,blendDst:T.OneFactor,blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneFactor,vertexShader:flat,
  fragmentShader:'uniform sampler2D map;uniform float k;void main(){gl_FragColor=k*texelFetch(map,ivec2(gl_FragCoord.xy),0);}'}));
show.frustumCulled=add.frustumCulled=false;

const ground=new T.Mesh(new T.PlaneGeometry(8000,8000).rotateX(-Math.PI/2),new T.MeshStandardMaterial({roughness:1}));
ground.receiveShadow=true;
const backdrop=new T.Mesh(new T.SphereGeometry(9000,48,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
  vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'varying vec3 d;void main(){float h=exp(-5.*max(0.,normalize(d).y));gl_FragColor=vec4(vec3(.20,.33,.60)+h*vec3(.50,.46,.34),1.);}'}));
backdrop.frustumCulled=false;
scene.add(ground,backdrop);

const kits=new Map(),shores=new Map();
let plants,shore;
async function kitFor(species){
  const key=species.join();
  if(!kits.has(key))kits.set(key,await loadPlants(renderer,species));
  return kits.get(key);
}

function listOf(want){
  const species=[...new Set(want.map(p=>p.s))].sort(),data=new Float32Array(6*want.length),kind=new Uint8Array(want.length);
  want.forEach((p,i)=>{data.set([p.x??0,p.y??0,p.z??0,p.h,p.yaw??i*2.4,p.tint??(i*.618)%1],6*i);kind[i]=species.indexOf(p.s)});
  return {species,data,kind};
}

window.lab={
  T,renderer,scene,camera,
  get plants(){return plants},
  // {plants:[{s,h,x,y,z,yaw,tint}], eye, look, fov, sun:[azimuth,elevation], soil:[r,g,b], wind, bias, frames, gain}
  // or region: 'keys' for one of the test shores of plants-lab.js, with the waterline at x = 0
  async shoot({plants:want,region,eye,look,fov=38,sun:[az,el]=[140,48],soil=[.16,.14,.10],wind=5,bias=1,frames=16,gain=1,time=3}){
    const list=region?shoreList(region):listOf(want),t0=performance.now(),kit=await kitFor(list.species),loadMs=performance.now()-t0;
    plants?.dispose();
    if(shore)shore.visible=false;
    if(region){
      if(!shores.has(region)){const m=shoreGround(region);shores.set(region,m);scene.add(m)}
      shore=shores.get(region);shore.visible=true;
    }
    plants=new Plants(kit,list);
    plants.zoomBias=bias;
    scene.add(plants.root);
    const a=az*Math.PI/180,e=el*Math.PI/180,dir=new T.Vector3(Math.sin(a)*Math.cos(e),Math.sin(e),-Math.cos(a)*Math.cos(e));
    sun.position.copy(dir).multiplyScalar(400);sun.color.setRGB(1,.94,.84);sun.intensity=3.3;
    scene.environment?.dispose();scene.environment=sky(dir,soil.map(v=>v*.9*(.3+e)));
    ground.material.color.setRGB(...soil);
    const w=innerWidth,h=innerHeight;
    renderer.setPixelRatio(1);renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.fov=fov;camera.position.fromArray(eye);camera.lookAt(new T.Vector3().fromArray(look));
    camera.updateMatrixWorld();backdrop.position.copy(camera.position);
    const plain={minFilter:T.NearestFilter,magFilter:T.NearestFilter};
    const one=new T.WebGLRenderTarget(w,h,{...plain,type:T.HalfFloatType}),sum=new T.WebGLRenderTarget(w,h,{...plain,type:T.FloatType,depthBuffer:false});
    const sea={uniforms:{keyDir:{value:dir},windDir:{value:new T.Vector2(.8,.6)},wind:{value:wind},time:{value:time}}};
    renderer.setRenderTarget(sum);renderer.setClearColor(0,0);renderer.clear();
    let cpu=0;
    for(let k=0;k<frames;k++){
      camera.updateProjectionMatrix();
      if(frames>1){
        const m=camera.projectionMatrix.elements;
        m[8]+=((k*.7548777+.5)%1-.5)*2/w;m[9]+=((k*.5698403+.5)%1-.5)*2/h;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
      const t=performance.now();
      plants.update(camera,sea);
      cpu+=performance.now()-t;
      renderer.autoClear=true;
      renderer.setRenderTarget(one);renderer.render(scene,camera);
      renderer.autoClear=false;
      add.material.uniforms.map.value=one.texture;add.material.uniforms.k.value=1/frames;
      renderer.setRenderTarget(sum);renderer.render(add,camera);
    }
    renderer.setRenderTarget(null);
    show.material.uniforms.map.value=sum.texture;show.material.uniforms.gain.value=gain;
    renderer.render(show,camera);
    one.dispose();sum.dispose();
    return {...plants.stats,cpu:+(cpu/frames).toFixed(3),loadMs:Math.round(loadMs),error:renderer.getContext().getError()};
  },
  // GPU time of one frame, in milliseconds.
  async time({frames=40}={}){
    const gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if(!ext)return null;
    const target=new T.WebGLRenderTarget(innerWidth,innerHeight,{type:T.FloatType}),out=[];
    renderer.autoClear=true;
    for(let k=0;k<frames;k++){
      const q=gl.createQuery();
      renderer.setRenderTarget(target);
      gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
      renderer.render(scene,camera);
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      for(let i=0;i<500&&!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE);i++)await new Promise(r=>setTimeout(r,1));
      out.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);
    }
    renderer.setRenderTarget(null);target.dispose();
    out.sort((a,b)=>a-b);
    return {median:+out[frames>>1].toFixed(3),low:+out[frames/10|0].toFixed(3)};
  }
};
