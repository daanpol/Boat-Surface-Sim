// The sum of the phase-locked vertical harmonics cos(t) + b cos(2t) +
// b² cos(3t) + ... has a closed form. Multiplying by sqrt(1-b²)
// preserves the variance of each component and adds no mean water level.
// Its horizontal displacement is unchanged so the original Jacobian
// still bounds folding and determines each inverse material coordinate.
export const crestGLSL=/* glsl */`
uniform float crestBias;
// Return normalised height and minus the derivative with respect to phase.
// Fade the extra harmonics before their fundamental leaves the mesh.
vec2 crestProfile(float c,float s,float phaseSpan){
  float b=crestBias*(1.-smoothstep(.38,1.34,phaseSpan));
  float power=1.-b*b;
  float inv=1./(1.+b*b-2.*b*c);
  return sqrt(power)*inv*vec2(c-b,s*power*inv);
}
`;
