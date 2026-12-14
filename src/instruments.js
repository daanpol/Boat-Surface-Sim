import * as T from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const $=id=>document.getElementById(id);
const deg=180/Math.PI;
const polar=(cx,cy,r,angle)=>[cx+r*Math.sin(angle/deg),cy-r*Math.cos(angle/deg)];
const line=(a,b)=>'<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'"/>';
const text=(a,v)=>'<text x="'+a[0]+'" y="'+a[1]+'">'+v+'</text>';
export const pad=x=>String(x).padStart(2,'0');
export const clock=t=>pad(Math.floor(t/3600))+':'+pad(Math.floor(t/60)%60)+':'+pad(Math.floor(t)%60);
export const hours=h=>pad(Math.floor(h)%24)+':'+pad(Math.floor(h*60+1e-6)%60);
export function createDials(){
  const gauge=(r,a)=>polar(110,110,r,a);
  const arc='M'+gauge(100,-117)+'A100,100 0 1 1 '+gauge(100,117);
  for(const id of ['arc','arcBack'])$(id).setAttribute('d',arc);
  let ticks='',rose='';
  for(let i=0;i<=60;i++){
    const a=234*i/60-117;
    ticks+=line(gauge(92,a),gauge(i%10?(i%5?88:84):81,a));
    if(i%10===0)ticks+=text(gauge(68,a),i);
  }
  for(let i=0;i<72;i++){
    const p=r=>polar(91,91,r,i*5);
    rose+=line(p(84),p(i%3?80:74));
    if(i%18===0)rose+=text(p(62),'NESW'[i/18]);
  }
  $('ticks').innerHTML=ticks;$('rose').innerHTML=rose;
}
const fwd=new T.Vector3(),side=new T.Vector3(),up=new T.Vector3();
export function readings(body,input,time,drives,env){
  const s=body.stats;
  const coupled=env.interaction!==false;
  fwd.set(0,0,-1).applyQuaternion(body.q);side.set(1,0,0).applyQuaternion(body.q);up.set(0,1,0).applyQuaternion(body.q);
  return {time_s:time,east_m:body.pos.x,north_m:-body.pos.z,cg_height_m:body.pos.y,
    yaw_rate_dps:-body.omega.y*deg,
    turn_rate_radius_m:Math.abs(body.omega.y)*deg>.2?Math.hypot(body.v.x,body.v.z)/Math.abs(body.omega.y):0,
    leg_side_N:drives.telemetry.reduce((t,d)=>t+(d.legSide??0),0),
    drive_yaw_Nm:drives.telemetry.reduce((t,d)=>t+(d.yawMoment??0),0),
    speed_kn:Math.hypot(body.v.x,body.v.z)*1.94384449,
    heading_deg:(Math.atan2(fwd.x,-fwd.z)*deg+360)%360,
    pitch_deg:Math.asin(T.MathUtils.clamp(fwd.y,-1,1))*deg,roll_deg:Math.atan2(-side.y,up.y)*deg,
    draft_m:s.draft,waterline_length_m:s.waterlineLength,waterline_beam_m:s.waterlineBeam,
    wetted_m2:s.wetted,displacement_m3:s.volume,buoyancy_N:s.buoyancy,weight_N:s.weight,
    friction_N:s.friction,pressure_N:s.pressure,slamming_N:s.slamming,
    bow_slam_N:s.bowImpactN??0,bow_peak_N:s.bowPeakN??0,bow_impulse_Ns:s.bowImpulse??0,bow_power_W:s.bowImpactPower??0,
    leeway_deg:s.leeway??0,sway_mps:s.sway??0,surge_mps:s.surge??0,grip_N:s.gripN??0,grip_yaw_Nm:s.gripYaw??0,
    lateral_area_m2:s.sideArea??0,grip_pct:100*(body.grip??1),
    apparent_wind_mps:s.apparentWind??0,wind_bearing_deg:env.windDirection??env.direction,
    air_forward_N:s.airForward??0,air_side_N:s.airSide??0,air_yaw_Nm:s.airYaw??0,air_heel_Nm:s.airHeel??0,
    air_front_m2:s.airFrontArea??0,air_side_m2:s.airSideArea??0,
    air_loads:Number(env.windage!==false),air_cd_front:env.airCdFront??.55,air_cd_aft:env.airCdAft??.6,air_cd_side:env.airCdSide??.9,
    throttle_pct:input.throttle*100,steer_pct:input.steer*100,trim_offset_deg:input.trim,bucket_override:input.bucket,
    thrust_N:drives.telemetry.reduce((t,d,i)=>t+(drives.items[i].type==='ducktail'?0:d.thrust),0),
    Hs_m:env.wave,Tp_s:env.period,choppiness_pct:100*(env.choppiness??.5),wind_mps:env.wind,bearing_deg:env.direction,local_hour:env.hour,
    hull_interaction:Number(coupled),bow_wave_m:coupled?(s.bowWave??0):0,wake_crest_m:coupled?(s.wakeCrest??0):0,wake_trough_m:coupled?(s.wakeTrough??0):0};
}
export function instruments(r,pilot,env){
  const n=r.speed_kn;
  $('knots').textContent=n.toFixed(1);
  $('arc').style.strokeDasharray=Math.min(100,Math.max(1.25,100*n/60))+' 100';
  $('gear').textContent=pilot.held!==null?'HOLD':pilot.input.bucket?'BUCKET DOWN':r.throttle_pct>1?'FORWARD':r.throttle_pct< -1?'REVERSE':'NEUTRAL';
  $('power').textContent=Math.round(r.throttle_pct);
  $('bar').firstElementChild.style.width=Math.abs(r.throttle_pct)+'%';
  $('draft').textContent=r.draft_m.toFixed(2);
  $('pitch').textContent=(Math.round(10*r.pitch_deg)/10).toFixed(1);
  $('roll').textContent=(Math.round(10*r.roll_deg)/10).toFixed(1);
  $('trim').textContent=r.trim_offset_deg.toFixed(1);
  $('rose').setAttribute('transform','rotate('+(-r.heading_deg)+' 91 91)');
  $('hdg').textContent=String(Math.round(r.heading_deg)%360).padStart(3,'0')+'°';
  $('wind').textContent=env.wind.toFixed(1)+' m/s';
  $('wave').textContent=env.wave.toFixed(2)+' m';
  $('tod').textContent=hours(env.hour);
  $('clock').textContent=clock(r.time_s);
}
export function download(data,name,type='application/octet-stream'){
  const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),20000);
}
export class Recorder{
  constructor(){this.reset()}
  reset(){this.samples=[];this.next=0}
  add(r){
    if(r.time_s+1e-5<this.next)return;
    this.samples.push(r);this.next+=.1;
    if(this.samples.length>36000)this.samples.splice(0,100);
  }
  csv(){
    if(!this.samples.length)return;
    const rows=[Object.keys(this.samples[0]).join(',')];
    for(const r of this.samples)rows.push(Object.values(r).map(x=>x.toFixed(5)).join(','));
    download(rows.join('\r\n'),'Keel-trial.csv','text/csv');
  }
  render(c){
    const ctx=c.getContext('2d'),w=c.width,h=c.height;
    const pts=this.samples.slice(-300);
    ctx.clearRect(0,0,w,h);
    const max=Math.max(2,...pts.flatMap(r=>[Math.abs(r.pitch_deg),Math.abs(r.roll_deg)]));
    ctx.lineWidth=1;ctx.strokeStyle='#385269';
    for(let i=0;i<7;i++){const x=i*w/6;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}
    ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();
    ctx.fillStyle='#98aabc';ctx.font='19px Plex';ctx.fillText('±'+max.toFixed(1)+'°',8,20);
    for(const [key,color] of [['roll_deg','#ffbf80'],['pitch_deg','#64edd8']]){
      ctx.lineWidth=3;ctx.strokeStyle=color;ctx.beginPath();
      pts.forEach((v,i)=>ctx.lineTo(w*(1-(pts.length-1-i)/299),h*(.5-.44*v[key]/max)));ctx.stroke();
    }
  }
}

export class Survey{
  constructor(scene,group){
    this.scene=scene;this.group=group;
    this.cage=new T.Group();group.add(this.cage);
    this.marker=new T.Group();group.add(this.marker);
    const direct={depthTest:false,depthWrite:false,transparent:true};
    const dot=new T.Mesh(new T.SphereGeometry(.54,16,12),new T.MeshBasicMaterial({...direct,color:0xffae51}));
    dot.renderOrder=10;this.marker.add(dot);
    const xy=[-2,0,0,2,0,0,0,-2,0,0,2,0,0,0,-2,0,0,2];
    const axis=new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(xy,3)),new T.LineBasicMaterial({...direct,color:0xffcc88}));
    axis.renderOrder=11;this.marker.add(axis);
    this.mat=new LineMaterial({color:0x79ffe9,linewidth:3.2,...direct});
    this.line=new LineSegments2(new LineSegmentsGeometry(),this.mat);
    this.line.renderOrder=8;this.line.frustumCulled=false;scene.add(this.line);
  }
  setup(boat){
    this.cage.children.forEach(c=>{c.geometry.dispose();c.material.dispose()});this.cage.clear();
    const geometry=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(boat.triangles,3));
    geometry.computeVertexNormals();
    const skin=new T.Mesh(geometry,new T.MeshPhongMaterial({color:0x1582a7,side:T.DoubleSide,transparent:true,opacity:.43,depthWrite:false,flatShading:true}));
    const edges=new T.LineSegments(new T.WireframeGeometry(geometry),new T.LineBasicMaterial({color:0x62c5e0,transparent:true,opacity:.27,depthWrite:false}));
    this.cage.add(skin,edges);
    this.marker.scale.setScalar(boat.length*.011);
    this.line.geometry.dispose();
    this.line.geometry=new LineSegmentsGeometry();
    this.line.geometry.setPositions(new Float32Array(boat.triangles.length/9*6));
    this.attr=this.line.geometry.attributes.instanceStart.data;
    this.attr.setUsage(T.DynamicDrawUsage);
  }
  sync(boat,body,xray,showcg){
    boat.group.visible=!xray;this.cage.visible=this.line.visible=xray;
    this.marker.visible=showcg||xray;
    this.marker.position.copy(body.cg);
    if(!xray)return;
    this.attr.array.set(body.waterline);this.attr.needsUpdate=true;
    this.line.geometry.instanceCount=body.waterline.length/6;
  }
}
