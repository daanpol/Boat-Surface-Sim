// The surfaces of everything man-made, drawn on the graphics card while a place
// loads. No texture travels in the page: concrete, rust, planks or roof tiles
// are small programs that write one layer each of two texture arrays.
//
//   colour  rgb = factor on the paint of the part (half, sRGB), a = height or cut-out
//   relief  xy = slope, z = roughness, w = open sky in joints and pores
import * as T from 'three';

// name, metres per tile, depth of the relief in metres
export const surfaces=[
  ['plain',1,0],['concrete',4,.004],['boardcon',3,.014],['asphalt',3,.006],['steel',2,.002],['rust',1.6,.006],
  ['metal',2,.001],['planks',2.24,.012],['timber',1.6,.014],['siding',2.4,.018],['batten',2.4,.022],['stucco',3,.007],
  ['stone',3,.05],['ashlar',3.2,.018],['brick',1.92,.010],['rock',4,.16],['shingle',2.4,.012],['tile',1.76,.07],
  ['seam',1.6,.03],['gravel',3,.014],['fabric',1.2,.003],['skin',.5,.002],['grid',.4,0],['curtain',4,.02]
];
export const layerOf=Object.fromEntries(surfaces.map(([name],i)=>[name,i]));

const library=/* glsl */`
precision highp float;precision highp int;
in vec2 at;
out vec4 result;
uniform float metres,depth,pixels;
// Everything repeats after one tile: lattice points wrap at the period.
uint mix32(uint h){h^=h>>16;h*=0x7feb352du;h^=h>>15;h*=0x846ca68bu;h^=h>>16;return h;}
float hash(ivec2 p,int s){return float(mix32(uint(p.x)*73856093u^uint(p.y)*19349663u^uint(s)*83492791u))/4294967295.;}
ivec2 wrap(ivec2 p,ivec2 n){return ((p%n)+n)%n;}
// p in tiles, n cells across the tile.
float noise(vec2 p,ivec2 n,int s){
  p*=vec2(n);
  ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(wrap(i,n),s),hash(wrap(i+ivec2(1,0),n),s),f.x),
    mix(hash(wrap(i+ivec2(0,1),n),s),hash(wrap(i+ivec2(1,1),n),s),f.x),f.y);
}
float fbm(vec2 p,ivec2 n,int s,int octaves){
  float a=.5,sum=0.,all=0.;
  for(int i=0;i<octaves;i++){sum+=a*noise(p,n,s+i);all+=a;a*=.55;n*=2;}
  return sum/all;
}
// Distance to the nearest and the second point, and the number of the cell.
vec3 cells(vec2 p,ivec2 n,int s,float loose){
  p*=vec2(n);ivec2 i=ivec2(floor(p));float a=9.,b=9.,id=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    ivec2 c=i+ivec2(x,y),w=wrap(c,n);
    vec2 q=vec2(c)+.5+loose*(vec2(hash(w,s),hash(w,s+7))-.5)-p;
    float d=length(q);
    if(d<a){b=a;a=d;id=hash(w,s+3);}else b=min(b,d);
  }
  return vec3(a,b,id);
}
float line(float x,float w){return smoothstep(w,0.,abs(x));}
struct Surface{float height;vec3 colour;float rough;float cut;};
`;

// Height 0..1, colour factor around 1, roughness factor around 1, cut-out.
const programs={
  plain:'return Surface(0.,vec3(1.),1.,1.);',
  concrete:`
    float big=fbm(p,ivec2(3),1,5),fine=fbm(p,ivec2(48),9,4),grit=noise(p,ivec2(400),5);
    // Air holes against the form, pour clouds, faint streaks that ran down.
    vec3 c=cells(p,ivec2(56),21,1.);float hole=smoothstep(.16*c.z*c.z,.0,c.x-.02)*step(.72,c.z);
    float run=fbm(p,ivec2(40,1),33,3);
    float tone=1.+.20*(big-.5)+.12*(fine-.5)+.07*(grit-.5)-.10*smoothstep(.55,.8,run)-.28*hole;
    return Surface(.6+.25*(fine-.5)+.1*(grit-.5)-.6*hole,mix(vec3(tone),vec3(tone)*vec3(1.03,1.,.94),smoothstep(.4,.7,big)),1.-.08*(big-.5),1.);`,
  boardcon:`
    // Boards of about 17 cm, lift lines every metre and a half, broken corners.
    float y=p.y*18.,i=floor(y),f=fract(y);
    float shift=hash(ivec2(0,int(mod(i,18.))),3),wood=fbm(p+vec2(shift,0.),ivec2(5,220),3,3);
    float lift=line(fract(p.y*2.+.004*fbm(p,ivec2(20),5,3))-.5,.012);
    float seam=smoothstep(.10,.0,min(f,1.-f));
    float big=fbm(p,ivec2(4),41,5),fine=fbm(p,ivec2(70),44,4);
    float comb=smoothstep(.60,.72,fbm(p,ivec2(9,14),51,4))*smoothstep(.35,.7,noise(p,ivec2(3),53));
    vec3 g=cells(p,ivec2(60),57,1.);
    float h=.55+.18*(shift-.5)+.10*(wood-.5)-.22*seam+.10*(fine-.5)-.45*lift-comb*(.25+.35*g.x);
    float tone=1.+.13*(shift-.5)+.30*(big-.5)+.14*(fine-.5)-.13*seam-.30*lift-.22*comb+.10*(wood-.5);
    return Surface(h,tone*mix(vec3(1.),vec3(1.08,1.,.86),smoothstep(.45,.75,big)),1.,1.);`,
  asphalt:`
    vec3 c=cells(p,ivec2(170),3,1.);float big=fbm(p,ivec2(4),5,5);
    float stone=1.-smoothstep(.2,.55,c.x);
    float crack=line(fbm(p,ivec2(5),8,5)-.5,.0035)*smoothstep(.45,.6,noise(p,ivec2(2),19));
    return Surface(.5+.4*stone-.8*crack,vec3(.86+.34*(c.z-.5)*stone+.25*(big-.5)+.12*stone)*(1.-.5*crack),1.,1.);`,
  steel:`
    // Paint with chips that let the rust through and rust that wept from them.
    float big=fbm(p,ivec2(3),2,6),fine=fbm(p,ivec2(52),7,5),sum=.62*fine+.46*big;
    float chip=smoothstep(.665,.69,sum),halo=smoothstep(.585,.69,sum),weep=smoothstep(.62,.8,fbm(p,ivec2(46,2),12,3));
    vec3 rust=mix(vec3(.42,.17,.07),vec3(.20,.09,.05),noise(p,ivec2(90),4));
    vec3 paint=vec3(1.+.10*(big-.5)+.05*(fine-.5));
    vec3 c=mix(paint,paint*vec3(.88,.70,.52),.55*max(halo,.7*weep));
    return Surface(.6-.35*chip+.05*fine,mix(c,rust*1.5,chip),mix(1.,1.7,max(chip,.5*halo)),1.);`,
  rust:`
    float big=fbm(p,ivec2(4),2,6),fine=fbm(p,ivec2(40),7,5);vec3 c=cells(p,ivec2(26),9,1.);
    float flake=smoothstep(.35,.6,fbm(p,ivec2(12),17,5));
    vec3 tint=mix(vec3(.62,.62,.70),vec3(1.55,1.18,.85),smoothstep(.3,.7,.5*big+.5*fine));
    return Surface(.35+.35*flake+.3*fine,tint*(.8+.2*c.z+.2*flake),1.,1.);`,
  metal:`
    float big=fbm(p,ivec2(5),2,5),brush=noise(p,ivec2(8,500),7);vec3 c=cells(p,ivec2(14),9,1.);
    return Surface(.5+.2*(brush-.5),vec3(.96+.035*(c.z-.5)+.12*(big-.5)+.05*(brush-.5)),1.+.35*(big-.5)+.15*(brush-.5),1.);`,
  planks:`
    float x=p.x*16.,i=floor(x),f=fract(x);int k=int(mod(i,16.));
    float id=hash(ivec2(k,1),3),id2=hash(ivec2(k,2),3);
    float grain=fbm(p+vec2(0.,id2),ivec2(260,6),5,4),streak=fbm(p+vec2(0.,id),ivec2(16,3),71,4);
    float gap=smoothstep(.045,.02,min(f,1.-f));
    float knot=smoothstep(.16,.04,cells(p+vec2(0.,id),ivec2(16,7),5,.8).x)*step(.6,id2);
    float nail=smoothstep(.06,.03,length(vec2((abs(f-.5)-.28)*.14,(fract(p.y*4.)-.5)*.56))/.12);
    float tone=.92+.34*(id-.5)+.30*(grain-.5)+.24*(streak-.5)-.25*knot-.45*nail;
    float cup=.12*(1.-4.*(f-.5)*(f-.5));
    return Surface(mix(.72+cup+.16*(grain-.5)+.12*(id2-.5),0.,gap),mix(vec3(tone)*mix(vec3(1.),vec3(1.10,1.,.86),id2),vec3(.10),gap),1.,1.);`,
  timber:`
    float grain=fbm(p,ivec2(90,4),3,5),fine=fbm(p,ivec2(300,10),9,3),big=fbm(p,ivec2(4,3),14,4);
    float check=line(noise(p,ivec2(34,2),22)+.12*fbm(p,ivec2(60,5),23,3)-.56,.022)*smoothstep(.40,.62,noise(p,ivec2(7,3),29));
    return Surface(.6+.3*(grain-.5)-.6*check,vec3(.95+.45*(grain-.5)+.2*(fine-.5)+.25*(big-.5)-.45*check),1.,1.);`,
  siding:`
    float y=p.y*16.,f=fract(y);int k=int(mod(floor(y),16.));
    float wood=fbm(p+vec2(hash(ivec2(k,0),4),0.),ivec2(4,240),5,3),big=fbm(p,ivec2(4),31,4);
    float butt=line(fract(p.x+hash(ivec2(k,5),6))-.5,.0012),edge=smoothstep(.10,.0,f);
    return Surface((1.-f)*.85+.05*wood-.4*butt,vec3(1.+.05*(wood-.5)+.09*(big-.5)-.40*edge-.3*butt),1.,1.);`,
  batten:`
    float f=fract(p.x*8.);
    float wood=fbm(p,ivec2(200,5),3,4),big=fbm(p,ivec2(4),31,4);
    float b=smoothstep(.105,.085,abs(f-.5)),side=smoothstep(.15,.09,abs(f-.5))-b;
    return Surface(b*.9+.04*wood,vec3(1.+.07*(wood-.5)+.09*(big-.5)-.28*side),1.,1.);`,
  stucco:`
    float big=fbm(p,ivec2(4),2,5),lump=fbm(p,ivec2(60),7,4),grit=noise(p,ivec2(260),5);
    float crack=line(fbm(p,ivec2(4),18,5)-.5,.0022)*smoothstep(.55,.7,noise(p,ivec2(3),19));
    return Surface(.5+.5*(lump-.5)+.15*(grit-.5)-.5*crack,vec3(1.+.13*(big-.5)+.09*(lump-.5)-.25*crack),1.,1.);`,
  stone:`
    // Rubble in lime mortar, squashed into rough courses.
    vec2 q=p+.012*vec2(fbm(p,ivec2(12),81,3)-.5,fbm(p,ivec2(12),87,3)-.5);
    vec3 c=cells(q,ivec2(8,13),5,.86);float joint=smoothstep(.16,.03,c.y-c.x);
    float face=fbm(p,ivec2(24),9,5),big=fbm(p,ivec2(3),12,4),grit=noise(p,ivec2(300),15);
    vec3 hue=mix(vec3(1.06,1.,.90),vec3(.92,.98,1.06),step(.55,fract(c.z*7.3)));
    vec3 stone=(.62+.56*c.z+.35*(face-.5)+.1*(grit-.5))*hue,mortar=vec3(1.12,1.08,1.)*(.95+.25*(face-.5));
    return Surface(mix(.55+.3*c.z+.25*(face-.5),.12+.1*grit,joint),mix(stone,mortar,joint)*(1.+.2*(big-.5)),1.,1.);`,
  ashlar:`
    float y=p.y*8.,i=mod(floor(y),8.),fy=fract(y),x=p.x*5.+.5*mod(i,2.)+.25*hash(ivec2(int(i),2),4),j=mod(floor(x),5.),fx=fract(x);
    float id=hash(ivec2(int(j),int(i)),9);
    float joint=max(smoothstep(.035,.012,min(fy,1.-fy)),smoothstep(.022,.008,min(fx,1.-fx)));
    float face=fbm(p,ivec2(40),9,5),big=fbm(p,ivec2(3),12,4);
    return Surface(mix(.75+.18*(face-.5)+.06*id,.15,joint),vec3(.93+.20*(id-.3)+.20*(face-.5)+.2*(big-.5))*mix(vec3(1.),vec3(1.04,1.,.93),id)*(1.-.35*joint),1.,1.);`,
  brick:`
    float y=p.y*26.,i=mod(floor(y),26.),fy=fract(y),x=p.x*8.+.5*mod(i,2.),j=mod(floor(x),8.),fx=fract(x);
    float id=hash(ivec2(int(j),int(i)),9),joint=max(smoothstep(.13,.07,min(fy,1.-fy)),smoothstep(.045,.02,min(fx,1.-fx)));
    float face=fbm(p,ivec2(90),9,4),big=fbm(p,ivec2(3),12,4);
    vec3 b=mix(vec3(.72,.66,.66),vec3(1.32,1.16,1.02),id)*(1.+.3*(face-.5));
    return Surface(mix(.8+.2*(face-.5),.2,joint),mix(b,vec3(1.21,1.71,1.98),joint)*(1.+.18*(big-.5)),1.,1.);`,
  rock:`
    float a=fbm(p,ivec2(4),2,8),b=1.-abs(2.*fbm(p,ivec2(5),12,7)-1.),fine=fbm(p,ivec2(60),22,4);
    float pit=smoothstep(.62,.75,fbm(p,ivec2(26),32,4));
    return Surface(.5*a+.45*b*b-.25*pit+.08*fine,vec3(.70+.55*a+.22*(b-.5)+.2*(fine-.5)-.30*pit),1.,1.);`,
  shingle:`
    float y=p.y*16.,i=mod(floor(y),16.),fy=fract(y),x=p.x*10.+.5*mod(i,2.)+.2*hash(ivec2(int(i),2),4),j=mod(floor(x),10.),fx=fract(x);
    float id=hash(ivec2(int(j),int(i)),9),grit=noise(p,ivec2(420),5),big=fbm(p,ivec2(3),12,5);
    float slot=smoothstep(.030,.012,min(fx,1.-fx)),butt=smoothstep(.0,.07,fy);
    return Surface((1.-fy)*.8*butt+.12*id-.3*slot+.08*grit,vec3(.86+.34*(id-.4)+.26*(grit-.5)+.26*(big-.5))*(1.-.55*slot)*mix(.45,1.,butt),1.,1.);`,
  tile:`
    // Barrel tiles: covers over channels, 22 cm apart, 35 cm of each row shows.
    float x=p.x*8.,j=mod(floor(x),8.),fx=fract(x),y=p.y*5.,row=mod(floor(y),5.),fy=fract(y);
    float id=hash(ivec2(int(j),int(row)),9),id2=hash(ivec2(int(j),int(row)),19);
    float arc=sqrt(max(0.,1.-pow(abs(fx-.5)/.36,2.)));
    float up=arc*(.80+.14*(1.-fy)+.05*(id-.5)),lip=smoothstep(.0,.05,fy);
    float lichen=smoothstep(.58,.75,fbm(p,ivec2(14),41,5)),grit=noise(p,ivec2(200),5);
    vec3 clay=mix(vec3(.78,.70,.66),vec3(1.25,1.12,1.0),id)*(.93+.25*(id2-.5)+.12*(grit-.5));
    clay=mix(clay,vec3(.60,.76,.80),.42*lichen);
    return Surface(up,clay*mix(.30,1.,smoothstep(0.,.35,arc))*mix(.55,1.,lip),1.,1.);`,
  seam:`
    float x=p.x*4.,f=fract(x),big=fbm(p,ivec2(4),3,5),run=smoothstep(.55,.8,fbm(p,ivec2(50,1),9,3));
    float rib=smoothstep(.055,.03,abs(f-.5)),id=hash(ivec2(int(mod(floor(x),4.)),1),4),oil=fbm(p,ivec2(4,3),21,3);
    return Surface(rib+.05*oil,vec3(.96+.05*(id-.5)+.12*(big-.5)-.16*run-.18*(smoothstep(.10,.05,abs(f-.5))-rib)),1.+.5*(big-.5)+.3*run,1.);`,
  gravel:`
    vec3 c=cells(p,ivec2(120),3,1.);float big=fbm(p,ivec2(3),5,5);
    return Surface(1.-c.x,vec3(.82+.40*(c.z-.5)+.35*(big-.5)+.15*(1.-c.x)),1.,1.);`,
  fabric:`
    float w=.5+.25*sin(p.x*1005.31)+.25*sin(p.y*1005.31),big=fbm(p,ivec2(4),5,4);
    return Surface(w,vec3(.97+.06*(w-.5)+.10*(big-.5)),1.,1.);`,
  skin:'float b=fbm(p,ivec2(8),5,4);return Surface(b,vec3(.94+.12*b),1.,1.);',
  grid:`
    // Chain link. Wires cross every 5 cm.
    vec2 q=p*8.;float a=abs(fract(q.x+q.y)-.5),b=abs(fract(q.x-q.y)-.5);
    return Surface(.5,vec3(1.),1.,smoothstep(.10,.04,min(a,b)));`,
  curtain:`
    // Office front: one floor of 4 m with four windows of a metre, spandrel below.
    float x=fract(p.x*4.),y=p.y;
    float mull=smoothstep(.055,.04,min(x,1.-x)),bar=smoothstep(.012,.006,abs(y-.30))+smoothstep(.012,.006,min(y,1.-y));
    float pane=step(.30,y)*(1.-mull)*(1.-min(1.,bar)),id=hash(ivec2(int(p.x*4.),0),7);
    return Surface(.5+.5*mull,mix(vec3(1.),vec3(.16+.10*id),pane),mix(1.,.12,pane),1.);`
};

const vertex='out vec2 at;void main(){at=.5+.5*position.xy;gl_Position=vec4(position.xy,0.,1.);}';
const outputs=[`
  result=vec4(clamp(s.colour*.5,0.,1.),s.cut<.999?s.cut:s.height);`,`
  float e=1.5/pixels;
  // Slope in metres per metre from the height field.
  float hx=surface(at+vec2(e,0.)).height-surface(at-vec2(e,0.)).height,hy=surface(at+vec2(0.,e)).height-surface(at-vec2(0.,e)).height;
  vec2 slope=-vec2(hx,hy)*depth/(2.*e*metres);
  float low=0.;
  for(int i=0;i<4;i++){float a=float(i)*1.5708+.4;low+=2.*max(0.,surface(at+4.*e*vec2(cos(a),sin(a))).height-s.height);}
  result=vec4(.5+.5*clamp(slope/1.5,-1.,1.),clamp(s.rough*.5,0.,1.),clamp(1.-low*depth*14./metres,.25,1.));`];
const shader=(name,k)=>`${library}
Surface surface(vec2 p){${programs[name]}}
void main(){Surface s=surface(at);${outputs[k]}}`;

// Two arrays with one layer per surface.
export async function drawSurfaces(renderer,{size=1024}={}){
  const targets=['surfaceColour','surfaceRelief'].map((name,i)=>{
    const t=new T.WebGLArrayRenderTarget(size,size,surfaces.length,{type:T.UnsignedByteType,depthBuffer:false,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,
      minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,anisotropy:8,colorSpace:i?T.NoColorSpace:T.SRGBColorSpace});
    t.texture.name=name;return t;
  });
  const plane=new T.PlaneGeometry(2,2),scene=new T.Scene(),camera=new T.Camera();
  const meshes=[0,1].map(k=>surfaces.map(([name,metres,depth])=>{
    const m=new T.Mesh(plane,new T.ShaderMaterial({name:'Surface '+name,glslVersion:T.GLSL3,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
      uniforms:{metres:{value:metres},depth:{value:depth},pixels:{value:size}},vertexShader:vertex,fragmentShader:shader(name,k)}));
    m.frustumCulled=false;return m;
  }));
  const old=renderer.getRenderTarget();
  try{
    // Let the driver translate the programs side by side.
    scene.add(...meshes[0],...meshes[1]);
    renderer.setRenderTarget(targets[0],0);
    await renderer.compileAsync(scene,camera);
    targets.forEach((t,k)=>meshes[k].forEach((mesh,i)=>{
      scene.clear();scene.add(mesh);
      // Mip levels once, after the last layer.
      t.texture.generateMipmaps=i===surfaces.length-1;
      renderer.setRenderTarget(t,i);
      renderer.render(scene,camera);
    }));
  }finally{
    renderer.setRenderTarget(old);
    for(const list of meshes)for(const m of list)m.material.dispose();
    plane.dispose();
  }
  return {colour:targets[0].texture,relief:targets[1].texture,dispose(){for(const t of targets)t.dispose()}};
}
