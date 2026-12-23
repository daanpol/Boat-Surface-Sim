import * as T from 'three';
import {cloudLight} from './cloud-light.js';

// Rasterise the same projected Cloud Lab coverage that is visible from
// the boat. A directional texture includes clouds outside the camera
// frustum, so a shaft persists when its opening moves off screen.
const fragment=/* glsl */`
varying vec2 uvSky;
uniform vec3 keyDir,keyRGB;
uniform vec2 windDir;
uniform float time,wind,day,night,dusk;
`+cloudLight+/* glsl */`
void main(){
  float a=6.28318530718*(uvSky.x-.5),y=uvSky.y;
  float r=sqrt(max(0.,1.-y*y)),visible;
  traceClouds(vec3(0.),vec3(r*sin(a),y,r*cos(a)),1.0,visible);
  // A thin bank blocks more direct sunlight than diffuse skylight.
  gl_FragColor=vec4(vec3(smoothstep(.22,.96,visible)),1.);
}`;

export class SunMask{
  constructor(shared,hardware){
    this.target=new T.WebGLRenderTarget(hardware?1152:768,hardware?256:166,{
      depthBuffer:false,wrapS:T.RepeatWrapping,generateMipmaps:false
    });
    this.target.texture.name='Cloud transmission to sun';
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const uniforms={};
    for(const k of ['keyDir','keyRGB','day','dusk','night','time','wind','windDir','foamMap',
       'eagleDome','eagleOrigin','cloudAir','cloudPrevious','cloudBlend','cloudLayer','cloudCover',
       'cloudDetail','cloudEye','clearSky','cloudDeck','hasClouds'])uniforms[k]=shared[k];
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Cloud shadow projection',uniforms,fragmentShader:fragment,
      vertexShader:`varying vec2 uvSky;
        void main(){uvSky=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
    }));
    this.mesh.frustumCulled=false;
  }
  render(renderer){
    const old=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);
      renderer.render(this.mesh,this.camera);
    }finally{renderer.setRenderTarget(old)}
  }
  dispose(){
    this.target.dispose();this.mesh.material.dispose();this.mesh.geometry.dispose();
  }
}

// Intersect the light ray with the marine cloud base. Project that point
// back into the angular texture, accounting for the viewing height.
export const sunVisibility=/* glsl */`
uniform sampler2D sunMask;
uniform bool cloudShadow;
float incidentSun(vec3 relative, float eyeY){
  const float base=550.;
  if(!cloudShadow || relative.y+eyeY>=base)return 1.;
  vec3 hit=(base-eyeY-relative.y)*sun+relative*sun.y;
  hit=normalize(hit);
  vec2 uv=vec2(atan(hit.x,hit.z)/6.28318530718+.5,hit.y);
  float gate=textureLod(sunMask,uv,0.).x;
  return mix(gate,1.,smoothstep(base-80.,base,relative.y+eyeY));
}
`;
