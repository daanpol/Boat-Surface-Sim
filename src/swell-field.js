import * as T from 'three';
import {swellGLSL} from './crest-shape.js';
import {screenMaterial} from './gpu-water.js';

// The Gerstner sea as a picture for the pixels. The mesh is too coarse for the
// slopes of its shorter waves beyond a few boat lengths, and summing eighty
// waves again in every pixel is slow. Nested squares around the eye hold the
// slope and the squeeze of all waves they can resolve, the rest turns into
// roughness. Coordinates are material metres.
export const swellLayers=5;
const step=4;
const fragment=count=>/* glsl */`
in vec2 uv0;
out highp vec4 sea;
uniform vec2 centre;
uniform float side,texel;
${swellGLSL(count)}
void main(){
  Swell w=sumSwell(centre+(uv0-.5)*side,1.15*texel);
  sea=vec4(worldSlope(w,1.),w.height);
}`;

export class SwellField{
  constructor(shared,size=512){
    this.size=size;
    // World metres of each square. The shader gets them relative to its anchor.
    this.centres=Array.from({length:swellLayers},()=>new T.Vector2());
    const U=value=>({value});
    this.uniforms={swellMap:U(null),swellCentre:U(Array.from({length:swellLayers},()=>new T.Vector2())),
      swellSide:U(64),swellSpread:U(new T.Vector4())};
    this.target=new T.WebGLArrayRenderTarget(size,size,swellLayers,{type:T.HalfFloatType,
      minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:true,depthBuffer:false,anisotropy:16});
    this.target.texture.name='Gerstner slopes';
    this.uniforms.swellMap.value=this.target.texture;
    const u={centre:U(new T.Vector2()),side:U(1),texel:U(1)};
    for(const k of ['harmonics','orbital','waveCount','chop','nearCrest'])u[k]=shared[k];
    this.material=screenMaterial('Gerstner slopes',fragment(shared.harmonics.value.length/4),u);
  }
  // The finest square resolves the shortest wave with five samples.
  fit(components,wind){
    const u=this.uniforms;
    let top=0,along=0,across=0;
    for(const c of components){
      if(!(c.a>0))continue;
      top=Math.max(top,c.k);
      const s=.5*(c.a*c.k)**2,cos=c.dx*wind.x+c.dz*wind.y;
      along+=s*cos*cos;across+=s*(1-cos*cos);
    }
    const shortest=top?2*Math.PI/top:40;
    u.swellSide.value=T.MathUtils.clamp(this.size*shortest/5,48,512);
    // Slope variance and the footprint over which it disappears.
    u.swellSpread.value.set(along,across,Math.log2(shortest)-1.2,Math.log2(shortest)+2.6);
  }
  render(passes,eye){
    const {target,material,uniforms,size}=this;
    passes.batch(()=>{
      let side=uniforms.swellSide.value;
      for(let i=0;i<swellLayers;i++,side*=step){
        const texel=side/size,u=material.uniforms;
        const c=this.centres[i].set(Math.round(eye.x/texel)*texel,Math.round(eye.z/texel)*texel);
        u.centre.value.copy(c);u.side.value=side;u.texel.value=texel;
        target.texture.generateMipmaps=i===swellLayers-1||!this.allocated;
        passes.draw(material,target,i);
        this.allocated=true;
      }
      target.texture.generateMipmaps=true;
    });
  }
  filter(level){
    if(this.target.texture.anisotropy===level)return;
    this.target.texture.anisotropy=level;
    this.target.dispose();this.allocated=false;
  }
  dispose(){this.target.dispose();this.material.dispose()}
}

export const swellFieldGLSL=/* glsl */`
uniform highp sampler2DArray swellMap;
uniform vec2 swellCentre[${swellLayers}];
uniform float swellSide;
uniform vec4 swellSpread;
vec4 swellLevel(int i,vec2 p,vec2 dx,vec2 dy){
  float k=1./(swellSide*exp2(2.*float(i)));
  return textureGrad(swellMap,vec3((p-swellCentre[i])*k+.5,float(i)),dx*k,dy*k);
}
// Slope xz, squeeze and height of the Gerstner layers.
vec4 swellAt(vec2 p,vec2 dx,vec2 dy){
  vec2 d=abs(p-swellCentre[0]);
  float level=.5*log2(max(.001,max(d.x,d.y)/(.40*swellSide)));
  int i=int(clamp(ceil(level),0.,${swellLayers-1}.));
  vec4 fine=swellLevel(i,p,dx,dy);
  float edge=i==${swellLayers-1}?0.:smoothstep(.62,1.,level-float(i)+1.);
  return edge>0.?mix(fine,swellLevel(i+1,p,dx,dy),edge):fine;
}
`;
