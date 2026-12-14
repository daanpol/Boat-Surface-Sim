// Short gravity/capillary waves in material coordinates. These are slope
// amplitudes, not height displacements. Each group fits four shader lanes.
// Wavelength in metres, direction off the wind in degrees, slope, phase.
export const wavelets=[
  [1.32,  18,.043,2.14], [1.07,-31,.041,4.78], [.866,  4,.052,.13], [.703, 49,.036,2.82],
  [.534, -12,.045,4.83], [.426, 36,.041,1.26], [.331,-50,.036,5.08], [.267,  7,.040,3.54],
  [.206,  57,.033, .52], [.161,-20,.037,5.82], [.129, 22,.031,3.56], [.107,-72,.026,1.45],
  [.083, -36,.026,3.14], [.062, 46,.020,4.22], [.043, -6,.021,1.51], [.029, 64,.014,5.13]
].map(([length,angle,slope,phase])=>{
  const k=2*Math.PI/length,t=angle*Math.PI/180;
  const x=Math.cos(t),y=Math.sin(t);
  return {x,y,k,kx:k*x,ky:k*y,slope,phase,omega:Math.sqrt(9.80665*k+.073/1025*k**3)};
});

// Bake only constants into the fragment shader. Evaluate wave phase on the
// GPU, filtering along the projected direction BEFORE sampling the slope.
// At grazing angles crosswind detail can remain even when downwind facets
// subtend less than two pixels. The residual variance widens sun highlights.
function packet(i){
  const list=wavelets.slice(i,i+4);
  const vec=key=>'vec4('+list.map(w=>w[key].toFixed(7)).join(',')+')';
  return `
    {
      vec4 kx=${vec('kx')},ky=${vec('ky')};
      vec4 phase=kx*q.x+ky*q.y+${vec('phase')}-time*${vec('omega')};
      vec4 span=max(abs(kx*dx.x+ky*dx.y),abs(kx*dy.x+ky*dy.y));
      vec4 visible=1.-smoothstep(vec4(.58),vec4(2.90),span);
      vec4 amp=${vec('slope')};
      vec4 slope=cos(phase)*amp*visible;
      sum.xy+=vec2(dot(slope,${vec('x')}),dot(slope,${vec('y')}));
      sum.z+=dot(sin(phase),amp*visible);
      sum.w+=dot(amp*amp,1.-visible*visible);
    }`;
}

export const waveletShader=/* glsl */`
uniform float microGain;
vec4 surfaceWavelets(vec2 q,vec2 dx,vec2 dy,float footprint){
  vec4 sum=vec4(0.);
  ${packet(0)}
  ${packet(4)}
  if(footprint<.28){
    ${packet(8)}
    if(footprint<.12){
      ${packet(12)}
    }else sum.w+=.00171;
  }else sum.w+=.00581;
  return sum;
}
`;
