import * as T from 'three';

function hash(n){
  n=Math.imul(n^(n>>>16),0x7feb352d);
  n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}

// Build a different branching channel for each discharge. The narrow hot
// core and wider corona are drawn in linear space, including in reflections.
const width=384,height=512;
function channel(data,seed){
  const rand=()=>hash(seed++);
  data.fill(0);
  function stroke(x,y,endX,endY,radius,power){
    const steps=Math.max(1,Math.ceil(Math.hypot(endX-x,endY-y)));
    for(let i=0;i<=steps;i++){
      const a=i/steps,u=x+a*(endX-x),v=y+a*(endY-y);
      for(let j=Math.max(0,Math.floor(v)-5);j<=Math.min(height-1,v+5);j++)
        for(let l=Math.max(0,Math.floor(u)-5);l<=Math.min(width-1,u+5);l++){
          const d=(j-v)**2+(l-u)**2;
          const glow=power*(.92*Math.exp(-d/(radius*radius))+.08*Math.exp(-d*.13));
          const k=j*width+l;
          data[k]=Math.max(data[k],Math.min(255,255*glow));
        }
    }
  }
  function fork(x,y,length,heading,depth){
    const steps=Math.ceil(length/5);
    for(let i=0;i<steps;i++){
      const t=i/steps;
      const dx=heading+2.35*(rand()-.5)+(depth?0:(width*.50-x)*.008);
      const nextX=x+dx*4.5,nextY=y-5;
      const power=depth===0?1:(.49/depth)*(1-t);
      stroke(x,y,nextX,nextY,depth?.68:1.75,power);
      if(depth<2&&rand()<(depth?.054:.13)){
        const sign=rand()>.5?1:-1;
        fork(x,y,(.08+.22*rand())*length,sign*(.39+rand()),depth+1);
      }
      x=nextX;y=nextY;
    }
  }
  fork(width*(.39+.22*rand()),height,height,0,0);
}

export class Weather{
  constructor(){
    this.flash=this.thunder=this.start=0;
    this.power=0;
    this.direction=new T.Vector3();
    this.bolt=new T.DataTexture(new Uint8Array(width*height),width,height,T.RedFormat);
    this.bolt.magFilter=T.LinearFilter;
    this.bolt.minFilter=T.LinearMipmapLinearFilter;this.bolt.generateMipmaps=true;
    this.bolt.needsUpdate=true;
    this.uniforms={rainRate:{value:0},overcast:{value:0},flash:{value:0},
      strike:{value:this.direction},boltMap:{value:this.bolt}};
  }
  set(env,time){
    if(!this.power&&env.lightning>0)this.start=time;
    this.power=env.lightning??0;
    this.seed=env.seed??18;
    const rain=this.uniforms.rainRate.value=env.xray?0:(env.rain??0)/100;
    const shelf=!env.clear&&env.cloud==='shelf'?.86*T.MathUtils.smoothstep(env.cloudCover??1,0,.7):0;
    const wet=1-Math.exp(-4.6*Math.pow(rain,.68)-.67*this.power);
    this.uniforms.overcast.value=env.xray?0:Math.max(shelf,wet);
  }
  reset(){this.start=0;this.flash=this.thunder=this.uniforms.flash.value=0}
  update(time,inspect=false){
    this.flash=this.thunder=0;
    if(time<this.start)this.start=time;
    if(this.power>0){
      const t=time-this.start-1.25;
      const span=7+32*(1-this.power)**2;
      // Evaluate the present and previous cells of a seeded timeline.
      // Thunder from a distant strike can arrive after the next discharge.
      const last=Math.floor(t/span);
      for(let j=Math.max(0,last-3);j<=last;j++){
        const key=Math.imul(j+1,87911)^this.seed;
        const age=t-j*span-(j?.44*span*hash(key):0);
        const metres=1050+hash(key+8)*2700;
        const energy=(.54+.46*hash(key+4))*(.60+.40*this.power);
        if(age>=0&&age<.55){
          const az=j?-2.08+(hash(key+2)-.5)*5.5:-2.42;
          this.direction.set(Math.sin(az),Math.min(.64,620/metres),Math.cos(az));
          if(this.key!==key){
            this.key=key;
            channel(this.bolt.image.data,key);
            this.bolt.needsUpdate=true;
          }
          // One short pulse per strike. The glow persists after the channel.
          this.flash=energy*Math.exp(-5.4*age)*(1-T.MathUtils.smoothstep(age,.28,.55));
        }
        const delay=metres/343;
        const arrival=age-delay;
        if(arrival>=0&&arrival<7){
          const rumble=.76+.18*Math.cos(5*arrival)+.06*Math.cos(13*arrival);
          this.thunder=Math.max(this.thunder,energy*rumble*Math.exp(-.59*arrival)*Math.sqrt(1050/metres));
        }
      }
    }
    this.uniforms.flash.value=inspect?0:this.flash;
  }
  dispose(){this.bolt.dispose()}
}

export const weatherSky=/* glsl */`
uniform float rainRate,overcast,flash;
uniform sampler2D boltMap;
uniform vec3 strike;
vec3 weatherLight(vec3 sky,vec3 ray,float lod){
  if(overcast>.001){
    // Low stratus and scud below the Cloud Lab formations. Wind skews
    // the layer, with a shallower slant through the far rain curtains.
    vec2 p=ray.xz/(.095+max(ray.y,0.))*.075-windDir*time*wind*.000081;
    vec2 banks=textureLod(foamMap,p,lod+1.).rb;
    vec2 scud=textureLod(foamMap,p*2.82+.081*banks,lod+.45).rb;
    float billows=dot(vec4(banks,scud),vec4(.42,.27,.20,.11));
    float grey=smoothstep(.25,.78,billows);
    vec3 base=mix(vec3(.006,.010,.025),vec3(.19,.254,.34),day);
    base=mix(base,vec3(.165,.124,.13),.37*dusk);
    vec3 layer=base*(.26+1.22*grey+.42*exp(-max(0.,ray.y)*11.));
    // Keep the 3D shelf visible through gaps in the lower rain curtain.
    float veil=eagleDome&&hasClouds&&!clearSky?.22+.78*exp(-max(0.,ray.y)*24.):1.;
    float density=veil*clamp(overcast*(1.05+.19*(.48-grey)),0.,1.);
    sky=mix(sky,layer,density);
  }
  if(flash>.001){
    vec2 axis=vec2(-strike.z,strike.x);
    float toward=dot(strike.xz,ray.xz);
    vec2 uv=vec2(dot(ray.xz,axis)/.75,ray.y)/(strike.y*max(.001,toward));
    uv.x+=.5;
    float core=0.;
    if(toward>.5&&min(uv.x,uv.y)>=0.&&max(uv.x,uv.y)<=1.){
      core=textureLod(boltMap,uv,lod).r*(1.-smoothstep(.59,1.,uv.y));
    }
    float halo=pow(max(0.,dot(normalize(vec3(strike.x,.62*strike.y,strike.z)),ray)),22.);
    sky+=vec3(.64,.77,1.)*flash*(.38+2.22*halo+52.*core*flash);
  }
  return sky;
}
`;

// Concentric gravity-capillary packets at staggered impacts. The analytic
// radial derivative tilts the normal of the moving sea, without extra mesh.
export const rainWater=/* glsl */`
vec3 dropRing(vec2 uv,float salt,float pixel){
  vec3 p=fract(vec3(floor(uv),salt)*vec3(.1031,.11369,.13787));
  p+=dot(p,p.yzx+19.19);
  vec3 seed=fract((p.xxy+p.yzz)*p.zyx);
  float clock=time*(1.62+.58*seed.x)+seed.y;
  float elapsed=fract(clock);
  float occurrence=fract(seed.z+floor(clock)*.61803);
  if(occurrence>sqrt(rainRate))return vec3(0.);
  vec2 q=fract(uv)-.5-.22*(seed.xy-.5);
  float d=length(q);
  float r=d-.345*elapsed;
  float strength=(.36+.63*seed.y)*exp(-2020.*r*r)*(1.-elapsed)*(1.-smoothstep(.323,.39,d));
  float slope=strength*sin(117.*r)*.21;
  float crown=(1.-smoothstep(.0,.075,d))*(1.-smoothstep(.01,.20,elapsed));
  return vec3(q*(slope/max(d,.0001)),.26*strength+crown*1.35)*(1.-smoothstep(.011,.096,pixel));
}
`;
