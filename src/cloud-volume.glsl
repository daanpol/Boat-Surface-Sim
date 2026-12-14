// Orthographic views spend the texels on the volume, not on empty sky.
// Decks extend to the horizon so those use a continuous hemisphere instead.
void main(){
  vec2 uv=(gl_FragCoord.xy+subpixel)/resolution;
  vec3 rd;
  if(blanket()){
    float angle=(uv.x-.5)*6.28318530718;
    float y=uv.y*uv.y;
    float r=sqrt(max(0.,1.-y*y));
    rd=vec3(sin(angle)*r,y,cos(angle)*r);
    eye=vec3(0.,-.65,0.);
  }else{
    float tile=floor(uv.x*3.);
    vec2 local=vec2(fract(uv.x*3.),uv.y)-.5;
    float a=tile<1.?-.24:tile<2.?1.05:3.37;
    float pitch=tile<1.?.10:tile<2.?.245:.065;
    vec3 f=vec3(sin(a),0.,cos(a));
    vec3 r=vec3(f.z,0.,-f.x);
    vec3 up=cos(pitch)*UP-sin(pitch)*f;
    rd=cos(pitch)*f+sin(pitch)*UP;
    eye=origin-rd*length(span)+local.x*span.x*r+local.y*span.y*up;
  }
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+sequence);
  float transmission;
  vec3 weights=integrate(rd,0.,jitter,vec3(0.),vec3(0.),transmission);
  vec4 old=textureLod(history,gl_FragCoord.xy/resolution,0.);
  frag=mix(vec4(weights,1.-transmission),old,blend);
}
