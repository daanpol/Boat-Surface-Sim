// Race marks: big inflatable cylinders in pairs, as on the offshore circuit.
// The inner mark of a turn is orange, the outer one yellow, the line has
// chequered ones. Race control flashes the lamps of the next pair.
import * as T from 'three';
import {tags,tagSurface} from '../surface-tag.js';
import {WaterPoints,sampleSea} from '../wave-query.js';

const {sin,cos,PI}=Math;
const across=4,down=4,wide=512,high=256;         // designs in one picture

// One design per tile: ground colour, chevrons towards the racing side, number.
function paint(designs){
  const canvas=document.createElement('canvas');
  canvas.width=across*wide;canvas.height=down*high;
  const pen=canvas.getContext('2d');
  designs.forEach(({kind,label,turn},i)=>{
    pen.save();
    pen.translate((i%across)*wide,Math.floor(i/across)*high);
    pen.beginPath();pen.rect(0,0,wide,high);pen.clip();
    const body={inner:'#e2501a',outer:'#e9b10f',line:'#e9e7e0'}[kind],ink=kind==='line'?'#17191b':'#f2efe6';
    pen.fillStyle=body;pen.fillRect(0,0,wide,high);
    if(kind==='line'){
      pen.fillStyle='#17191b';
      for(let r=0;r<8;r++)for(let c=0;c<16;c++)if((r+c)%2)pen.fillRect(c*32,r*32,32,32);
      pen.fillStyle=body;pen.fillRect(0,84,wide,88);
    }else{
      pen.fillStyle=ink;pen.fillRect(0,64,wide,118);
      pen.fillStyle='#17191b';pen.fillRect(0,64,wide,5);pen.fillRect(0,177,wide,5);
    }
    // The picture goes round the buoy twice, so a number faces every boat.
    pen.font='800 104px "Arial Narrow",Arial,sans-serif';pen.textAlign='center';pen.textBaseline='middle';
    for(let k=0;k<2;k++){
      const x=k*wide/2+66;
      pen.fillStyle='#17191b';pen.fillText(label,x,126);
      pen.fillStyle=kind==='line'?'#17191b':body;
      for(let j=0;j<3&&turn;j++){
        const cx=x+76+j*36,s=turn;
        pen.beginPath();
        pen.moveTo(cx-s*13,84);pen.lineTo(cx+s*3,84);pen.lineTo(cx+s*19,123);pen.lineTo(cx+s*3,162);pen.lineTo(cx-s*13,162);pen.lineTo(cx+s*3,123);
        pen.fill();
      }
    }
    // Salt, scuffs and the grime line of a week in the harbour.
    let seed=17+i*31;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    for(let k=0;k<70;k++){
      pen.fillStyle=`rgba(${rand()<.5?'40,38,30':'245,245,238'},${.02+.07*rand()})`;
      pen.fillRect(rand()*wide,40+rand()*216,2+rand()*5,10+rand()*60);
    }
    const grime=pen.createLinearGradient(0,high,0,high*.78);
    grime.addColorStop(0,'rgba(58,62,40,.75)');grime.addColorStop(1,'rgba(58,62,40,0)');
    pen.fillStyle=grime;pen.fillRect(0,high*.78,wide,high*.22);
    pen.restore();
  });
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return map;
}

// Radius against height. Air pressure rounds the panels between the welds.
function cylinder(){
  const points=[],welds=[-.5,.35,1.2,2.05,2.9],r=1.02;
  points.push(new T.Vector2(.02,-.62),new T.Vector2(.6,-.6),new T.Vector2(.93,-.54));
  for(let i=0;i<4;i++)for(let k=0;k<7;k++){
    const t=k/7,y=welds[i]+(welds[i+1]-welds[i])*t;
    points.push(new T.Vector2(r-.035+.05*Math.sqrt(sin(PI*Math.min(.98,Math.max(.02,t)))),y));
  }
  points.push(new T.Vector2(r-.03,2.9),new T.Vector2(.93,3),new T.Vector2(.72,3.08),new T.Vector2(.36,3.13),new T.Vector2(.02,3.14));
  const g=new T.LatheGeometry(points,40);
  // The picture covers the straight part only. The ends take its border.
  const uv=g.attributes.uv,p=g.attributes.position;
  for(let i=0;i<uv.count;i++)uv.setY(i,Math.min(.985,Math.max(.015,(p.getY(i)+.5)/3.4)));
  return g;
}
// Webbing round the buoy, loops, the lamp post.
function gear(){
  const parts=[];
  for(const y of [.35,2.05]){const g=new T.CylinderGeometry(1.035,1.035,.07,40,1,true);g.translate(0,y,0);parts.push(g)}
  for(let k=0;k<4;k++){
    const g=new T.TorusGeometry(.085,.014,6,12);g.rotateY(PI/2);g.translate(1.12,.35,0);g.rotateY(k*PI/2+.3);parts.push(g);
    const v=new T.BoxGeometry(.012,3.2,.055);v.translate(1.045,1.35,0);v.rotateY(k*PI/2+.3);parts.push(v);
  }
  const post=new T.CylinderGeometry(.03,.05,.42,8);post.translate(0,3.3,0);parts.push(post);
  const foot=new T.CylinderGeometry(.17,.2,.06,12);foot.translate(0,3.15,0);parts.push(foot);
  return merge(parts);
}
function merge(parts){
  const position=[],normal=[],index=[];
  for(const g of parts){
    const base=position.length/3;
    position.push(...g.attributes.position.array);normal.push(...g.attributes.normal.array);
    for(const i of g.index.array)index.push(i+base);
    g.dispose();
  }
  const out=new T.BufferGeometry();
  out.setAttribute('position',new T.Float32BufferAttribute(position,3));
  out.setAttribute('normal',new T.Float32BufferAttribute(normal,3));
  out.setIndex(index);
  return out;
}

// Where the buoys of a course lie. An opening of a bridge has them on its
// approach, unless the bridge before it is so near that they would be in the way.
export function markPlaces(gates){
  const places=[];
  gates.forEach((g,index)=>{
    const before=gates[(index+gates.length-1)%gates.length],next=gates[(index+1)%gates.length];
    const tight=g.clear<g.half,shift=tight?-95:0,room=tight?24:g.half;
    if(tight&&Math.hypot(g.x-before.x,g.z-before.z)<300)return;
    const bend=g.dx*next.dz-g.dz*next.dx;       // positive: the course turns to starboard
    for(const side of [-1,1]){                 // -1 port, 1 starboard
      const x=g.x+g.dx*shift-side*g.dz*room,z=g.z+g.dz*shift+side*g.dx*room;
      const inner=Math.abs(bend)<.03?side<0:side*bend>0;
      places.push({index,x,z,side,kind:index===0?'line':inner?'inner':'outer',turn:-side});
    }
  });
  return places;
}

const flash=t=>{const p=t%1.2;return p<.07||p>.2&&p<.27};

export class RaceMarks{
  constructor(course){
    // Watercraft and tunnel boats race round smaller ones than the offshore fleet.
    const size=this.size=course.markSize??1;
    const places=this.places=markPlaces(course.gates),n=places.length;
    const designs=[],tile=places.map(({kind,index,turn})=>{
      const label=index?String(index):'S',key=kind+label+turn;
      let i=designs.findIndex(d=>d.key===key);
      // Sixteen designs fit. Later marks share those of the first turns.
      if(i<0&&designs.length<across*down)i=designs.push({key,kind,label,turn})-1;
      return i<0?designs.findIndex(d=>d.kind===kind&&d.turn===turn):i;
    });
    this.root=new T.Group();this.root.name='Race marks';
    this.picture=paint(designs);
    const skin=new T.MeshStandardMaterial({map:this.picture,roughness:.42,metalness:0});
    skin.onBeforeCompile=shader=>{
      shader.vertexShader='attribute vec2 design;\n'+shader.vertexShader.replace('#include <uv_vertex>',
        `#include <uv_vertex>\nvMapUv=(vec2(fract(uv.x*.99999),uv.y-1.)*vec2(1.,1.)+vec2(design.x,-design.y))/vec2(${across}.,${down}.)+vec2(0.,1.);`);
    };
    skin.customProgramCacheKey=()=>'race-mark';
    tagSurface(skin,tags.land);
    const body=cylinder(),design=new Float32Array(2*n);
    tile.forEach((t,i)=>design.set([t%across,Math.floor(t/across)],2*i));
    body.setAttribute('design',new T.InstancedBufferAttribute(design,2));
    this.bodies=new T.InstancedMesh(body,skin,n);
    this.gear=new T.InstancedMesh(gear(),tagSurface(new T.MeshStandardMaterial({color:0x23262a,roughness:.7}),tags.land),n);
    const lamp=new T.SphereGeometry(.11,12,8);lamp.translate(0,3.55,0);
    this.lamps=new T.InstancedMesh(lamp,tagSurface(new T.MeshBasicMaterial({color:0xffffff}),tags.live),n);
    this.lamps.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*n),3);
    for(const mesh of [this.bodies,this.gear,this.lamps]){
      mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.castShadow=mesh!==this.lamps;mesh.receiveShadow=mesh!==this.lamps;
      this.root.add(mesh);
    }
    this.gear.userData.mirror=false;
    this.state=places.map(({x,z,side},i)=>({y:0,vy:0,tx:0,tz:0,wx:0,wz:0,yaw:i*2.4,x,z}));
    this.points=new WaterPoints(3*n);
    this.time=null;
  }
  update(trial,sea,camera){
    const now=sea.visualTime??sea.time,dt=this.time===null?0:Math.min(.1,Math.max(0,now-this.time));
    this.time=now;
    const {places,state,points}=this,eye=camera.position,near=[],reach=1.3*this.size;
    places.forEach((p,i)=>{if(Math.hypot(p.x-eye.x,p.z-eye.z)<1600)near.push(i)});
    near.forEach((i,k)=>{
      const {x,z}=places[i];
      points.x[3*k]=x;points.z[3*k]=z;
      points.x[3*k+1]=x+reach;points.z[3*k+1]=z;
      points.x[3*k+2]=x;points.z[3*k+2]=z+reach;
    });
    if(near.length)sampleSea(sea,points,3*near.length,0);
    const wind=sea.uniforms?.wind.value??0,dir=sea.uniforms?.windDir.value,lean=.0016*wind*wind;
    near.forEach((i,k)=>{
      const s=state[i],h=points.h[3*k];
      const sx=Math.max(-.6,Math.min(.6,(points.h[3*k+1]-h)/reach)),sz=Math.max(-.6,Math.min(.6,(points.h[3*k+2]-h)/reach));
      if(!dt&&!s.set){s.y=h;s.set=true}
      // A light drum follows the water almost at once and rocks like a pendulum.
      const pull=(target,value,speed,k,c)=>speed+dt*((target-value)*k-speed*c);
      s.vy=pull(h,s.y,s.vy,60,11);s.y+=dt*s.vy;
      const ax=-sx*.8+(dir?dir.x*lean:0),az=-sz*.8+(dir?dir.y*lean:0);
      s.wx=pull(ax,s.tx,s.wx,16,2.2);s.wz=pull(az,s.tz,s.wz,16,2.2);
      s.tx+=dt*s.wx;s.tz+=dt*s.wz;
      s.yaw+=dt*.05*sin(now*.21+i*1.7);
    });
    const m=this.matrix??=new T.Matrix4(),q=this.turn??=new T.Quaternion(),e=this.euler??=new T.Euler(),one=this.one??=new T.Vector3().setScalar(this.size),p=this.at??=new T.Vector3();
    const on=flash(now),colour=this.lamps.instanceColor.array;
    places.forEach((place,i)=>{
      const s=state[i];
      e.set(s.tz,s.yaw,-s.tx,'XZY');
      m.compose(p.set(place.x,s.y,place.z),q.setFromEuler(e),one);
      for(const mesh of [this.bodies,this.gear,this.lamps])mesh.setMatrixAt(i,m);
      const lit=place.index===trial?.next&&!trial.result&&on;
      colour.set(lit?[52,38,16]:[.5,.42,.3],3*i);
    });
    for(const mesh of [this.bodies,this.gear,this.lamps])mesh.instanceMatrix.needsUpdate=true;
    this.lamps.instanceColor.needsUpdate=true;
  }
  dispose(){
    this.picture.dispose();
    for(const mesh of [this.bodies,this.gear,this.lamps]){mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()}
  }
}
