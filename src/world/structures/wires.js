// Power lines, stays, antennas. A wire is thinner than a pixel for most of its
// life: it is drawn as a ribbon that faces the viewer, never thinner than a
// pixel, and gives up opacity instead of width.
import * as T from 'three';
import {mainView,tags} from '../../surface-tag.js';

const vertex=/* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
attribute vec3 other;
attribute vec4 paint;
attribute vec2 side;
uniform float pixel;
varying vec3 vPaint;varying float vShare;varying vec3 vViewPosition;varying float vAcross;varying vec3 vAxis;
void main(){
  vec4 a=viewMatrix*vec4(position,1.),b=viewMatrix*vec4(other,1.);
  vec3 axis=normalize(b.xyz-a.xyz);
  float width=paint.a,least=.55*pixel*max(.2,-a.z);
  float drawn=max(width,least);
  vShare=width/drawn;vPaint=paint.rgb;vAcross=side.x;vAxis=axis*side.y;
  vec3 out_=normalize(cross(axis,-a.xyz)+vec3(1e-6))*side.x*side.y;
  a.xyz+=out_*drawn;
  vViewPosition=-a.xyz;
  gl_Position=projectionMatrix*a;
}`;
const fragment=/* glsl */`
#include <common>
#include <lights_pars_begin>
uniform bool mainView;uniform float ditherPhase;
varying vec3 vPaint;varying float vShare;varying vec3 vViewPosition;varying float vAcross;varying vec3 vAxis;
void main(){
  float n=fract(52.9829189*fract(dot(gl_FragCoord.xy+ditherPhase*5.588238,vec2(.06711056,.00583715))));
  if(n>vShare)discard;
  vec3 v=normalize(vViewPosition),t=normalize(vAxis),s=normalize(cross(t,v)),f=cross(s,t);
  vec3 normal=normalize(s*vAcross+f*sqrt(max(0.,1.-vAcross*vAcross)));
  vec3 light=vec3(.30,.36,.45)*.8;
  #if NUM_DIR_LIGHTS>0
    light=directionalLights[0].color*(max(0.,dot(normal,directionalLights[0].direction))+.16);
  #endif
  gl_FragColor=vec4(vPaint*light*.3183,mainView?${(tags.land+.01).toFixed(3)}:1.);
}`;

export class Wires{
  constructor(){this.data=[];}
  // points: [[x,y,z],...], linear colour
  add(points,radius,colour){for(let i=1;i<points.length;i++)this.data.push([points[i-1],points[i],radius,colour])}
  // Hanging wire: sag in metres at mid span.
  hang(a,b,sag,radius,colour,n=14){
    const pts=[];
    for(let i=0;i<=n;i++){const t=i/n;pts.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t-4*sag*t*(1-t),a[2]+(b[2]-a[2])*t])}
    this.add(pts,radius,colour);
  }
  build(shared){
    const n=this.data.length;
    if(!n)return null;
    const p=new Float32Array(12*n),o=new Float32Array(12*n),c=new Float32Array(16*n),s=new Float32Array(8*n),index=new Uint32Array(6*n);
    this.data.forEach(([a,b,r,col],i)=>{
      for(let k=0;k<4;k++){
        const first=k<2,at=first?a:b,to=first?b:a,v=4*i+k;
        p.set(at,3*v);o.set(to,3*v);c.set([...col,r],4*v);s[2*v]=k%2?1:-1;s[2*v+1]=first?1:-1;
      }
      index.set([4*i,4*i+1,4*i+2,4*i+1,4*i+3,4*i+2],6*i);
    });
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('other',new T.BufferAttribute(o,3));
    g.setAttribute('paint',new T.BufferAttribute(c,4));g.setAttribute('side',new T.BufferAttribute(s,2));g.setIndex(new T.BufferAttribute(index,1));
    const m=new T.ShaderMaterial({name:'Wires',vertexShader:vertex,fragmentShader:fragment,lights:true,toneMapped:false,side:T.DoubleSide,
      uniforms:{...T.UniformsUtils.clone(T.UniformsLib.lights),pixel:{value:.001},ditherPhase:shared.ditherPhase,mainView}});
    const mesh=new T.Mesh(g,m);
    mesh.name='Wires';mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;mesh.userData.mirror=false;
    mesh.onBeforeRender=(renderer,scene,camera)=>{
      const t=renderer.getRenderTarget(),h=t?t.height:renderer.domElement.height;
      m.uniforms.pixel.value=2/(h*Math.abs(camera.projectionMatrix.elements[5]));
      m.uniformsNeedUpdate=true;
    };
    this.data=[];
    return mesh;
  }
}
