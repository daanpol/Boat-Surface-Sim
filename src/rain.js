import {dryInteriorGLSL} from './dry-interior.js';
import * as T from 'three';

const capacity=49152;

// Each seed describes a falling drop in a repeating volume. Wrap only
// beyond the outer fade so a camera cut or orbit cannot drag a curtain
// of rain with it. Simulation time drives both motion and pause.
const vertexShader=/* glsl */`
attribute vec4 dropSeed;
uniform float time,bufferHeight,intensity;
uniform vec2 windVelocity;
varying vec3 rainWorld;
varying vec2 coord;
varying float strength;
void main(){
  float size=dropSeed.w;
  vec3 jitter=fract(dropSeed.xyz*vec3(19.45,37.31,15.77));
  // Small drops settle slowly and travel farther with the wind.
  float fall=3.1+5.9*size;
  vec2 drift=windVelocity*(.96-.19*size+.10*(jitter.z-.5))+.41*(jitter.xy-.5);
  vec3 velocity=vec3(drift.x,-fall,drift.y);
  float span=28.+26.*jitter.z;
  vec3 local=mod(span*dropSeed.xyz+velocity*time-cameraPosition,span)-.5*span;
  float distanceM=length(local);
  vec3 centre=mat3(viewMatrix)*local;
  coord=2.*position.xy;
  strength=0.;
  if(centre.z>-.24||distanceM<.78||distanceM>=span*.50){
    gl_Position=vec4(0.,0.,2.,1.);return;
  }

  // Extrude a thin ribbon across the projected trajectory. The two
  // ends keep their own depth, clipping correctly into waves and decks.
  vec3 v=mat3(viewMatrix)*velocity;
  vec2 motion=v.xy-centre.xy*(v.z/centre.z);
  float speed=length(motion);
  vec2 axis=speed>.001?motion/speed:vec2(0.,1.);
  vec2 across=vec2(-axis.y,axis.x);
  float unitPerPx=-2.*centre.z/(projectionMatrix[1][1]*bufferHeight);
  float width=max(1.75*unitPerPx,.0014+.0038*size);
  float shutter=min(.014+.008*jitter.y,.084*distanceM/max(.1,speed));
  vec3 p=centre+position.y*shutter*v;
  p.xy+=width*(position.x*across+position.y*axis);
  rainWorld=cameraPosition+p*mat3(viewMatrix);
  gl_Position=projectionMatrix*vec4(p,1.);

  float fade=smoothstep(.78,2.7,distanceM)*(1.-smoothstep(.31,.5,distanceM/span));
  float coverage=clamp((.002+.004*size)/width,.32,1.);
  strength=fade*coverage*(.36+.34*size)*(.60+.54*jitter.x)*(.74+.26*intensity);
}`;
const fragmentShader=/* glsl */`
${dryInteriorGLSL}
uniform vec3 tint;
varying vec3 rainWorld;
varying vec2 coord;
varying float strength;
void main(){
  float mask=(1.-smoothstep(.06,1.,abs(coord.x)))*(1.-smoothstep(.52,1.,abs(coord.y)));
  float alpha=mask*strength*(.88+.12*coord.y);
  if(alpha<.003 || insideBoat(rainWorld,true))discard;
  gl_FragColor=vec4(tint,alpha);
  #include <colorspace_fragment>
}`;

export class Rain{
  constructor(scene,interior){
    const geometry=new T.InstancedBufferGeometry();
    const plane=new T.PlaneGeometry(1,1);
    geometry.setIndex(plane.index);
    geometry.setAttribute('position',plane.attributes.position);
    geometry.instanceCount=0;
    const seeds=new Uint16Array(capacity*4);
    let seed=0xadecc45;
    for(let i=0;i<seeds.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      seeds[i]=seed>>>16;
    }
    geometry.setAttribute('dropSeed',new T.InstancedBufferAttribute(seeds,4,true));
    const u=this.uniforms={...interior,time:{value:0},bufferHeight:{value:1},intensity:{value:0},
      windVelocity:{value:new T.Vector2()},tint:{value:new T.Vector3()}};
    const material=new T.ShaderMaterial({
      name:'Rain streaks',vertexShader,fragmentShader,uniforms:u,
      transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
      side:T.DoubleSide,forceSinglePass:true,
      // Preserve the shutter's surface tags in the scene alpha channel.
      blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
    });
    this.mesh=new T.Mesh(geometry,material);
    this.mesh.name='Wind-driven rain';
    this.mesh.visible=false;this.mesh.frustumCulled=false;this.mesh.renderOrder=6;
    scene.add(this.mesh);
  }

  update(sea,camera,env,bufferHeight){
    const u=this.uniforms,sky=sea.uniforms;
    const amount=T.MathUtils.clamp((env.rain??0)/100,0,1);
    this.mesh.visible=amount>0&&!env.xray&&sky.eyeDepth.value<=0;
    this.mesh.geometry.instanceCount=this.mesh.visible?Math.ceil(capacity*amount**.55):0;
    if(!this.mesh.visible)return;
    const day=sky.day.value,dusk=sky.dusk.value,flash=sea.weather?.flash??0;
    u.time.value=sea.time;
    u.intensity.value=Math.sqrt(amount);
    u.bufferHeight.value=bufferHeight;
    u.windVelocity.value.copy(sky.windDir.value).multiplyScalar(env.wind);
    u.tint.value.set(.82+.21*dusk,.94-.15*dusk,1.-.38*dusk)
      .multiplyScalar(.09+.97*day).addScalar(1.8*flash);
  }

  dispose(){
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
