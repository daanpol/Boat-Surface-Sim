import * as T from 'three';

export const filmStocks=[
  ['off','Off'],['negative','Warm negative 200'],['slide','Coastal slide 50'],
  ['cinema','Cinema tungsten 500'],['silver','Silver B&W 400']
];
export const filmDefaults={film:'off',filmMix:1,grain:.25,halation:.42,vignette:.25};
export const filmKnobs={filmMix:'Film strength',grain:'Grain',halation:'Halation',vignette:'Vignette'};
export function checkFilm(env){
  if(!filmStocks.some(([id])=>id===env.film)||
    Object.keys(filmKnobs).some(k=>!Number.isFinite(env[k])||env[k]<0||env[k]>1))
    throw Error('Invalid film simulation.');
}

// Light falloff and backscatter precede the display curve. Dye response
// and grain follow it, before the single output transfer. These are
// original creative profiles.
export const filmShader=/* glsl */`
uniform int stock;
uniform vec4 filmControls;
uniform float grainFrame;
uniform sampler2D scatteredLight;

vec3 exposeFilm(vec3 c){
  vec2 q=tex*2.-1.;
  float r2=dot(q,q)*.5;
  float falloff=1./(1.+r2*filmControls.w*.96);
  if(filmControls.z>0.){
    float halo=texture2D(scatteredLight,tex).r;
    vec3 tint=stock==4?vec3(.11):vec3(.38,.083,.026);
    c+=tint*halo*filmControls.z/max(photoScale,.001);
  }
  return c*falloff*falloff;
}

float filmNoise(vec2 p){
  vec3 q=fract(vec3(p,grainFrame)*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec3 developFilm(vec3 c){
  // Shape the toe, midtones and shoulder in a perceptual working space.
  vec3 p=sqrt(clamp(c,0.,1.));
  float l=dot(p,vec3(.24,.67,.09));
  vec3 toe=p*p*(3.-2.*p);
  float low=1.-smoothstep(.06,.57,l),high=smoothstep(.43,1.,l);
  float grainGain=1.;
  if(stock==1){
    p=mix(vec3(l),p,.91);
    p=mix(p,toe,.13)*vec3(1.,.959,.914)+vec3(.026,.028,.042);
    p+=low*vec3(.019,.032,.046)+high*vec3(.018,.012,.0);
  }else if(stock==2){
    p=mix(vec3(l),p,1.22);
    p=mix(p,toe,.38)+vec3(-.011,.006,.034)*(1.-high);
    grainGain=.48;
  }else if(stock==3){
    p=mix(vec3(l),p,.89);
    p=mix(p,toe,.28)+vec3(-.041,.039,.065)*(1.-high)+vec3(.073,.008,-.064)*high;
    p+=vec3(.017,.014,.017)*low;
    grainGain=1.34;
  }else if(stock==4){
    float silver=sqrt(dot(clamp(c,0.,1.),vec3(.34,.56,.10)));
    p=vec3(.016+.968*mix(silver,smoothstep(.04,.96,silver),.47));
    grainGain=1.6;
  }
  if(filmControls.y>0.){
    vec2 px=floor(gl_FragCoord.xy);
    float n=filmNoise(px)+filmNoise(px+vec2(91.,173.))-1.;
    p+=n*filmControls.y*grainGain*(.025+.109*4.*l*(1.-l));
  }
  p=clamp(p,0.,1.);
  return p*p;
}
`;

// Quarter-size mask with a separable Gaussian. An 8-bit target is
// renderable and linearly filterable even on the HDR fallback path.
const scatter=/* glsl */`
varying vec2 tex;
uniform sampler2D source;
uniform float scale;
uniform vec2 axis;
uniform sampler2D exposureMap;
void main(){
  vec2 pixel=1./vec2(textureSize(source,0));
  float result=0.;
  if(scale>0.){
    float gain=texelFetch(exposureMap,ivec2(0),0).z;
    for(int y=0;y<4;y++)for(int x=0;x<4;x++){
      vec3 rgb=texture2D(source,tex+(vec2(x,y)-1.5)*pixel).rgb;
      float intensity=dot(max(rgb,vec3(0.)),vec3(.2126,.7152,.0722))*gain;
      result+=smoothstep(.7,3.8,intensity)/16.;
    }
  }else{
    vec2 d=pixel*axis;
    result=texture2D(source,tex).r*.227027;
    for(int i=-1;i<=1;i+=2){
      result+=texture2D(source,tex+float(i)*1.384615*d).r*.316216;
      result+=texture2D(source,tex+float(i)*3.230769*d).r*.070270;
    }
  }
  gl_FragColor=vec4(result,0.,0.,1.);
}
`;

export class Film {
  constructor(){
    this.uniforms={stock:{value:0},filmControls:{value:new T.Vector4()},grainFrame:{value:0},scatteredLight:{value:null}};
  }
  prepare(renderer,frame,size,state,exposureMap){
    const env=state.filmSettings??filmDefaults,u=this.uniforms;
    const id=filmStocks.findIndex(([key])=>key===env.film);
    const active=!state.inspect&&id>0&&env.filmMix>0;
    u.stock.value=active?id:0;
    u.filmControls.value.set(env.filmMix,env.grain,env.halation,env.vignette);
    u.grainFrame.value=Math.floor((state.time??0)*24)%4096;
    u.scatteredLight.value=null;
    if(!active||!env.halation){
      if(this.pass)this.dispose();
      return;
    }
    if(!this.pass){
      const target=()=>new T.WebGLRenderTarget(1,1,{depthBuffer:false});
      this.a=target();this.b=target();
      this.camera=new T.Camera();
      this.pass=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
        uniforms:{source:{value:null},axis:{value:new T.Vector2()},scale:{value:0},exposureMap:{value:null}},
        vertexShader:'varying vec2 tex;void main(){tex=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:scatter,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
      }));
      this.pass.frustumCulled=false;
    }
    const w=Math.ceil(size.x/4),h=Math.ceil(size.y/4);
    this.a.setSize(w,h);this.b.setSize(w,h);
    const uniforms=this.pass.material.uniforms,previous=renderer.getRenderTarget();
    const draw=(src,target,x,y,scale)=>{
      uniforms.source.value=src;uniforms.axis.value.set(x,y);uniforms.scale.value=scale;
      renderer.setRenderTarget(target);renderer.render(this.pass,this.camera);
    };
    try{
      const width=Math.max(.6,h/235);
      uniforms.exposureMap.value=exposureMap;
      draw(frame,this.a,0,0,1);
      draw(this.a.texture,this.b,width,0,0);
      draw(this.b.texture,this.a,0,width,0);
      u.scatteredLight.value=this.a.texture;
    }finally{renderer.setRenderTarget(previous)}
  }
  dispose(){
    if(!this.pass)return;
    this.a.dispose();this.b.dispose();this.pass.geometry.dispose();this.pass.material.dispose();
    this.pass=this.a=this.b=null;this.uniforms.scatteredLight.value=null;
  }
}
