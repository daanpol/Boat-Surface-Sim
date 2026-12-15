// Restore the actual swell slope lost when the geometry is low-pass
// filtered. A separate directional tail represents groups of wind waves
// across the middle distance. Filter each phase over the pixel, rather
// than smearing a texture along the horizon.
export const windGroups=[
  [7.6, 12,.025,1.8], [9.5,-47,.022,2.1], [12.4, 33,.031,5.9],
  [16.2,-19,.032,.24],[19.1, 64,.021,1.3],[23.8,-41,.026,3.8],
  [29.3,  2,.026,2.8],[36.7, 37,.023,4.7],[47.1,-28,.019,.78],
  [61.1, 56,.017,1.6],[83.3,-13,.015,2.9],[109.,-64,.013,.88]
].map(([L,angle,amplitude,phase])=>{
  const k=2*Math.PI/L,a=angle*Math.PI/180;
  return {x:k*Math.cos(a),y:k*Math.sin(a),omega:Math.sqrt(9.80665*k),amplitude,phase};
});
const groupTerms=windGroups.map(({x,y,omega,amplitude,phase})=>
  'windBand(w,uv,dx,dy,vec2('+x.toFixed(7)+','+y.toFixed(7)+'),'+omega.toFixed(7)+','+amplitude.toFixed(7)+','+phase.toFixed(7)+');').join('\n');
// Two continuous shears change the sampling phase over distances much
// larger than an FFT patch. Each shear preserves area and limits local
// stretch to 20%. Work in wind-aligned material metres so there are no
// tile seams, camera-relative shifts or independently scrolling layers.
// Return the two derivatives for transforming normal-map slopes.
export const spectralDomain=String.raw`
vec4 windDomain(vec2 p){
  vec2 a=p.y*vec2(.0333,.1094)+vec2(.638,2.18);
  p.x+=dot(sin(a),vec2(3.65,.69));
  vec2 b=p.x*vec2(.0419,.1312)+vec2(.422,4.8);
  p.y+=dot(sin(b),vec2(2.92,.58));
  return vec4(p,dot(cos(a),vec2(3.65*.0333,.69*.1094)),
                dot(cos(b),vec2(2.92*.0419,.58*.1312)));
}
// Chain rule for windDomain's two shears. Reconstruct physical slopes
// in the original wind basis before combining them with the longer seas.
vec2 windGradient(vec2 grad,vec2 shear){
  grad.x+=grad.y*shear.y;
  grad.y+=grad.x*shear.x;
  return grad;
}`;

export const distantSurface=harmonics=>String.raw`
uniform float waveReach, chop;
uniform vec4 harmonics[${harmonics}],hostRect;
uniform vec2 orbital[${harmonics}];
uniform int waveCount;
varying vec4 resolvedSwell;
varying float swellGain;
float resolvePhase(vec2 k,vec2 dx,vec2 dy) {
  vec2 rad=abs(vec2(dot(k,dx),dot(k,dy)));
  return 1.-smoothstep(.72,3.06,max(rad.x,rad.y));
}
void windBand(inout vec3 w,vec2 uv,vec2 dx,vec2 dy,vec2 k,float rate,float a,float offset) {
  float t=dot(k,uv)-time*rate+offset;
  float weight=resolvePhase(k,dx,dy)*a;
  // Bound harmonics concentrate energy near the lip and broaden the
  // trough. Attenuate the second harmonic before it becomes subpixel.
  float c=cos(t),s=sin(t);
  float steep=(.07+.16*choppiness)*resolvePhase(2.*k,dx,dy);
  w+=weight*vec3(-s*(1.+4.*steep*c)*normalize(k),c+steep*(2.*c*c-1.));
}
vec3 windSea(vec2 uv,vec2 dx,vec2 dy) {
  vec3 w=vec3(0.);
  ${groupTerms}
  return w;
}
vec4 resolveSwell(vec2 uv,vec2 dx,vec2 dy){
  vec2 grad=vec2(0.);
  vec3 jac=vec3(1.,0.,1.);
  float eta=0.;
  for(int i=0;i<${harmonics};i++){
    if(i>=waveCount)break;
    vec4 k=harmonics[i];
    float theta=dot(uv,k.xy)+k.w;
    float a=k.z*resolvePhase(k.xy,dx,dy);
    float h=a*cos(theta);
    eta+=h;
    grad-=k.xy*(a*sin(theta));
    vec2 d=normalize(k.xy);
    jac-=chop*orbital[i].x*h*vec3(k.x*d.x,k.x*d.y,k.y*d.y);
  }
  float J=max(.08,jac.x*jac.z-jac.y*jac.y);
  grad=mat2(jac.z,-jac.y,-jac.y,jac.x)*grad/J;
  return vec4(grad,1.-J,eta)*swellGain;
}
// Large-scale variation in open-water scattering. The bottom has its
// own stationary height field, separate from the wind-driven spectrum.
vec3 waterColumnColor(vec3 incoming,vec3 refr,float pixelSize){
  vec2 uv=world.xz+refr.xz*3.2;
  vec2 broad=textureLod(foamMap,uv*.00143+vec2(.1,.73),max(0.,log2(pixelSize*.77))).rb;
  float tone=smoothstep(.22,.85,.67*broad.r+.33*broad.g);
  return incoming*mix(vec3(.79,.66,.85),vec3(1.,1.22,1.06),tone);
}
`;
