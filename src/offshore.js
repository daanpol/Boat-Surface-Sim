// Display swell for low viewing angles. Each wavelength replaces the
// smaller ones as the projected size of the grid grows. Phase is anchored
// in world metres. Moving the view changes only the continuous envelopes.
const bands=[
  // wavelength (m), bearing offset (deg), initial phase (rad)
  [43,27,2.4],[57,-44,5.6],[72,65,.4],[93,-15,3.8],[119,-62,1.3],
  [153,36,5.3],[198,-32,.7],[256,57,3.6],[331,-55,2.2],[429,22,4.1],
  [557,-66,1.7],[725,49,5.9],[941,-12,1.2]
];
const terms=bands.map(([length,degrees,phase])=>{
  const k=2*Math.PI/length,a=degrees*Math.PI/180;
  const args=[k*Math.cos(a),k*Math.sin(a),Math.sqrt(9.80665*k),phase];
  return 'offshoreBand(w,uv,range,pitch,'+length+'.0,vec4('+args.map(n=>n.toFixed(9)).join(',')+'));';
}).join('\n  ');

export const offshoreGLSL=/* glsl */`
uniform float time,waveReach,waveHeight;
uniform vec3 cloudEye;
uniform vec2 swellDir;
// x is visual elevation, y is the open-water depth transition, both in metres.
varying vec2 offshoreData;
void offshoreBand(inout vec4 w,vec2 uv,float range,float pitch,float L,vec4 k){
  float span=6.2831853*pitch/L;
  float weight=smoothstep(1.2,4.55,range/L)*(1.-smoothstep(.72,2.55,span));
  if(weight<=0.)return;
  float t=dot(uv,k.xy)-time*k.z+k.w;
  // Give shorter groups more of the energy so the skyline has
  // separate crests, even from a low camera on a very broad swell.
  float amp=.009*L*(1.+.50*smoothstep(65.,170.,L))*(1.-.77*smoothstep(194.,690.,L));
  vec2 h=(weight*amp)*crestProfile(cos(t),sin(t),span);
  w+=vec4(-k.xy*h.y,h.x,k.z*h.y);
}
void offshore(vec2 p,float pitch,float depth,inout float eta,inout vec2 slope,inout float speed){
  float range=min(length(p-hullZone.xy),length(p-cloudEye.xz));
  float start=max(42.,hullZone.w);
  if(range<=start || range>=4100. || depth<=.5)return;
  vec2 across=vec2(-swellDir.y,swellDir.x);
  vec2 uv=vec2(dot(p,swellDir),dot(p,across));
  vec4 w=vec4(0.);
  ${terms}
  // Keep the visual exaggeration out of the survey area. Fade it into
  // the existing sky blend, and limit displacement over submerged banks.
  float fade=smoothstep(start,start+99.,range)*(1.-smoothstep(1620.,4100.,range));
  float energy=.575+.32*smoothstep(.1,2.,waveHeight)+.18*smoothstep(2.,5.,waveHeight);
  w*=fade*smoothstep(0.,.1,waveHeight)*energy*waveReach*(1.18-.18*waveReach);
  if(shallows>0. && depth<60.){
    w*=smoothstep(.5,4.,depth);
    float cap=.28*depth;
    float h=tanh(w.z/cap);
    float shoal=1.-smoothstep(20.,60.,depth);
    float elevation=mix(w.z,cap*h,shoal);
    w*=1.-shoal*h*h;
    w.z=elevation;
  }
  offshoreData.x=w.z;
  eta+=w.z;
  slope+=swellDir*w.x+across*w.y;
  speed+=w.w;
}
`;
