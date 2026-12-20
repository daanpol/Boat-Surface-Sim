// CDMX Eagle, insolation.wgsl (nim442, MIT). Tabulate the incident
// radiance above the marine layer in half-angle / elevation coordinates.
uniform vec3 sun;
uniform float aerosol;
varying vec2 vUV;
const float earth=6371.;
const vec3 rayCoeff=vec3(.00581,.01356,.03314);
const vec3 hazeCoeff=vec3(.0098,.01091,.01266);
const vec3 ozoneCoeff=vec3(.000659,.001713,.000091);
float chord(float r,float up){
  float top=earth+89.,b=r*up,v=(top-r)*(top+r);
  return v/(sqrt(b*b+v)+b);
}
float altitude(float r,float up,float s){
  float v=s*(s+2.*r*up);
  return r-earth+v/(r+sqrt(r*r+v));
}
vec3 gases(float h){
  return vec3(exp(-h/7.98),aerosol*exp(-h/1.51),max(0.,1.-abs(h-24.)/16.));
}
vec3 opticalDepth(vec3 m){
  return m.x*rayCoeff+m.y*hazeCoeff+m.z*ozoneCoeff;
}
vec3 directSun(float h,float angle){
  float r=earth+h,t=chord(r,angle);
  vec3 mass=vec3(0.);
  for(int i=0;i<10;i++){
    float u=(float(i)+.5)/10.;
    mass+=gases(altitude(r,angle,t*u*u))*u;
  }
  return exp(-opticalDepth(mass*(2.*t/10.)));
}
float scatter(float c,float g){
  float k=1.+g*g-2.*g*c;
  return .07957747*(1.-g*g)/(k*sqrt(k));
}
void main(){
  float up=vUV.y*vUV.y,mu=1.-2.*vUV.x*vUV.x;
  float r=earth+.34,limit=chord(r,up);
  float isotropic=.0596831*(1.+mu*mu);
  float forward=.924*scatter(mu,.747)+.076*scatter(mu,.947);
  vec3 solar=mix(20.,27.2,smoothstep(.151,.766,sun.y))*vec3(1.048,1.009,.998);
  vec3 answer=vec3(0.),transmission=vec3(1.);
  for(int i=0;i<32;i++){
    float u=(float(i)+.5)/32.,s=limit*u*u,ds=2.*limit*u/32.;
    float h=altitude(r,up,s);
    vec3 beam=directSun(h,max(.056,(r*sun.y+s*mu)/(earth+h)));
    vec3 gas=gases(h),tau=opticalDepth(gas),atten=exp(-tau*ds);
    vec3 source=rayCoeff*gas.x*isotropic+hazeCoeff*(.902*gas.y*forward);
    vec3 ambient=vec3(.019,.026,.046)*(1.-exp(-gas.x*2.91))*(.51+.63*sun.y);
    vec3 diffuse=(gas.x*rayCoeff+gas.y*hazeCoeff)*ambient;
    answer+=transmission*(1.-atten)*(beam*source+diffuse)/max(vec3(1e-8),tau);
    transmission*=atten;
  }
  vec3 value=answer*solar;
  gl_FragColor=vec4(value/(1.+value),1.);
}
