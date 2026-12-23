// Approximated transmittance for the short ray from the eye to a droplet.
// Use the extinction and scale heights of the atmospheric pass, evaluated
// at the midpoint. The composited background already contains airlight.
// A negative fog coefficient selects the reflection-only mesh pass.
export const sprayAirGLSL=/* glsl */`
uniform vec3 sprayAir;
float sprayTransmission(vec3 eye,vec3 p,float distanceToEye){
  float height=max(0.,.5*(eye.y+p.y));
  float extinction=sprayAir.x*exp(-height/sprayAir.z)+sprayAir.y*exp(-height/370.);
  return exp(-extinction*distanceToEye);
}`;

export const sprayVertexGLSL=sprayAirGLSL+/* glsl */`
varying vec3 sprayWorld;
vec4 projectSpray(vec4 p){
  sprayWorld=cameraPosition+p.xyz*mat3(viewMatrix);
  return projectionMatrix*p;
}
`;
