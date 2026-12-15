import {DataTexture,Vector3,Mesh,MeshBasicMaterial,MeshStandardMaterial,PlaneGeometry,
  BufferGeometry,Float32BufferAttribute,DoubleSide,TorusGeometry,CylinderGeometry,
  SRGBColorSpace,LinearFilter,LinearMipmapLinearFilter} from 'three';

const pi=Math.PI;
const glyphs={
  0:'699996',1:'262227',2:'E1168F',3:'E1611E',4:'259F11',5:'F8E11E',6:'688E96',7:'F12244',8:'696996',9:'699711',
  A:'699F99',C:'788887',D:'E9999E',E:'F8E88F',G:'788B97',H:'99F999',K:'9ACCA9',N:'9DB999',
  O:'699996',P:'E99E88',R:'E99EA9',S:'78611E',T:'722222',U:'999996',W:'999BD9',Y:'996222',
  '.':'000006',' ':'000000'
};
const faint=0x284257,dim=0x54849a,bright=0xd7faff,cyan=0x47e9e4,amber=0xfeb86d;

// Each gauge owns its pixels. The heading and speed share the same world
// axes and units as the HUD. A paused or quantised value costs no upload.
function gauge(group,x,course){
  const width=256,height=152;
  const data=new Uint8Array(width*height*4);
  const texture=new DataTexture(data,width,height);
  texture.colorSpace=SRGBColorSpace;
  texture.generateMipmaps=true;
  texture.magFilter=LinearFilter;texture.minFilter=LinearMipmapLinearFilter;
  const panel=new Mesh(new PlaneGeometry(.365,.217),new MeshStandardMaterial({
    roughness:.39,color:0x07121a,emissive:0xffffff,emissiveMap:texture,emissiveIntensity:1.55
  }));
  panel.name=course?'Aster · Heading':'Aster · Speed';
  panel.rotation.x=-.48;
  panel.position.set(x,1.952,.005);
  group.add(panel);
  const pixel=(x,y,c)=>{
    x=Math.round(x);y=Math.round(y);
    if(x<0||y<0||x>=width||y>=height)return;
    const i=4*((height-1-y)*width+x);
    data[i]=c>>16;data[i+1]=c>>8;data[i+2]=c;data[i+3]=255;
  };
  function line(a,b,x,y,c,r=1){
    const steps=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)));
    for(let i=0;i<=steps;i++){
      const u=i/steps;
      for(let j=0;j<r;j++)for(let k=0;k<r;k++)pixel(a+(x-a)*u+j,b+(y-b)*u+k,c);
    }
  }
  function text(msg,x,y,c,r=1){
    for(const letter of msg){
      const shape=glyphs[letter];
      for(let j=0;j<6;j++)for(let i=0;i<4;i++)if(parseInt(shape[j],16)&(8>>i)){
        for(let v=0;v<r;v++)for(let u=0;u<r;u++)pixel(x+i*r+u,y+j*r+v,c);
      }
      x+=5*r;
    }
  }
  const centre=103,cy=93;
  const radial=(a,s,e,color,r=1)=>{
    const dx=Math.cos(a),dy=Math.sin(a);
    line(centre+s*dx,cy+s*dy,centre+e*dx,cy+e*dy,color,r);
  };
  let previous,background;
  function refresh(value){
    if(!Number.isFinite(value))return;
    const digits=course?String(Math.round(value)%360).padStart(3,'0'):value.toFixed(1);
    if(digits===previous)return;
    previous=digits;
    if(background)data.set(background);
    else{
      for(let j=0;j<height;j++)for(let i=0;i<width;i++)pixel(i,j,0x04111b+((i%24===0||j%24===0)?0x08131b:0));
      line(0,20,255,20,faint);line(203,20,203,151,faint);
      text('ASTER',6,5,bright,2);text(course?'HDG':'SPEED',140,5,cyan,2);
      text('12',228,5,amber,2);
      for(let j=0;j<4;j++){
        const k=30+j*31;
        line(210,k,250,k,dim);
        for(let n=0;n<3;n++)line(215,k+6+n*6,232+j*3,k+6+n*6,n?dim:bright,2);
      }
      background=data.slice();
    }
    const a=course?Math.round(value)*pi/180-pi/2:pi*(.79+Math.min(+digits/60,1)*1.42);
    for(let i=0;i<=72;i++){
      const t=course?pi*(i/36-.5):pi*(.79+1.42*i/72);
      const mark=i%6===0;
      const color=mark?bright:dim;
      radial(t,mark?48:53,57,color,mark?2:1);
      if(!course&&t<=a)radial(t,60,64,i>61?amber:cyan,3);
    }
    radial(a,39,58,amber,3);
    text(digits,centre-digits.length*9.5,cy-15,bright,4);
    text(course?'DEG':'KN',course?89:95,cy+15,cyan,2);
    for(let j=0;j<7;j++)line(7,130-j*7,11+j,130-j*7,course?dim:cyan,2);
    texture.needsUpdate=true;
  }
  refresh(0);
  return refresh;
}

// A separate rotating card keeps north on the painted triangular index.
// It is not part of the static ray tree. The bronze lubber line stays fixed.
function compass(group,f,m){
  const pos=[],rgb=[];
  for(let i=0;i<36;i++){
    const angle=i*pi/18,s=Math.sin(angle),c=Math.cos(angle);
    const add=(radius,offset)=>{
      pos.push(s*radius+c*offset,0,-c*radius+s*offset);
      rgb.push(...(i===0?[1,.24,.06]:[.86,.94,1]));
    };
    const cardinal=i%9===0,w=cardinal?.009:i%3===0?.004:.002;
    add(.078,0);add(cardinal?.018:.063,w);add(cardinal?.018:.063,-w);
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new Float32BufferAttribute(rgb,3));
  geo.computeVertexNormals();
  const card=new Mesh(geo,new MeshBasicMaterial({vertexColors:true,side:DoubleSide}));
  card.position.set(0,2.115,-.558);card.name='Aster · Compass';
  group.add(card);
  f.geometry(m.silver,new TorusGeometry(.091,.005,7,40),[0,2.117,-.558],[pi/2,0,0]);
  f.cylinder(m.champagne,[0,2.115,-.558],.009,.008);
  f.tubeLine(m.champagne,[0,2.121,-.506],[0,2.121,-.459],.0035);
  for(const s of [-1,1]){
    const x=.476*s;
    f.box(m.black,[x,2.048,-.654],[.508,.018,.089],.008);
    for(let i=0;i<11;i++)f.box(m.graphite,[x+.041*(i-5),2.059,-.654],[.02,.007,.077],.003);
    f.tubeLine(m.champagne,[x-.228,2.057,-.701],[x+.228,2.057,-.701],.0025);
  }
  return card;
}

export function helm(group,f,m){
  const {box,tube,tubeLine,cylinder,geometry,quad}=f;
  const {black,navy,graphite,champagne,teak,silver,light,saddle,instrument,white}=m;
  // Two embedded LCDs, individual switch lights and a stitched eyebrow.
  box(black,[.64,1.886,-.157],[1.028,.413,.225],.082,[-.48,0,0]);
  for(const x of [.417,.864]){
    box(silver,[x,1.924,-.049],[.421,.264,.063],.027,[-.48,0,0]);
    box(black,[x,1.943,-.013],[.407,.256,.035],.016,[-.48,0,0]);
    for(let j=-2;j<=2;j++){
      box(black,[x+j*.066,1.783,.046],[.057,.057,.044],.011,[-.48,0,0]);
      box(j===0?light:instrument,[x+j*.066,1.791,.067],[.027,.007,.008]);
    }
  }
  const speed=gauge(group,.417,false),course=gauge(group,.864,true);
  box(saddle,[.64,2.088,-.188],[1.051,.043,.194],.021);
  tubeLine(champagne,[.145,2.074,-.092],[1.135,2.074,-.092],.004);
  for(const x of [.285,.998]){
    cylinder(silver,[x,1.712,.003],.047,.096,[pi/2,0,0]);
    cylinder(graphite,[x,1.712,.067],.039,.061,[pi/2,0,0]);
    cylinder(black,[x,1.712,.098],.029,.006,[pi/2,0,0]);
    tubeLine(white,[x,1.723,.102],[x,1.737,.102],.003);
  }
  // Passenger handhold integrated into a slatted cabin companionway.
  box(black,[-.618,1.482,-.084],[.908,.688,.061],.02);
  for(let i=0;i<8;i++)box(teak[(i*3)%5],[-1.001+i*.109,1.477,-.042],[.101,.637,.032],.01);
  box(navy,[-.618,1.846,-.048],[.94,.104,.104],.039);
  tube(silver,[[-1.02,1.836,-.022],[-1,1.854,.089],[-.293,1.854,.089],[-.281,1.836,-.022]],.022,9);
  tubeLine(saddle,[-.925,1.863,.1],[-.369,1.863,.1],.026);
  box(silver,[-.247,1.61,-.011],[.059,.216,.038],.017);
  box(black,[-.247,1.61,.013],[.028,.177,.019],.008);
  // A dished three-spoke wheel with a turned hub and raised fasteners.
  const wheel=[.617,1.858,.249],angle=-.49;
  const point=(x,y,z)=>[x+wheel[0],wheel[1]+y*Math.cos(angle)-z*Math.sin(angle),wheel[2]+y*Math.sin(angle)+z*Math.cos(angle)];
  tubeLine(graphite,[.617,1.684,-.109],point(0,0,-.074),.06);
  geometry(black,new TorusGeometry(.171,.021,10,52),wheel,[angle,0,0]);
  geometry(champagne,new TorusGeometry(.15,.003,5,52),point(0,0,.002),[angle,0,0]);
  for(const [mat,r,offset,d] of [[black,.081,-.074,.12],[silver,.07,-.027,.046],[navy,.053,-.007,.03],[champagne,.03,.008,.003]])
    geometry(mat,new CylinderGeometry(r,r,d,36),point(0,0,offset),[pi/2+angle,0,0]);
  for(const a of [pi*.079,pi*.921,-pi/2]){
    const p=(u,v,z)=>point(u*Math.cos(a)-v*Math.sin(a),u*Math.sin(a)+v*Math.cos(a),z);
    for(const [mat,w,z] of [[silver,1,0],[graphite,.62,.003]]){
      const d=.025*w;
      quad(mat,p(.061,-d,-.02+z),p(.164,-d*1.25,z),p(.164,d*1.25,z),p(.061,d,-.02+z));
    }
    for(const q of [-1,1])cylinder(silver,p(.059,q*.013,-.002),.004,.008,[pi/2+angle,0,0]);
  }
  for(const a of [-1,1])tubeLine(black,point(-.018*a,-.009,.012),point(0,.015,.012),.0035);
  for(const a of [1.49,pi/2,1.65]){
    const center=point(.171*Math.cos(a),.171*Math.sin(a),0);
    geometry(a===pi/2?champagne:saddle,new TorusGeometry(.021,.0025,5,20),center,[angle,pi/2,a-pi/2]);
  }
  // Paired throttle quadrant, both handles have thumb switches.
  box(black,[1.064,1.667,-.002],[.213,.162,.263],.05);
  box(silver,[1.064,1.716,.01],[.201,.077,.242],.035);
  for(const x of [1.021,1.107]){
    box(graphite,[x,1.754,.013],[.043,.012,.185],.005);
    tubeLine(silver,[x,1.736,.062],[x,1.883,.143],.014);
    box(black,[x,1.881,.122],[.073,.081,.109],.035);
    cylinder(champagne,[x,1.883,.122],.0369,.009);
    box(graphite,[x,1.919,.123],[.049,.011,.061],.005);
  }
  const forward=new Vector3(),card=compass(group,f,m);
  return body=>{
    speed(1.94384449*Math.hypot(body.v.x,body.v.z));
    forward.set(0,0,-1).applyQuaternion(body.q);
    card.rotation.y=Math.atan2(forward.x,-forward.z);
    course((card.rotation.y*180/pi+360)%360);
  };
}
