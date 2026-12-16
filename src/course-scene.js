import * as T from 'three';
import {shoreRadius} from './courses.js';

const {sin,cos,PI}=Math,tau=2*PI;
const color=new T.Color();

// Stack irregular contours above a submerged apron. Keep the shoreline
// and the navigation boundary on the same polar curve.
function terrain(course,root){
  const [cx,cz,rx,rz]=course.shore,como=course.id==='como',lake=course.id==='hydro';
  const n=448,vertices=[],rgb=[],index=[];
  const bands=[[-3,-6,0x645d46],[0,0,0x93865e],[7,1.3,0x687a40],
    [26,3.8,0x556530],[65,8,0x324f32],[151,22,0x305239],[300,64,0x335146],
    [570,104,0x37534a],[920,150,0x536560],[1450,218,0x6a7778],[2560,257,0x83909c]];
  for(let j=0;j<bands.length;j++){
    const [d,h,tint]=bands[j];
    for(let i=0;i<n;i++){
      const a=i*tau/n,r=shoreRadius(a);
      const hills=.76+.19*sin(7*a+j*.73)+.16*cos(11*a-j*.97)+.08*sin(31*a+j)+.04*cos(64*a+j);
      // Let the setting sun reach the water through the north-west pass.
      const valley=T.MathUtils.smoothstep(1-cos(a+2.55),.006,.17);
      const relief=como&&j>3?.55+4.85*valley:lake?1:.024;
      const y=j<3?h:j===3?h*hills:h*hills*relief+(lake||como?0:3);
      vertices.push(cx+(rx*r+d)*cos(a),y,cz+(rz*r+d)*sin(a));
      color.set(tint).multiplyScalar(.64+.36*hills+.13*cos(163*a-j));
      if(como&&y>750)color.lerp(new T.Color(0xdfe4e1),Math.min(.84,(y-750)/470));
      rgb.push(color.r,color.g,color.b);
      if(!j)continue;
      const b=j*n+i,c=j*n+(i+1)%n;
      index.push(b-n,c-n,b,b,c-n,c);
    }
    if(!como&&!lake&&j===5)break;
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geo.setIndex(index);geo.computeVertexNormals();
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:1,side:T.DoubleSide});
  root.add(new T.Mesh(geo,mat));
}

// Bake world transforms once. A grove, a row of houses or a causeway
// adds instances to the same small set of draw calls.
function landscape(course,root){
  let seed=73;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const shapes=[new T.BoxGeometry(),new T.CylinderGeometry(.28,.5,1,7),
    new T.ConeGeometry(.5,1,8),new T.IcosahedronGeometry(.5,0)];
  const batches=shapes.map(()=>[]),obj=new T.Object3D();
  function part(id,tint,x,y,z,w,h,d,yaw=0,tilt=0){
    obj.position.set(x,y,z);obj.scale.set(w,h,d);
    obj.rotation.set(0,yaw,tilt,'YXZ');obj.updateMatrix();
    batches[id].push([obj.matrix.clone(),new T.Color(tint).multiplyScalar(.75+rand()*.35)]);
  }
  const [cx,cz,rx,rz]=course.shore;
  const como=course.id==='como',lake=course.id==='hydro',keys=course.id==='keys';
  function tree(x,y,z,h,detail=false){
    const green=rand()<.48?0x4f7728:0x31582c;
    if(lake||como){
      part(1,0x463e29,x,y+.31*h,z,.063*h,.68*h,.063*h);
      const w=h*(como?.15:.37);
      part(2,green,x,y+h*.63,z,w,h*.91,w);
      if(!como)part(2,0x294e3e,x,y+h*.43,z,w*1.35,h*.55,w*1.35);
    }else if(keys){
      part(1,0x89613f,x,y+h*.45,z,.05*h,h,.05*h);
      for(let j=0;j<7;j++){
        const a=tau*j/7;
        part(3,green,x+.16*h*cos(a),y+h*(.92+rand()*.12),z-.16*h*sin(a),h*.51,h*.055,h*.135,a,rand()*.93-.49);
      }
    }else{
      const width=detail?1.25:.095*h;
      part(1,0x655546,x,y+.38*h,z,width,h,width);
      if(detail){
        part(1,0x574737,x,y,z,2.4,4,2.4);
        for(let j=0;j<7;j++){
          const a=tau*j/7;
          part(1,0x675342,x+cos(a)*.95,y+.6,z-sin(a)*.95,.36,3.4,.36,a,.62);
          part(1,0x53402e,x+cos(a)*1.1,y+h*.61,z-sin(a)*1.1,.42,h*.32,.42,a,-.74);
        }
      }
      for(let j=0;j<(detail?11:3);j++){
        const a=j*2.391,r=.22*h*rand();
        const tx=x+cos(a)*r,tz=z+sin(a)*r;
        const ty=y+h*(.71+.24*rand());
        part(3,green,tx,ty,tz,.49*h,h*.36,.43*h,a,.3*rand());
        if(detail)part(1,0x82926a,tx,ty-.17*h,tz,.4,h*.3,.4,a,.12);
      }
    }
  }
  for(const [x,z] of course.trees)tree(x,0,z,9+rand()*7,true);
  for(const [x,z,w,d] of course.islands??[]){
    part(3,0xf5df9d,x,-2,z,2.27*w,14,2.27*d);
    part(3,0x65883b,x,1,z,1.91*w,16,1.91*d);
    for(let i=0;i<80;i++){
      const a=rand()*tau,r=.24+.57*rand();
      const tx=x+r*w*cos(a),tz=z+r*d*sin(a);
      if(Math.abs(tx+389)>15)tree(tx,4,tz,9+rand()*12);
    }
  }
  for(let i=0;i<(keys?0:1850);i++){
    const a=rand()*tau,d=rand()**2*(lake||como?139:49)+4;
    const r=shoreRadius(a);
    const x=cx+(rx*r+d)*cos(a),z=cz+(rz*r+d)*sin(a);
    const y=d<22?0:como?(d-22)*.45:lake?d*.085:1;
    tree(x,y,z,(lake?12:6)+rand()*(lake?19:10));
  }
  // Lago di Como villas, boathouses and bell towers. The Seattle shore
  // has a lower marina strip and a distant group of office towers.
  if(como||lake){
    for(let i=0;i<148;i++){
      const a=rand()*tau,r=shoreRadius(a),x=cx+(rx*r+8)*cos(a),z=cz+(rz*r+8)*sin(a);
      const angle=Math.atan2(-rx*sin(a),rz*cos(a));
      const h=6+rand()*9,w=9+rand()*13,d=9;
      const paint=como?[0xe8c08c,0xf5dfb6,0xe29c74,0xffedc4]:[0xe0d5c1,0x87a5a9,0xc3ac93];
      part(0,paint[Math.floor(rand()*paint.length)],x,h/2,z,w,h,d,angle);
      for(const s of [-1,1]){
        part(0,como?0xb65732:0x454a52,x-s*2.42*sin(angle),h+.6,z-s*2.42*cos(angle),5.5,.6,w+1,angle+PI/2,-s*.31);
      }
      const dx=cos(angle),dz=-sin(angle);
      for(let j=-2;j<=2;j++)for(let k=0;k<2;k++){
        const offset=j*w/5;
        part(0,0x284242,x+dz*4.54+dx*offset,h*(.45+.32*k),z-dx*4.54+dz*offset,1.35,1.8,.22,angle);
      }
      if(como&&i%11===0){
        part(0,0xe4c49a,x,11,z,5,23,5);
        part(2,0x834632,x,27,z,7,9,7);
      }
    }
    if(lake)for(let i=0;i<52;i++){
      const x=-1300+rand()*660,h=40+rand()**2*154,z=-1120-rand()*260;
      part(0,rand()<.5?0x748c9a:0xbac0bd,x,h/2+25,z,40,h,44);
      part(0,0x647888,x,h+27,z,23,8,25);
    }
  }
  if(keys){
    for(let i=-21;i<=21;i++){
      const z=62*i-160,h=10+16*Math.exp(-i*i*.031);
      part(0,0xeee7d7,-389,h,z,17,2,63,0);
      for(const side of [-1,1]){
        part(0,0xd4cbbc,-389+side*6,h/2-2,z,3.3,h+4,4);
        part(0,0xece7df,-389+side*8,h+1.6,z,.6,1.3,63);
      }
    }
  }
  const mat=new T.MeshStandardMaterial({roughness:.92,flatShading:true});
  batches.forEach((batch,i)=>{
    const mesh=new T.InstancedMesh(shapes[i],mat,batch.length);
    batch.forEach(([matrix,col],j)=>{mesh.setMatrixAt(j,matrix);mesh.setColorAt(j,col)});
    root.add(mesh);
  });
}

export class CourseScene{
  constructor(course,boat){
    const root=this.root=new T.Group();
    root.name=course.location;
    if(!course.islands)terrain(course,root);
    landscape(course,root);
    // Atmospheric perspective on distant ridges in the linear HDR pass.
    for(const mat of new Set(root.children.map(o=>o.material))){
      mat.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
          float veil = 1.0-exp(-length(vViewPosition)*.00032);
          outgoingLight=mix(outgoingLight,${course.id==='como'?'vec3(.57,.48,.42)':'vec3(.49,.65,.82)'},veil);
          #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey=()=>course.id==='como'?'evening-shore':'day-shore';
    }
    if(boat){
      // Share static hull buffers, including the detailed deck, but never
      // copy the pilot, drive state, wake sources or physical contacts.
      this.ghost=boat.group.clone();
      this.ghost.name='Pace boat';
      this.ghostMaterial=new T.MeshStandardMaterial({color:0xb587ff,emissive:0x47128f,
        transparent:true,opacity:.63,roughness:.5});
      this.ghost.traverse(o=>{
        if(o.isMesh){o.material=this.ghostMaterial;o.castShadow=o.receiveShadow=false}
        if(o.isLight)o.visible=false;
      });
      this.draft=boat.designDraft;
      this.length=boat.length;
      root.add(this.ghost);
    }
    this.marks=[];
    const scale=course.id==='jam'?.54:course.id==='keys'?1.65:1;
    const drum=new T.CylinderGeometry(.68,.95,2.45,16);
    const band=new T.CylinderGeometry(.755,.79,.34,16);
    const cap=new T.SphereGeometry(.68,16,8,0,tau,0,PI/2);
    const bright=new T.MeshStandardMaterial({color:0xffffff});
    course.gates.forEach((gate,index)=>{
      const mat=new T.MeshStandardMaterial({color:0xff4915,emissive:0x541000});
      for(const sign of [-1,1]){
        const mark=new T.Group();
        const base=new T.Mesh(drum,mat),top=new T.Mesh(cap,mat),stripe=new T.Mesh(band,bright);
        top.position.y=1.225;stripe.position.y=.54;
        mark.add(base,top,stripe);mark.scale.setScalar(scale);
        mark.position.set(gate.x+sign*gate.dz*gate.half,0,gate.z-sign*gate.dx*gate.half);
        this.marks.push({mark,index,mat,scale});root.add(mark);
      }
    });
  }
  update(trial,sea,visible){
    this.root.visible=visible;
    if(!visible)return;
    if(this.ghost){
      const {pace,time}=trial,p=pace.sample(time),d=pace.direction;
      const separation=Math.hypot(p.x-trial.x,p.z-trial.z);
      this.ghost.visible=separation>.7*this.length&&separation<500&&time<pace.finish;
      if(this.ghost.visible){
        const half=this.length*.36,water=this.water??={};
        const fore=sea.sample(p.x+d.x*half,p.z+d.z*half,water).h;
        const aft=sea.sample(p.x-d.x*half,p.z-d.z*half,water).h;
        const plane=T.MathUtils.smoothstep(pace.speed,1,16);
        this.ghost.position.set(p.x,(fore+aft)*.5-this.draft*(1-.76*plane),p.z);
        this.ghost.rotation.set(Math.atan2(fore-aft,2*half)+.036*plane,Math.atan2(-d.x,-d.z),0,'YXZ');
        this.ghostMaterial.opacity=.64*T.MathUtils.smoothstep(separation/this.length,.7,1.4);
      }
    }
    for(const {mark,index,mat,scale} of this.marks){
      const p=mark.position;
      p.y=sea.sample(p.x,p.z,this.water??={}).h+.62*scale;
      mat.color.set(index===trial.next?0x28ffbb:index===0?0xf9cd3a:0xff4915);
      mat.emissive.set(index===trial.next?0x0dc579:0x541000);
    }
  }
  dispose(){
    this.root.removeFromParent();
    this.ghost?.removeFromParent();
    this.ghostMaterial?.dispose();
    const resources=new Set();
    this.root.traverse(o=>{
      if(o.isInstancedMesh)o.dispose();
      if(o.isMesh){resources.add(o.geometry);resources.add(o.material)}
    });
    resources.forEach(o=>o.dispose());
  }
}
