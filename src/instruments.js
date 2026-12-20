import {seaState} from './wave-settings.js';
import {PilotLog} from './pilot-log.js';
import {ratedHorsepower,bollardThrust,HP_WATTS} from './drives.js';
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
let fullScale=60;
export function createDials(knots=60){
  fullScale=knots;
  const gauge=(r,a)=>polar(110,110,r,a);
  const arc='M'+gauge(100,-117)+'A100,100 0 1 1 '+gauge(100,117);
  for(const id of ['arc','arcBack'])$(id).setAttribute('d',arc);
  let ticks='',rose='';
  for(let i=0;i<=60;i++){
    const a=234*i/60-117;
    ticks+=line(gauge(92,a),gauge(i%10?(i%5?88:84):81,a));
    if(i%10===0)ticks+=text(gauge(68,a),i*fullScale/60);
  }
  for(let i=0;i<72;i++){
    const p=r=>polar(91,91,r,i*5);
    rose+=line(p(84),p(i%3?80:74));
    if(i%18===0)rose+=text(p(62),'NESW'[i/18]);
  }
  $('ticks').innerHTML=ticks;$('rose').innerHTML=rose;
}
const fwd=new T.Vector3(),side=new T.Vector3(),up=new T.Vector3();
// Sum signed propulsor loads along their individual axes. Foils, rudders
// and appendage drag are excluded. Compare static and running thrust
// separately, since speed, ventilation and buckets affect the latter.
export function propulsionTotals(drives,rho=1025){
  let rated=0,watts=0,staticN=0,thrust=0,legacy=0;
  drives.items.forEach((unit,i)=>{
    if(!unit.enabled||unit.type==='ducktail')return;
    if(unit.hp===undefined)legacy++;
    rated+=ratedHorsepower(unit);
    staticN+=bollardThrust(unit,drives.boat,rho);
    const t=drives.telemetry[i];
    watts+=t?.shaftWatts??0;
    thrust+=t?.thrust??0;
  });
  return {rated_hp:rated,shaft_hp:watts/HP_WATTS,shaft_kW:watts*.001,
    static_thrust_N:staticN,thrust_N:thrust,direct_force_drives:legacy};
}
export function readings(body,input,time,drives,env){
  const s=body.stats,state=seaState(env);
  const coupled=env.interaction!==false;
  fwd.set(0,0,-1).applyQuaternion(body.q);side.set(1,0,0).applyQuaternion(body.q);up.set(0,1,0).applyQuaternion(body.q);
  return {time_s:time,east_m:body.pos.x,north_m:-body.pos.z,cg_height_m:body.pos.y,
    ...body.neck?.loads,
    yaw_rate_dps:-body.omega.y*deg,
    turn_rate_radius_m:Math.abs(body.omega.y)*deg>.2?Math.hypot(body.v.x,body.v.z)/Math.abs(body.omega.y):0,
    leg_side_N:drives.telemetry.reduce((t,d)=>t+(d.legSide??0),0),
    drive_yaw_Nm:drives.telemetry.reduce((t,d)=>t+(d.yawMoment??0),0),
    drive_heel_Nm:drives.heelMoment??0,grip_heel_Nm:s.gripHeel??0,
    speed_kn:Math.hypot(body.v.x,body.v.z)*1.94384449,
    heading_deg:(Math.atan2(fwd.x,-fwd.z)*deg+360)%360,
    pitch_deg:Math.asin(T.MathUtils.clamp(fwd.y,-1,1))*deg,roll_deg:Math.atan2(-side.y,up.y)*deg,
    draft_m:s.draft,waterline_length_m:s.waterlineLength,waterline_beam_m:s.waterlineBeam,
    ...(body.referenceSpeed?{
      reference_lwl_m:body.designWaterline,planing_reference_kn:body.referenceSpeed*1.94384449,
      length_froude:s.froude,planing_lift_N:s.planingLift,hump_drag_N:s.waveDrag,
      entry_from_bow_m:s.forwardContactZ==null?null:body.length*.5+s.forwardContactZ,
      on_plane:Number(!!s.onPlane)
    }:{}),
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
    ...propulsionTotals(drives,body.rho),
    Hs_m:state.wave,Tp_s:state.period,choppiness_pct:100*state.choppiness,wind_mps:env.wind,bearing_deg:state.direction,local_hour:env.hour,
    hull_interaction:Number(coupled),bow_wave_m:coupled?(s.bowWave??0):0,wake_crest_m:coupled?(s.wakeCrest??0):0,wake_trough_m:coupled?(s.wakeTrough??0):0,
    water_depth_m:s.depth??null,under_keel_m:s.clearance??null,grounded:Number(!!s.grounded),
    ground_load_N:s.groundN??0,shallow_drag_N:s.shallowDragN??0,squat_N:s.squatN??0,
    ...(s.tunnelGap===undefined?{}:{
      ground_effect:Number(env.groundEffect!==false&&env.windage!==false),tunnel_clearance_m:s.tunnelGap,
      tunnel_lift_N:s.tunnelLift,tunnel_drag_N:s.tunnelDrag,tunnel_pitch_Nm:s.tunnelPitch,tunnel_roll_Nm:s.tunnelRoll
    }),
    ...(body.foils?{
      deck_incidence_deg:s.deckAlpha??0,deck_lift_N:s.deckLift??0,deck_pitch_Nm:s.deckPitch??0,
      tail_lift_N:s.tailLift??0,tail_pitch_Nm:s.tailPitch??0,pitch_rate_dps:body.omega.dot(side)*deg,
      flap_deg:s.flapDeg,flap_incidence_deg:s.flapAlpha,flap_lift_N:s.flapLift,
      flap_drag_N:s.flapDrag,flap_pitch_Nm:s.flapPitch,
      fin_area_m2:s.finArea,fin_side_N:s.finSide,fin_vertical_N:s.finVertical,
      fin_drag_N:s.finDrag,fin_yaw_Nm:s.finYaw
    }:{})};
}
export function instruments(r,pilot,env){
  const n=r.speed_kn;
  $('knots').textContent=n.toFixed(1);
  $('arc').style.strokeDasharray=Math.min(100,Math.max(1.25,100*n/fullScale))+' 100';
  $('gear').textContent=pilot.held!==null?'HOLD':pilot.input.bucket?'BUCKET DOWN':r.throttle_pct>1?'FORWARD':r.throttle_pct< -1?'REVERSE':'NEUTRAL';
  $('regime').textContent=r.length_froude==null||!r.wetted_m2?'':r.on_plane?'PLANING':
    r.length_froude>.4?'PRE-PLANING':'DISPLACEMENT';
  $('power').textContent=Math.round(r.throttle_pct);
  $('shaftPower').textContent=(r.direct_force_drives?'≈ ':'')+Math.round(r.shaft_hp).toLocaleString('en-GB')+' hp';
  $('driveForce').textContent=Math.round(r.thrust_N).toLocaleString('en-GB')+' N';
  $('bar').firstElementChild.style.width=Math.abs(r.throttle_pct)+'%';
  $('draft').textContent=r.draft_m.toFixed(2);
  $('pitch').textContent=(Math.round(10*r.pitch_deg)/10).toFixed(1);
  $('roll').textContent=(Math.round(10*r.roll_deg)/10).toFixed(1);
  $('trim').textContent=r.trim_offset_deg.toFixed(1);
  $('rose').setAttribute('transform','rotate('+(-r.heading_deg)+' 91 91)');
  $('hdg').textContent=String(Math.round(r.heading_deg)%360).padStart(3,'0')+'°';
  $('wind').textContent=env.wind.toFixed(1)+' m/s';
  $('wave').textContent=r.Hs_m.toFixed(2)+' m';
  $('tod').textContent=hours(env.hour);
  $('clock').textContent=clock(r.time_s);
  const bed=$('groundReadout');
  bed.hidden=r.water_depth_m==null;
  if(!bed.hidden){
    const state=r.grounded?'Grounded':'Afloat';
    bed.classList.toggle('grounded',!!r.grounded);
    if($('groundState').textContent!==state)$('groundState').textContent=state;
    $('groundDepth').textContent=r.water_depth_m.toFixed(2)+' m';
    $('groundClearance').textContent=r.under_keel_m==null?'—':r.under_keel_m.toFixed(2)+' m';
    $('groundLoad').textContent=(r.ground_load_N*.001).toFixed(2)+' kN';
    $('groundLoad').hidden=!r.grounded;
  }
}
export function download(data,name,type='application/octet-stream'){
  const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),20000);
}

// 4096² points produce roughly 1.6 GB of CSV, beyond a single JS string.
// Each part gets its own header. Keep the existing units, row order and
// precision, with at most 8192 formatted samples alive at a time.
const wakeHeader='time_s,east_m,north_m,incident_m,hull_change_m,surface_m,hull_east_m_s,hull_north_m_s,hull_up_m_s';
export function* wakeGridChunks(sea,time,start=0,end=sea.interaction.rect.w**2){
  const field=sea.interaction,{x,y,z:step,w:n}=field.rect;
  const t=time.toFixed(6),sample={};
  const east=Array.from({length:n},(_,i)=>x+step*(i-n/2));
  const prefixes=east.map(value=>t+','+value.toFixed(7)+',');
  for(let base=start;base<end;base+=8192){
    const stop=Math.min(end,base+8192);
    const rows=[base===start?wakeHeader:''];
    let south,north;
    for(let i=base;i<stop;i++){
      const col=i%n;
      if(i===base||!col){
        south=y+step*(Math.floor(i/n)-n/2);
        north=(-south).toFixed(7);
      }
      const h=sea.sample(east[col],south,sample).h,delta=field.height[i];
      rows.push(prefixes[col]+north+','+(h-delta).toFixed(7)+','+delta.toFixed(7)+','+h.toFixed(7)+','+
        field.east[i].toFixed(7)+','+(-field.south[i]).toFixed(7)+','+field.vertical[i].toFixed(7));
    }
    yield rows.join('\r\n');
  }
}

export async function exportWakeGrid(sea,time,{notify,showDialog,closeDialog}){
  if(!sea.interaction.active){notify('No hull waves at this instant.');return}
  const count=sea.interaction.rect.w**2,name='Keel-wake.csv';
  if(count<=256**2){
    download(new Blob([...wakeGridChunks(sea,time)]),name,'text/csv');
    return;
  }
  // The dialog freezes the physics clock and all four hull fields. Hold
  // the current incident grid even if an external readback arrives later.
  const snapshot=Object.create(sea);
  snapshot.grid=sea.grid;
  showDialog('Export wake grid',`
    <p id="wakeExportStatus">Trial paused at ${time.toFixed(3)} s · ${count.toLocaleString('en-GB')} points</p>
    <progress id="wakeExportProgress" aria-label="Export progress" max="${count}" value="0" style="width:100%;accent-color:var(--a)"></progress>
    <button class="primary" id="wakeExportNext" hidden></button>
    <button class="soft" id="wakeExportCancel">Cancel</button>`);
  const modal=$('modal'),status=$('wakeExportStatus'),progress=$('wakeExportProgress'),next=$('wakeExportNext');
  $('wakeExportCancel').onclick=closeDialog;
  const active=()=>modal.open&&progress.isConnected;
  let writer;
  try{
    const partSize=1024**2;
    if(count>partSize&&typeof globalThis.showSaveFilePicker==='function'){
      try{
        const handle=await globalThis.showSaveFilePicker({suggestedName:name,
          types:[{description:'CSV',accept:{'text/csv':['.csv']}}]});
        writer=await handle.createWritable();
      }catch(error){
        // Embedded viewers may expose the method but disallow the picker.
        // A user cancellation must stop the export.
        if(error.name!=='SecurityError')throw error;
      }
    }
    // On browsers without a file stream, bound the browser-managed Blob
    // too. Each new part requires a deliberate click to start its download.
    const parts=writer?1:Math.ceil(count/partSize);
    for(let part=0;part<parts;part++){
      const start=part*partSize,end=writer?count:Math.min(count,start+partSize);
      const chunks=[];
      let written=start;
      for(const chunk of wakeGridChunks(snapshot,time,start,end)){
        if(!active())return;
        if(writer)await writer.write(chunk);
        else chunks.push(new Blob([chunk]));
        written=Math.min(end,written+8192);
        progress.value=written;
        status.textContent='Trial paused · '+Math.floor(100*written/count)+'% of '+count.toLocaleString('en-GB')+' points';
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!active())return;
      }
      if(writer){
        await writer.close();writer=null;
      }else{
        if(parts>1){
          status.textContent='Trial paused. This browser saves the full grid in '+parts+' CSV files with matching columns.';
          next.textContent='Download part '+(part+1)+' of '+parts;
          next.hidden=false;
          await new Promise(resolve=>{
            modal.addEventListener('close',resolve,{once:true});
            next.onclick=()=>{modal.removeEventListener('close',resolve);resolve()};
          });
          if(!active())return;
          next.hidden=true;
        }
        download(new Blob(chunks),parts===1?name:'Keel-wake-'+pad(part+1)+'-of-'+pad(parts)+'.csv','text/csv');
      }
    }
  }catch(error){
    if(active()&&error.name!=='AbortError')notify('Wake export failed. '+error.message);
  }finally{
    if(writer)await writer.abort().catch(()=>{});
    if(active())closeDialog();
  }
}
export class Recorder{
  constructor(){this.reset()}
  reset(){this.samples=[];this.next=0;this.pilot=new PilotLog()}
  pilotCSV(){
    download(new Blob([...this.pilot.chunks()]),'Keel-pilot-60Hz.csv','text/csv');
  }
  add(r){
    // Also retain brief strikes and release between the 10 Hz samples.
    if(r.time_s+1e-5>=this.next)this.next+=.1;
    else if(r.grounded===this.samples.at(-1)?.grounded)return;
    this.samples.push(r);
    if(this.samples.length>36000)this.samples.splice(0,100);
  }
  csv(){
    if(!this.samples.length)return;
    const rows=[Object.keys(this.samples[0]).join(',')];
    for(const r of this.samples)rows.push(Object.values(r).map(x=>x==null?'':x.toFixed(5)).join(','));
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
