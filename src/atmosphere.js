import {DataTexture,DataUtils,HalfFloatType,LinearFilter,MathUtils,RGBAFormat,Vector3} from 'three';

// Sea-level single scattering on a spherical Earth. Distances are km.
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
const H=48,S=160,Y=40,X=20,N=28;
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
      for(let s=0;s<N;s++){
        const ds=end*(2*s+1)/(N*N),t=end*(s*s+s+.5)/(N*N);
        const h=altitude(R,v,t),r=R+h,m=horizon(r);
        const dsR=ds*exp(-h/8),dsM=ds*exp(-h/1.2)*haze,dsO=ds*ozoneLayer(h);
        const fy=min(H-1.00001,(H-1)*sqrt(h*.01)),row=Math.floor(fy);
        const a=(R+t*v)*mu/r,b=t*w*sh/r;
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
// The small isotropic component approximates higher-order scattering.
export const skyGLSL=/* glsl */`
uniform sampler2D skyRadiance;
uniform vec3 solarBeam;
vec3 skyColor(vec3 ray) {
  float y=clamp(ray.y,0.,1.);
  float cosAz=dot(ray.xz,sun.xz)/max(.0001,length(ray.xz)*length(sun.xz));
  vec2 uv=vec2(.5+.475*clamp(cosAz,-1.,1.),(.5+39.*sqrt(y))/80.);
  vec3 rayleigh=textureLod(skyRadiance,uv,0.).rgb;
  vec3 mie=textureLod(skyRadiance,uv+vec2(0.,.5),0.).rgb;
  float mu=clamp(dot(ray,sun),-1.,1.);
  float molecular=.0596831*(1.+mu*mu);
  const float g=.80;
  float phase=.07957747*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5);
  vec3 radiance=12.*(rayleigh*(molecular+.012)+mie*(phase+.012));
  vec3 twilight=vec3(.029,.042,.080)*exp(-4.*y)*smoothstep(-.19,.015,sun.y);
  vec3 dark=mix(vec3(.015,.028,.058),vec3(.001,.003,.012),1.-exp(-5.*y));
  vec3 balance=mix(vec3(1.09,.98,1.),vec3(.66,.93,1.32),smoothstep(.06,.39,sun.y));
  return radiance*balance+twilight+dark*night;
}
`;
