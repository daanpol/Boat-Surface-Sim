// The buoys of an H1 course: inflated tetrahedra, orange along the course and
// yellow where a turn begins and ends, white drums on the start line. Sizes and
// colours from the H1 race site requirements 2023-24, section I2 and appendix B.
import * as T from 'three';
import {tags,tagSurface} from '../../surface-tag.js';
import {WaterPoints,sampleSea} from '../../wave-query.js';

const {sin,cos,PI,sqrt}=Math;
// Height in metres and vinyl colour. Five foot, seven foot and eight foot buoys.
const kinds={
  orange:{height:2.13,colour:'#ee4a12'},outer:{height:1.52,colour:'#ee4a12'},
  yellow:{height:2.44,colour:'#f2bd12'},drum:{height:2.44,colour:'#ffffff'}
};

// One face of the tetrahedron as a cushion: the air rounds the panel, the
// welded seams stay sharp and pull small puckers. Height 1, base on y = 0.
export function tetrahedron(cells=14){
  const r=.62,corner=[...[0,1,2].map(i=>new T.Vector3(r*sin(i*2*PI/3),0,r*cos(i*2*PI/3))),new T.Vector3(0,1,0)];
  const middle=new T.Vector3(0,.25,0),position=[],uv=[],index=[];
  [[0,1,3],[1,2,3],[2,0,3],[1,0,2]].forEach(([a,b,c],face)=>{
    const [A,B,C]=[a,b,c].map(i=>corner[i]);
    const out=new T.Vector3().crossVectors(B.clone().sub(A),C.clone().sub(A)).normalize();
    const base=position.length/3,row=[];
    for(let i=0;i<=cells;i++){
      row.push(position.length/3);
      for(let j=0;j<=cells-i;j++){
        const u=j/cells,v=i/cells,w=1-u-v,rim=Math.min(u,v,w);
        const p=new T.Vector3().addScaledVector(A,w).addScaledVector(B,u).addScaledVector(C,v);
        const pucker=.006*sin(38*(u-v))*Math.exp(-rim*22)*(rim>0?1:0);
        p.addScaledVector(out,.115*Math.pow(27*u*v*w,.62)+pucker);
        // The tips are welded round, not to a point.
        p.lerp(middle,.05*Math.max(0,(Math.max(u,v,w)-.86)/.14)**2);
        position.push(p.x,p.y,p.z);uv.push(u+face*2,v);
      }
    }
    for(let i=0;i<cells;i++)for(let j=0;j<cells-i;j++){
      const k=row[i]+j,l=row[i+1]+j;
      index.push(k,k+1,l);
      if(j<cells-i-1)index.push(k+1,l+1,l);
    }
  });
  return finish(position,uv,index);
}

function finish(position,uv,index){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(position,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(index);g.computeVertexNormals();
  return g;
}

function drum(){
  const points=[[.02,-.12],[.22,-.11],[.245,-.05]];
  for(let i=0;i<=12;i++){const t=i/12;points.push([.24+.012*sqrt(sin(PI*Math.min(.97,Math.max(.03,(t*3)%1||.03)))),t])}
  points.push([.225,1.035],[.15,1.055],[.02,1.06]);
  return new T.LatheGeometry(points.map(p=>new T.Vector2(...p)),36);
}

// Black and white squares round the head and the foot of the drum.
function chequers(){
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=512;
  const pen=canvas.getContext('2d');
  pen.fillStyle='#eceae4';pen.fillRect(0,0,512,512);
  pen.fillStyle='#15171a';
  for(const top of [40,344])for(let r=0;r<4;r++)for(let c=0;c<16;c++)if((r+c)%2)pen.fillRect(c*32,top+r*32,32,32);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return map;
}

// Grime at the waterline, salt streaks, softer vinyl light through the skin.
function vinyl(material){
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 atBuoy;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\natBuoy=position;');
    shader.fragmentShader='varying vec3 atBuoy;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float low=1.-smoothstep(.02,.16,atBuoy.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09,.085,.045),.55*low);
      diffuseColor.rgb*=1.-.10*smoothstep(.3,.9,sin(atBuoy.x*31.+atBuoy.z*23.+2.*sin(atBuoy.y*9.)))*(1.-atBuoy.y);`);
  };
  material.customProgramCacheKey=()=>'course-vinyl';
  return tagSurface(material,tags.land);
}

const flash=t=>{const p=t%1.2;return p<.07||p>.2&&p<.27};

export class CourseMarks{
  constructor(course){
    this.root=new T.Group();this.root.name='Course buoys';
    // Which gate does a buoy belong to? Its lamp calls the driver there.
    const near=m=>{
      let best=0,range=Infinity;
      course.gates.forEach((g,i)=>{const d=Math.hypot(g.x+g.dz*g.half-m.x,g.z-g.dx*g.half-m.z);if(d<range){range=d;best=i}});
      return range<30?best:-1;
    };
    const all=course.chart.marks.filter(m=>m.kind==='race').map((m,i)=>{
      const kind=m.shape==='cylinder'?'drum':m.colour==='yellow'?'yellow':m.outer?'outer':'orange';
      return {x:m.x,z:m.z,kind,gate:near(m),scale:kinds[kind].height,y:0,vy:0,tx:0,tz:0,wx:0,wz:0,yaw:i*2.4,set:false};
    });
    this.all=all;
    this.picture=chequers();
    this.sets=['orange','outer','yellow','drum'].map(kind=>{
      const list=all.filter(m=>m.kind===kind),round=kind==='drum';
      const material=vinyl(new T.MeshStandardMaterial({color:kinds[kind].colour,map:round?this.picture:null,roughness:.36,metalness:0}));
      const mesh=new T.InstancedMesh(round?drum():tetrahedron(),material,Math.max(1,list.length));
      mesh.count=list.length;mesh.castShadow=mesh.receiveShadow=true;
      return {list,mesh};
    });
    const lamp=new T.SphereGeometry(.1,12,8);
    this.lit=all.filter(m=>m.gate>=0);
    this.lamps=new T.InstancedMesh(lamp,tagSurface(new T.MeshBasicMaterial({color:0xffffff}),tags.live),this.lit.length||1);
    this.lamps.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*(this.lit.length||1)),3);
    for(const mesh of [...this.sets.map(s=>s.mesh),this.lamps]){mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);this.root.add(mesh)}
    this.points=new WaterPoints(3*all.length);
    this.time=null;
    this.matrix=new T.Matrix4();this.turn=new T.Quaternion();this.euler=new T.Euler();this.size=new T.Vector3();this.at=new T.Vector3();
  }
  float(sea,camera){
    const now=sea.visualTime??sea.time,dt=this.time===null?0:Math.min(.1,Math.max(0,now-this.time)),{points}=this;
    this.time=now;
    const list=this.all.filter(m=>Math.hypot(m.x-camera.position.x,m.z-camera.position.z)<1500);
    list.forEach((m,k)=>{for(const [i,dx,dz] of [[0,0,0],[1,1.1,0],[2,0,1.1]]){points.x[3*k+i]=m.x+dx;points.z[3*k+i]=m.z+dz}});
    if(list.length)sampleSea(sea,points,3*list.length,1);
    const wind=sea.uniforms?.wind.value??0,dir=sea.uniforms?.windDir.value,push=.0022*wind*wind;
    const pull=(goal,value,speed,k,c)=>speed+dt*((goal-value)*k-speed*c);
    list.forEach((m,k)=>{
      const h=points.h[3*k],sx=(points.h[3*k+1]-h)/1.1,sz=(points.h[3*k+2]-h)/1.1;
      if(!m.set){m.y=h;m.set=true}
      // A bag of air sits on the water and follows every slope.
      m.vy=pull(h,m.y,m.vy,90,13);m.y+=dt*m.vy;
      m.wx=pull(-.9*Math.max(-.7,Math.min(.7,sx))+(dir?dir.x*push:0),m.tx,m.wx,24,2.6);
      m.wz=pull(-.9*Math.max(-.7,Math.min(.7,sz))+(dir?dir.y*push:0),m.tz,m.wz,24,2.6);
      m.tx+=dt*m.wx;m.tz+=dt*m.wz;m.yaw+=dt*.09*sin(now*.23+m.x);
    });
    return now;
  }
  pose(m,lift=0){
    this.euler.set(m.tz,m.yaw,-m.tx,'XZY');
    return this.matrix.compose(this.at.set(m.x,m.y+lift-.05*m.scale,m.z),this.turn.setFromEuler(this.euler),this.size.setScalar(m.scale));
  }
  update(trial,sea,camera){
    const now=this.float(sea,camera),on=flash(now),colour=this.lamps.instanceColor.array;
    for(const {list,mesh} of this.sets){list.forEach((m,i)=>mesh.setMatrixAt(i,this.pose(m)));mesh.instanceMatrix.needsUpdate=true}
    this.lit.forEach((m,i)=>{
      const next=m.gate===trial?.next&&!trial.result;
      this.pose(m);
      this.matrix.compose(this.at.set(m.x-m.tx*m.scale,m.y+m.scale*1.0,m.z-m.tz*m.scale),this.turn,this.size.setScalar(next?1:0));
      this.lamps.setMatrixAt(i,this.matrix);
      colour.set(on?[56,40,16]:[.5,.4,.25],3*i);
    });
    this.lamps.instanceMatrix.needsUpdate=true;this.lamps.instanceColor.needsUpdate=true;
  }
  dispose(){
    this.picture.dispose();
    for(const mesh of [...this.sets.map(s=>s.mesh),this.lamps]){mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()}
  }
}
