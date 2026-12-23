import {DataTexture,DataUtils,HalfFloatType,LinearFilter,MathUtils,RGBAFormat,Vector3} from 'three';

// Marine atmosphere on a spherical Earth. Distances are km.
// RGB extinction coefficients and density profiles follow Hillaire (2020),
// doi:10.1111/cgf.14050. Solar and display gains are calibrated for KEEL.
const R=6360,top=R+100;
const beta=[.005802,.013558,.033100],ozone=[.000650,.001881,.000085];
const aerosol=.003996,extinction=.00444;
const {clamp,smoothstep}=MathUtils;
const {exp,sqrt,max,min}=Math;
const toHalf=DataUtils.toHalfFloat;
const limit=(r,mu)=>sqrt(r*r*(mu*mu-1)+top*top)-r*mu;
const horizon=r=>-sqrt(max(0,1-R*R/(r*r)));
const altitude=(r,mu,t)=>max(0,sqrt(r*r+t*(t+2*r*mu))-R);
const ozoneLayer=h=>max(0,1-Math.abs(h-25)/15);

// Integrate density on the segment from a point to the top of the atmosphere.
// Finer spacing near the ground resolves the 1.2 km aerosol scale height.
export function columns(height,mu,out=[0,0,0],steps=64){
  const r=R+height,d=limit(r,mu);
  if(mu<horizon(r))return out.fill(Infinity);
  let ray=0,mie=0,oz=0;
  for(let i=0;i<steps;i++){
    const ds=d*(2*i+1)/(steps*steps);
    const h=altitude(r,mu,d*(i*i+i+.5)/(steps*steps));
    ray+=ds*exp(-h/8);mie+=ds*exp(-h/1.2);oz+=ds*ozoneLayer(h);
  }
  out[0]=ray;out[1]=mie;out[2]=oz;
  return out;
}

export function solarTransmission(mu,haze=1,out=new Vector3()){
  if(mu<=-.0047)return out.setScalar(0);
  const c=columns(0,max(0,mu));
  const disk=smoothstep(mu,-.0047,.0047);
  for(let i=0;i<3;i++)out.setComponent(i,disk*exp(-c[0]*beta[i]-c[1]*extinction*haze-c[2]*ozone[i]));
  return out;
}

// Sun paths are indexed by altitude and angle above the local tangent.
// Squared coordinates concentrate samples in the lower air and near sunset.
const H=48,S=160,Y=40,X=20,N=36;
let lut;
function paths(){
  const table=new Float32Array(S*H*3),c=[];
  for(let j=0,k=0;j<H;j++){
    const h=100*(j/(H-1))**2,m=horizon(R+h);
    for(let i=0;i<S;i++){
      columns(h,m+(1-m)*(i/(S-1))**2,c,40);
      for(let b=0;b<3;b++)table[k++]=c[b];
    }
  }
  return table;
}
function lookup(table,i,fx,fy){
  const j=i+S*3;
  const a=table[i]+fx*(table[i+3]-table[i]);
  return a+fy*(table[j]+fx*(table[j+3]-table[j])-a);
}

// Integrate each elevation row once for all relative azimuths. Keep the
// phase functions out of the texture to resolve a narrow forward lobe even
// in a small table. Neither orbit nor the hull position invalidates it.
export class SkyRadiance{
  constructor(){
    this.data=new Uint16Array(X*Y*2*4);
    this.texture=new DataTexture(this.data,X,Y*2,RGBAFormat,HalfFloatType);
    this.texture.name='Molecular and aerosol scattering';
    this.texture.minFilter=this.texture.magFilter=LinearFilter;
    this.sunlight=new Vector3();
    this.sum=new Float64Array(6*X);
  }
  update(mu,haze){
    if(this.last===mu&&this.haze===haze)return;
    this.last=mu;this.haze=haze;
    const table=lut??=paths(),sum=this.sum,sh=sqrt(max(0,1-mu*mu));
    for(let y=0;y<Y;y++){
      const v=(y/(Y-1))**2,w=sqrt(1-v*v),end=limit(R,v);
      sum.fill(0);
      let viewR=0,viewM=0,viewO=0;
      let diffuse=0;
      for(let s=0;s<N;s++){
        const ds=end*(2*s+1)/(N*N),t=end*(s*s+s+.5)/(N*N);
        const h=altitude(R,v,t),r=R+h,m=horizon(r);
        const dsR=ds*exp(-h/8),dsM=ds*exp(-h/1.2)*haze,dsO=ds*ozoneLayer(h);
        const fy=min(H-1.00001,(H-1)*sqrt(h*.01)),row=Math.floor(fy);
        const a=(R+t*v)*mu/r,b=t*w*sh/r;
        // Approximate a second, diffuse sky bounce. The illuminated upper
        // atmosphere still lights lower, shadowed air during civil twilight.
        // Store it separately from the two directional scattering terms.
        const skyFill=smoothstep(a-m,-.135,.045)*(.11+.26*exp(-h/8));
        diffuse+=skyFill*(dsR*beta[1]+dsM*aerosol)*exp(-viewR*beta[1]-viewM*extinction);
        for(let x=0;x<X;x++){
          const local=a+b*(2*x/(X-1)-1);
          if(local<=m-.0047)continue; // Earth shadow.
          const disk=smoothstep(local-m,-.0047,.0047);
          const fx=min(S-1.00001,(S-1)*sqrt(max(0,(local-m)/(1-m))));
          const col=Math.floor(fx),i=3*(S*row+col),u=fx-col,f=fy-row;
          const ray=viewR+.5*dsR+lookup(table,i,u,f);
          const mie=viewM+.5*dsM+haze*lookup(table,i+1,u,f);
          const oz=viewO+.5*dsO+lookup(table,i+2,u,f);
          for(let k=0;k<3;k++){
            const light=disk*exp(-beta[k]*ray-extinction*mie-ozone[k]*oz);
            sum[x*6+k]+=light*dsR*beta[k];
            sum[x*6+k+3]+=light*dsM*aerosol;
          }
        }
        viewR+=dsR;viewM+=dsM;viewO+=dsO;
      }
      for(let x=0;x<X;x++){
        const i=(y*X+x)*4;
        this.data[i+3]=toHalf(diffuse);
        for(let k=0;k<3;k++){
          this.data[i+k]=toHalf(sum[x*6+k]);
          this.data[i+X*Y*4+k]=toHalf(sum[x*6+3+k]);
        }
      }
    }
    this.texture.needsUpdate=true;
  }
  dispose(){this.texture.dispose()}
}

// Sea-level sky as seen by the camera, specular reflection or Snell window.
export const skyGLSL=/* glsl */`
uniform sampler2D skyRadiance;
uniform vec3 solarBeam;
vec3 skyColor(vec3 ray) {
  float y=clamp(ray.y,0.,1.);
  float cosAz=dot(ray.xz,sun.xz)/max(.0001,length(ray.xz)*length(sun.xz));
  vec2 uv=vec2(.5+.475*clamp(cosAz,-1.,1.),(.5+39.*sqrt(y))/80.);
  vec4 column=textureLod(skyRadiance,uv,0.);
  vec3 mie=textureLod(skyRadiance,uv+vec2(0.,.5),0.).rgb;
  float mu=clamp(dot(ray,sun),-1.,1.);
  float molecular=.0596831*(1.+mu*mu);
  // Two aerosol sizes produce a broad maritime aureole and a tighter halo.
  float phase=.07957747*(.906*.4671/pow(1.5329-1.46*mu,1.5)
                        +.094*.0975/pow(1.9025-1.90*mu,1.5));
  float noon=smoothstep(.015,.39,sun.y);
  // High up the sky stays blue until the sun touches the horizon: that light
  // has been scattered more than once.
  float high=smoothstep(.06,.62,y)*smoothstep(-.02,.09,sun.y);
  vec3 white=mix(mix(vec3(1.25,1.04,1.15),vec3(.66,.86,1.34),high),vec3(.484,.786,1.21),noon);
  vec3 scatter=column.rgb*molecular+mie*phase;
  vec3 horizon=mix(vec3(.46,.312,.40),vec3(.40,.66,1.04),max(noon,.72*high));
  vec3 bounce=column.a*horizon*(.25+.27*noon);
  float afterglow=smoothstep(-.18,-.045,sun.y)*(1.-smoothstep(-.015,.145,sun.y));
  vec3 twilight=vec3(.034,.068,.181)*exp(-2.8*y);
  twilight+=vec3(.38,.083,.045)*exp(-11.*y)*pow(max(0.,mu),4.);
  float moon=max(0.,dot(ray,keyDir));
  vec3 dark=mix(vec3(.0012,.0027,.010),vec3(.014,.025,.059),exp(-7.*y));
  dark+=vec3(.015,.026,.057)*pow(moon,14.);
  return 8.6*scatter*white+bounce+twilight*afterglow+dark*night;
}
`;

// Air between two points of the picture, for every pass that shows something
// at a distance. Two media: the clean atmosphere of the sky above, with the
// same coefficients per metre, and the marine boundary layer (sea fog and
// salt haze) that sits on the water. What a distant ridge loses to the clean
// air it gains in the colour of the sky behind it, so the last ridge melts
// into the horizon by itself.
//
// airMedium: fog at sea level (1/m), its scale height (m), haze at sea level
// (1/m), haze setting of the sky. airSun: irradiance of the sun at normal
// incidence, airSky: of the sky on a level surface, airBody: radiance that
// leaves deep water, airFill: mean radiance around a point in the air, airFog:
// the glow of thick fog from within.
export const airUniforms=/* glsl */`
#ifndef KEEL_AIR
#define KEEL_AIR
uniform vec4 airMedium;
uniform float airHeight; // scale height of the haze (m), 370 at sea
uniform vec3 airSun,airSky,airBody,airFill,airFog;
#endif
`;
export const airGLSL=airUniforms+/* glsl */`
// Mean density over a straight path between two heights.
float airLayer(float h0,float h1,float scale){
  float a=max(h0,0.)/scale,b=max(h1,0.)/scale,d=b-a;
  return abs(d)<.001?exp(-.5*(a+b)):(exp(-a)-exp(-b))/d;
}
// Metres of sea-level air to space in a direction, over a round earth.
float airColumn(float up,float scale){
  return 2.*scale/(up+sqrt(up*up+2.5465*scale/6360000.));
}
vec3 cleanDepth(float h0,float h1,float metres){
  // The chord of a round earth dips below both ends.
  float dip=metres*metres*1.31e-8;
  return metres*(vec3(5.802e-6,13.558e-6,33.1e-6)*airLayer(h0+dip,h1+dip,8000.)
    +4.44e-6*airMedium.w*airLayer(h0+dip,h1+dip,1200.));
}
vec3 cleanTotal(float up){
  return vec3(5.802e-6,13.558e-6,33.1e-6)*airColumn(max(up,0.),8000.)+4.44e-6*airMedium.w*airColumn(max(up,0.),1200.);
}
float hazePhase(float mu){
  return .07957747*(.906*.4671/pow(1.5329-1.46*mu,1.5)+.094*.0975/pow(1.9025-1.90*mu,1.5));
}
// Light scattered towards the eye per unit of optical depth.
vec3 hazeSource(float mu,float lit){return .94*(airFill+airSun*(lit*hazePhase(mu)));}
vec3 fogSource(float mu,float lit){return airFog*(.45+.55*lit)+airSun*(lit*.32*hazePhase(mu));}
`;

// The closed form for reflections and translucent layers, without shafts and
// drifting banks. Needs skyGLSL, airGLSL and the uniforms `sun` and
// `overcast`.
// Colour that the clean air tends to in a direction. Under a closed layer the
// air is lit by the grey of the clouds, not by the blue above them.
export const airAheadGLSL=/* glsl */`
#ifndef KEEL_AIR_AHEAD
#define KEEL_AIR_AHEAD
vec3 airAhead(vec3 dir){
  vec3 sky=skyColor(vec3(dir.x,max(dir.y,.0015),dir.z));
  return mix(sky,airSky*.30,min(1.,1.1*overcast))/(1.-exp(-cleanTotal(dir.y)));
}
#endif
`;
export const airlightGLSL=airAheadGLSL+/* glsl */`
vec3 airlight(vec3 colour,vec3 from,vec3 to){
  vec3 path=to-from;
  float metres=length(path);
  vec3 dir=path/max(metres,1.e-4);
  float mu=clamp(dot(dir,sun),-1.,1.);
  vec3 clean=exp(-cleanDepth(from.y,to.y,metres));
  vec3 sky=airAhead(dir);
  float fog=airMedium.x*airLayer(from.y,to.y,airMedium.y),haze=airMedium.z*airLayer(from.y,to.y,airHeight);
  float t=exp(-(fog+haze)*metres);
  vec3 source=(fog*fogSource(mu,1.)+haze*hazeSource(mu,1.))/max(1.e-9,fog+haze);
  return colour*clean*t+sky*(1.-clean)*mix(t,1.,.5)+source*(1.-t);
}
`;
