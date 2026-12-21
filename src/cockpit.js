import * as T from 'three';
import {driveMix} from './sound.js';

const tau=Math.PI*2;
const dials={
  roll:['HEEL','°',-45,45],trim:['TRIM','°',-15,15],speed:['SPEED','KNOTS',0,80],
  rpm:['RPM','× 1000',0,8],heading:['COURSE','°',0,360],pitch:['PITCH','°',-30,30],
  throttle:['POWER','%',-100,100]
};
const engineDials={rpm:['RPM','× 1000',0,8],load:['LOAD','%',0,100],thrust:['THRUST','kN',0,40],
  power:['POWER','HP',0,1200],wet:['PROP','WET %',0,100],trimDrive:['TRIM','°',-20,20],
  command:['DEMAND','%',-100,100]};
for(const end of ['P','S'])for(const [kind,[title,...scale]] of Object.entries(engineDials)){
  dials[kind+end]=[title+' '+end,...scale];
}
function sampleEngines(s,drives,input,boat){
  for(const [index,suffix] of [[0,'P'],[1,'S']]){
    const item=drives.items[index],t=drives.telemetry[index],live=item?.enabled;
    const motor=live?Object.values(driveMix({items:[item],telemetry:[t]},input,boat))[0]:null;
    const hp=live?Math.abs(t?.shaftWatts??0)/745.6998715822702:0;
    s['rpm'+suffix]=Math.round((motor?.rpm??0)/10)*10;
    s['power'+suffix]=Math.round(hp);
    s['thrust'+suffix]=live?Math.round(Math.abs(t?.thrust??0)/100)/10:0;
    s['wet'+suffix]=live?Math.round((t?.immersion??0)*100):0;
    s['load'+suffix]=Math.round(hp*100/Math.max(1,item?.hp??t?.ratedHp??1));
    s['trimDrive'+suffix]=live?Math.round((item.trim||0)+input.trim):0;
    s['command'+suffix]=live?s.throttle:0;
  }
}
function compassCard(ctx,s){
  ctx.fillStyle='#0a1116';ctx.beginPath();ctx.arc(128,128,128,0,tau);ctx.fill();
  ctx.save();ctx.translate(128,128);ctx.rotate(-s.heading*tau/360);
  for(let i=0;i<72;i++){
    ctx.fillStyle=i===0?'#ff8141':'#fff3dc';ctx.fillRect(-1,-119,2,i%6?9:21);
    if(!(i%6))label(ctx,i%18?i*5:['N','E','S','W'][i/18],0,-79,19,ctx.fillStyle);
    ctx.rotate(tau/72);
  }
  ctx.restore();
}
const font='Arial, sans-serif';
function label(ctx,text,x,y,size,color,align='center',weight=600){
  ctx.fillStyle=color;ctx.font=weight+' '+size+'px '+font;
  ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(text,x,y);
}
function arc(ctx,x,y,r,start,end,color,width){
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
  ctx.arc(x,y,r,start,end);ctx.stroke();
}
function dial(ctx,kind,state,classic,lit){
  const [title,unit,min,max]=dials[kind],value=(state[kind]??0)/(kind.startsWith('rpm')?1000:1);
  const c=128,ink=classic?'#13262b':'#f0f3f2',needle=lit?'#ff643e':'#d3331b';
  const face=ctx.createRadialGradient(c,105,4,c,c,125);
  face.addColorStop(0,classic?'#fff5d6':'#26333a');
  face.addColorStop(1,classic?'#c3b699':'#0a1018');
  ctx.fillStyle=face;ctx.beginPath();ctx.arc(c,c,128,0,tau);ctx.fill();
  const sweep=4.8,start=-Math.PI*.5-sweep*.5;
  arc(ctx,c,c,117,start,start+sweep,ink,2);
  if(kind.startsWith('rpm'))arc(ctx,c,c,114,start+sweep*.76,start+sweep,needle,6);
  const steps=kind==='heading'?6:8;
  for(let i=0;i<=steps*5;i++){
    const a=start+sweep*i/(steps*5),x=Math.cos(a),y=Math.sin(a);
    const major=i%5===0;
    ctx.strokeStyle=ink;ctx.lineWidth=major?3.8:1.75;
    ctx.beginPath();ctx.moveTo(c+116*x,c+116*y);ctx.lineTo(c+(major?99:108)*x,c+(major?99:108)*y);ctx.stroke();
    if(major)label(ctx,Math.round(min+(max-min)*i/(steps*5)),c+82*x,c+82*y,18,ink);
  }
  label(ctx,title,c,85,13,ink);
  label(ctx,unit,c,156,12,ink);
  ctx.fillStyle=classic?'#343a37':'#00090e';ctx.fillRect(84,181,88,31);
  label(ctx,kind==='speed'?value.toFixed(1):kind.startsWith('rpm')?value.toFixed(2):Math.round(value),c,198,23,lit?'#95ffe1':'#fff3d4');
  ctx.save();ctx.translate(c,c);ctx.rotate(start+sweep*T.MathUtils.clamp((value-min)/(max-min),0,1));
  ctx.fillStyle=needle;ctx.beginPath();ctx.moveTo(-26,-6);ctx.lineTo(112,0);ctx.lineTo(-26,6);ctx.fill();ctx.restore();
  arc(ctx,c,c,9,0,tau,'#747f83',6);arc(ctx,c,c,4,0,tau,'#162123',8);
}
function panel(ctx,kind,s,w,h,night){
  const nav=kind==='nav',race=kind==='race';
  const main=nav?s.heading.toString().padStart(3,'0')+'°':s.speed.toFixed(1);
  const color=night?'#ffb676':nav?'#68d1ff':'#55f2d2';
  ctx.save();ctx.scale(w/560,h/268);
  ctx.fillStyle='#061521';ctx.fillRect(0,0,560,268);
  ctx.fillStyle='#153040';ctx.fillRect(0,0,560,44);
  label(ctx,nav?'HDG   /   TRUE':race?'SOG   /   KNOTS':'SPEED   /   KN',20,24,21,color,'left');
  label(ctx,s.throttle<0?'REV':s.throttle>0?'FWD':'N',531,24,22,s.throttle<0?'#ff8864':color,'right');
  if(nav){
    for(let i=-6;i<=6;i++){
      const x=276+i*41;
      ctx.fillStyle=color;ctx.fillRect(x,50,2,i%2?7:13);
      if(!(i%2))label(ctx,(s.heading+5*i+360)%360,x,79,17,'#adc1c8');
    }
    label(ctx,main,280,143,105,'#f2fcff');
  }else{
    for(let i=0;i<35;i++){
      ctx.fillStyle=i/35<s.rpm/s.max?(i>=30?'#ff7854':color):'#254353';
      ctx.fillRect(19+i*15,56,11,23);
    }
    label(ctx,main,17,144,106,'#f3fbff','left',700);
    label(ctx,s.rpm,538,126,51,color,'right');
    label(ctx,'RPM',534,174,22,'#adc2cd','right');
  }
  ctx.fillStyle='#153242';ctx.fillRect(0,208,560,60);
  const bottom=nav?['HEEL  '+s.roll+'°','PITCH  '+s.pitch+'°']:
    [race?'HDG  '+s.heading+'°':'TRIM  '+s.trim+'°','THR  '+s.throttle+'%'];
  label(ctx,bottom[0],20,239,27,'#f1f8fb','left');label(ctx,bottom[1],539,239,27,color,'right');
  ctx.restore();
}

export function makeGauge(kind,geo,info){
  const [x,y,w,h]=info.screens[kind],v=geo.attributes.position;
  const uv=new T.BufferAttribute(new Float32Array(v.count*2),2);
  for(let i=0;i<v.count;i++)uv.setXY(i,.5+(v.getX(i)-x)/w,.5+(v.getY(i)-y)/h);
  geo.setAttribute('uv',uv);
  const canvas=document.createElement('canvas'),card=kind.startsWith("card"),analog=card||!!dials[kind];
  canvas.width=analog?256:560;canvas.height=analog?256:268;
  const ctx=canvas.getContext('2d'),texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  const mat=new T.MeshBasicMaterial({map:texture,alphaTest:.5,toneMapped:false});
  let previous,illumination;
  return {mat,update(s,night){
    const value=card?s.heading:analog?s[kind]??0:[s.speed,s.heading,s.rpm,s.throttle,s.trim,s.roll,s.pitch].join('/');
    if(previous===value&&illumination===night)return;
    previous=value;illumination=night;
    mat.color.setScalar(night?.56:1);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if(card)compassCard(ctx,s);
    else if(analog)dial(ctx,kind,s,info.style==='ivory',night);
    else panel(ctx,kind,s,canvas.width,canvas.height,night);
    texture.needsUpdate=true;
  }};
}

export function cockpit(id,nodes,screens,info){
  const wheel=nodes.Steering,lever=nodes.Throttle;
  const jet=id==='pwc',q=wheel.quaternion.clone();
  if(jet)wheel.attach(lever);
  const rest=lever.quaternion.clone(),forward=new T.Vector3(),side=new T.Vector3();
  const state={speed:0,heading:0,roll:0,pitch:0,rpm:0,max:6000,trim:0,throttle:0};
  const paint=night=>{for(const gauge of screens)gauge.update(state,night)};
  paint(false);
  let stamp=-1;
  const indicators=nodes.TrimIndicators,origin=indicators?.position.clone();
  return {eye:info.eye,state,wheel,lever,update(body,input,drives,boat,env,time,helm){
    wheel.quaternion.copy(q);
    if(jet)wheel.rotateY(-input.steer*.52);
    else wheel.rotateZ(-input.steer*(info.style==='race'?1.39:3.85));
    lever.quaternion.copy(rest);
    if(jet)lever.rotateX(.64*input.throttle);
    else lever.rotateX(-.76*input.throttle);
    if(indicators){
      indicators.position.copy(origin);
      indicators.translateY(.066*T.MathUtils.clamp(input.trim/20,-1,1));
      nodes.Shift.rotation.x=-.18-(Math.abs(input.throttle)<.015?0:Math.sign(input.throttle)*.34);
    }
    // Instruments update in sim time. External views need fewer texture uploads.
    if(time>=stamp&&time-stamp<(helm?1/30:.18)&&state.throttle===Math.round(input.throttle*100)&&state.trim===Math.round(input.trim))return;
    stamp=time;
    forward.set(0,0,-1).applyQuaternion(body.q);side.set(1,0,0).applyQuaternion(body.q);
    const motor=Object.values(driveMix(drives,input,boat)).sort((a,b)=>b.power-a.power)[0];
    state.rpm=Math.round((motor?.rpm??0)/10)*10;state.max=motor?.profile.max??6000;
    state.speed=Math.round(Math.hypot(body.v.x,body.v.z)*19.4384449)/10;
    state.heading=(Math.round(Math.atan2(forward.x,-forward.z)*180/Math.PI)+360)%360;
    state.roll=Math.round(Math.atan2(-side.y,1-2*(body.q.x**2+body.q.z**2))*180/Math.PI);
    state.pitch=Math.round(Math.asin(T.MathUtils.clamp(forward.y,-1,1))*180/Math.PI);
    state.trim=Math.round(input.trim);state.throttle=Math.round(input.throttle*100);
    if(id==='warpath')sampleEngines(state,drives,input,boat);
    paint(env.hour<6||env.hour>=18);
  }};
}
