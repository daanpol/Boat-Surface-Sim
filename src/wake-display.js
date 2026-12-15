import {Vector3} from 'three';
const p=new Vector3(),sample={};
const points=new Float32Array(257);
const fmt=x=>(Math.abs(x)<.005?'0.00':(x>0?'+':'−')+Math.abs(x).toFixed(2))+' m';

// Plot the signed hull contribution, excluding the incident swell, along the
// centreline from the bow to one hull length aft of the transom. The readouts
// show the deepest point anywhere on the patch and the local bow rise.
export function wakeDisplay(field,group,boat,body){
  document.getElementById('troughValue').textContent=fmt(field.stats.trough);
  document.getElementById('crestValue').textContent=fmt(field.active?body.stats.bowWave:0);
  const peak=body.stats.bowPeakN??0;
  document.getElementById('bowPeak').textContent=(peak*.001).toFixed(1)+' kN';
  document.getElementById('loadLine').classList.toggle('hit',peak>.25*body.mass*9.80665);
  const c=document.getElementById('wakeGraph'),ctx=c.getContext('2d');
  if(!ctx)return;
  const w=c.width,h=c.height;
  const scale=.43*h/Math.max(.05,field.stats.crest,-field.stats.trough);
  for(let i=0;i<points.length;i++){
    p.set(0,0,(2*i/(points.length-1)-.5)*boat.length).applyQuaternion(group.quaternion).add(group.position);
    sample.h=sample.vx=sample.vy=sample.vz=0;
    points[i]=h*.5-scale*field.add(p.x,p.z,sample).h;
  }
  ctx.clearRect(0,0,w,h);
  ctx.strokeStyle='#a5c9e475';ctx.lineWidth=1.5;
  ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.moveTo(w/2,4);ctx.lineTo(w/2,h-4);ctx.stroke();
  for(let j=0;j<2;j++){
    ctx.save();ctx.beginPath();ctx.rect(0,j*h/2,w,h/2);ctx.clip();
    ctx.beginPath();ctx.moveTo(0,points[0]);
    for(let i=1;i<points.length;i++)ctx.lineTo(i*w/(points.length-1),points[i]);
    ctx.lineWidth=3.5;ctx.strokeStyle=j?'#8dc6ff':'#ffaf7c';ctx.stroke();
    ctx.lineTo(w,h/2);ctx.lineTo(0,h/2);ctx.closePath();
    ctx.fillStyle=j?'#4c94ff66':'#ff9b644f';ctx.fill();ctx.restore();
  }
}
