import * as T from 'three';
import {depthGLSL} from './scene-depth.js';
import {tagGLSL} from './surface-tag.js';
import {sunRayGLSL} from './ray-shadows.js';

// Light on everything solid, between the solid draws and the sea: ambient
// occlusion from the depth buffer and the fine shadows of the sun.
//
// The occlusion follows Jimenez et al., "Practical realtime strategies for
// accurate indirect occlusion" (2016): horizon angles in a few slices through
// the view ray, integrated with a cosine weight. It runs at half resolution
// with a pattern that changes every frame, so the temporal resolve averages
// many slices. It dims indirect light only: the share of direct light travels
// in the alpha tag of the scene (surface-tag.js).
const vertex='varying vec2 uv0;void main(){uv0=.5+.5*position.xy;gl_Position=vec4(position.xy,0.,1.);}';

const eyeGLSL=/* glsl */`
uniform sampler2D opaqueDepth;
uniform vec4 lens; // projection scale and shift
uniform vec2 planes0;
float eyeZ(vec2 uv){return planes0.x/(nearness(textureLod(opaqueDepth,uv,0.).r)+planes0.y);}
vec3 eyeAt(vec2 uv,float z){return vec3((uv*2.-1.+lens.zw)/lens.xy,-1.)*z;}
`;

const occlusion=/* glsl */`
varying vec2 uv0;
${depthGLSL}
${eyeGLSL}
uniform sampler2D opaque;
uniform vec2 texel; // of the depth buffer
uniform float radius,turn,height;
uniform int slices,steps;
${tagGLSL}
// Of the two neighbours on an axis take the one on the same surface.
vec3 axis(vec3 p,vec2 uv,vec2 d){
  float a=eyeZ(uv+d),b=eyeZ(uv-d),a2=eyeZ(uv+2.*d),b2=eyeZ(uv-2.*d);
  float z=-p.z;
  bool forward=abs(2.*a-a2-z)<abs(2.*b-b2-z);
  return forward?eyeAt(uv+d,a)-p:p-eyeAt(uv-d,b);
}
void main(){
  float raw=nearness(textureLod(opaqueDepth,uv0,0.).r);
  gl_FragColor=vec4(1.,0.,0.,1.);
  if(raw<=0.)return;
  float z=eyeZ(uv0);
  vec3 p=eyeAt(uv0,z);
  vec3 n=normalize(cross(axis(p,uv0,vec2(texel.x,0.)),axis(p,uv0,vec2(0.,texel.y))));
  vec3 v=normalize(-p);
  float tag=textureLod(opaque,uv0,0.).a;
  // Fittings and cockpits need a metre, houses and trees a few. A crown of
  // leaves is a loose volume, not the solid wall that the depth buffer shows.
  bool boat=isHull(tag)||isCrew(tag);
  float reach=boat?radius:radius*mix(1.6,4.,smoothstep(20.,200.,z));
  float pixels=min(.22*height,reach*lens.y*.5*height/z);
  if(pixels<1.6)return;
  // Fixed noise in space, stepped by the frame.
  float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))+.38*turn));
  float shift=fract(.618034*turn+.25*float((int(gl_FragCoord.x)&1)+2*(int(gl_FragCoord.y)&1)));
  float open=0.;
  vec2 stepUV=pixels/height*vec2(lens.x/lens.y,1.);
  for(int s=0;s<slices;s++){
    float phi=(float(s)+noise)*3.14159265/float(slices);
    vec2 dir=vec2(cos(phi),sin(phi));
    vec3 along=vec3(dir,0.);
    vec3 plane=along-dot(along,v)*v,side=normalize(cross(along,v));
    vec3 projected=n-side*dot(n,side);
    float size=length(projected);
    float gamma=sign(dot(plane,projected))*acos(clamp(dot(projected,v)/max(size,1.e-4),-1.,1.));
    float low0=cos(gamma+1.5707963),low1=cos(gamma-1.5707963);
    float h0=low0,h1=low1;
    for(int k=0;k<steps;k++){
      float q=(float(k)+shift)/float(steps);
      q=max(q*q,1.4/pixels);
      vec2 d=dir*q*stepUV;
      vec2 a=uv0+d,b=uv0-d;
      vec3 da=eyeAt(a,eyeZ(a))-p,db=eyeAt(b,eyeZ(b))-p;
      float la=length(da),lb=length(db);
      // Let samples beyond the reach fade out instead of cutting off.
      float wa=clamp(2.-2.*la/reach,0.,1.),wb=clamp(2.-2.*lb/reach,0.,1.);
      h0=max(h0,mix(low0,dot(da/max(la,1.e-4),v),wa));
      h1=max(h1,mix(low1,dot(db/max(lb,1.e-4),v),wb));
    }
    float t0=acos(clamp(h0,-1.,1.)),t1=-acos(clamp(h1,-1.,1.));
    t0=gamma+clamp(t0-gamma,-1.5707963,1.5707963);
    t1=gamma+clamp(t1-gamma,-1.5707963,1.5707963);
    float arc=.25*(cos(gamma)+2.*t0*sin(gamma)-cos(2.*t0-gamma)+cos(gamma)+2.*t1*sin(gamma)-cos(2.*t1-gamma));
    open+=size*arc;
  }
  open=clamp(open/float(slices),0.,1.);
  // Fade out where the reach shrinks to a couple of pixels.
  if(!boat)open=mix(1.,open,isLeaf(tag)?.45:.72);
  gl_FragColor=vec4(mix(1.,open,smoothstep(1.6,5.,pixels)),raw,0.,1.);
}`;

// Average the pattern over 4 x 4 pixels of the same surface.
const smooth_=/* glsl */`
varying vec2 uv0;
uniform sampler2D source;
void main(){
  vec4 centre=texelFetch(source,ivec2(gl_FragCoord.xy),0);
  if(centre.g<=0.){gl_FragColor=centre;return;}
  ivec2 p=ivec2(gl_FragCoord.xy),top=textureSize(source,0)-1;
  // Allow for a slanted surface: compare with the local slope of the nearness.
  float slope=max(abs(texelFetch(source,clamp(p+ivec2(1,0),ivec2(0),top),0).g-texelFetch(source,clamp(p-ivec2(1,0),ivec2(0),top),0).g),
                  abs(texelFetch(source,clamp(p+ivec2(0,1),ivec2(0),top),0).g-texelFetch(source,clamp(p-ivec2(0,1),ivec2(0),top),0).g));
  float limit=min(.02*centre.g,.6*slope)+.004*centre.g,sum=0.,total=0.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    vec4 s=texelFetch(source,clamp(p+ivec2(i,j),ivec2(0),top),0);
    float w=(abs(i)==2?.5:1.)*(abs(j)==2?.5:1.)*(1.-smoothstep(1.,3.,abs(s.g-centre.g)/(limit*float(max(1,max(abs(i),abs(j)))))));
    sum+=w*s.r;total+=w;
  }
  gl_FragColor=vec4(total>0.?sum/total:centre.r,centre.g,0.,1.);
}`;

const composite=/* glsl */`
varying vec2 uv0;
${depthGLSL}
uniform sampler2D opaque,opaqueDepth,open;
uniform bool openOn;
uniform float strength,rays,turn;
${tagGLSL}
${sunRayGLSL}
float openness(vec2 uv,float near){
  vec2 size=vec2(textureSize(open,0)),q=uv*size-.5,base=floor(q),f=q-base;
  float sum=0.,total=0.;
  for(int i=0;i<4;i++){
    ivec2 corner=ivec2(i&1,i>>1);
    vec4 s=texelFetch(open,clamp(ivec2(base)+corner,ivec2(0),ivec2(size)-1),0);
    vec2 w=mix(1.-f,f,vec2(corner));
    float d=abs(s.g-near)/max(near,1.e-9);
    float k=(w.x*w.y+1.e-4)/(1.e-3+d);
    sum+=k*s.r;total+=k;
  }
  return sum/total;
}
void main(){
  vec4 raw=textureLod(opaque,uv0,0.);
  float stored=textureLod(opaqueDepth,uv0,0.).r,near=nearness(stored);
  float z=eyeDepth(stored);
  vec3 view=eyePoint(uv0,z);
  vec3 n=cross(dFdx(view),dFdy(view));
  if(near<=0.||raw.a<=0.)discard;
  float pixel=2.*z/(projection.y*float(textureSize(opaque,0).y));
  float area=length(n);
  n=area>1e-12&&area<20.*pixel*pixel?n/area:normalize(-view);
  float direct=directShare(raw.a),lit=1.,ambient=1.;
  if(openOn){
    float a=openness(uv0,near);
    // Light that bounces around inside the crevice comes back. A mean albedo
    // of one third keeps corners from turning black.
    a=max(a,((.34*a-.61)*a+1.27)*a);
    ambient=mix(1.,a,strength);
  }
  if(rays>0.){
    float nl=dot(sunView,n);
    if(nl>0.){
      float phase=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))+.38*turn));
      lit=1.-rays*smoothstep(0.,.12,nl)*sunBlocked(uv0,view,n,pixel,isHull(raw.a),phase);
    }
  }
  float keep=direct*lit+(1.-direct)*ambient;
  gl_FragColor=vec4(vec3(0.),keep);
}`;

const pass=(name,fragmentShader,uniforms,options={})=>new T.ShaderMaterial({name,uniforms,vertexShader:vertex,fragmentShader,
  depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,...options});

export class SolidLight{
  constructor(shadows){
    const U=value=>({value}),lens=U(new T.Vector4()),planes0=U(new T.Vector2()),opaque=U(null),opaqueDepth=U(null);
    this.lens=lens.value;this.planes=planes0.value;
    const target=name=>{
      const t=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,format:T.RGBAFormat,minFilter:T.NearestFilter,magFilter:T.NearestFilter,
        depthBuffer:false,generateMipmaps:false,colorSpace:T.LinearSRGBColorSpace});
      t.texture.name=name;return t;
    };
    this.raw=target('Horizon occlusion');this.open=target('Ambient occlusion');
    this.occlusion=pass('Horizon occlusion',occlusion,{opaque,opaqueDepth,lens,planes0,texel:U(new T.Vector2()),
      radius:U(1.1),turn:U(0),height:U(1),slices:U(2),steps:U(5)});
    this.smooth=pass('Occlusion filter',smooth_,{source:U(this.raw.texture)});
    // Scale what is there: colour times alpha of the source. The tag stays.
    this.composite=pass('Solid light',composite,{...shadows.uniforms,opaque,opaqueDepth,open:U(this.open.texture),openOn:U(false),
      strength:U(1),rays:U(0),turn:U(0)},{blending:T.CustomBlending,blendEquation:T.AddEquation,
      blendSrc:T.OneFactor,blendDst:T.SrcAlphaFactor,blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor});
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.screen=new T.Mesh(geometry,this.composite);
    this.screen.frustumCulled=false;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  }
  _draw(renderer,material,target){
    this.screen.material=material;
    renderer.setRenderTarget(target);
    renderer.render(this.screen,this.camera);
  }
  // Runs with the scene target bound, after everything solid. source holds the
  // copy of its colour and depth.
  render(renderer,camera,source,scene,{ambient,rays,turn,planes}){
    const c=this.composite.uniforms,o=this.occlusion.uniforms,p=camera.projectionMatrix.elements;
    if(!(ambient>0)&&!(rays>0))return;
    const {width,height}=source,clear=renderer.autoClear;
    this.lens.set(p[0],p[5],p[8],p[9]);this.planes.copy(planes);
    o.opaque.value=source.texture;o.opaqueDepth.value=source.depthTexture;
    c.turn.value=o.turn.value=turn;
    c.rays.value=rays;c.openOn.value=ambient>0;c.strength.value=Math.min(1,ambient);
    renderer.autoClear=false;
    try{
      if(ambient>0){
        const w=Math.ceil(width/2),h=Math.ceil(height/2);
        this.raw.setSize(w,h);this.open.setSize(w,h);
        o.texel.value.set(1/width,1/height);o.height.value=h;
        this._draw(renderer,this.occlusion,this.raw);
        this._draw(renderer,this.smooth,this.open);
      }
      this._draw(renderer,this.composite,scene);
    }finally{renderer.autoClear=clear;renderer.setRenderTarget(scene)}
  }
  dispose(){
    this.raw.dispose();this.open.dispose();
    this.occlusion.dispose();this.smooth.dispose();this.composite.dispose();this.screen.geometry.dispose();
  }
}
