// Draws the crew of a boat as bones, from the side, from behind and from above,
// and prints how far hands, wrists and trunk are from comfortable.
//
//   node tools/blender/crew/sketch.mjs --out sketch.png                all boats, fallback stations
//   node tools/blender/crew/sketch.mjs --station path/station.json --id cat --out cat.png
//   options: --steer 0.4 --throttle 1 --boats cat,f1 --slam
import fs from 'node:fs/promises';
import {Vector3} from 'three';
import sharp from 'sharp';
import {fallbackStations,parseStation} from '../../../src/crew/station.js';
import {Rig} from '../../../src/crew/rig.js';
import {Helmsman} from '../../../src/crew/hands.js';
import {names,parentOf} from '../../../src/crew/bones.js';

const args={};
for(let i=2;i<process.argv.length;i++)if(process.argv[i].startsWith('--'))
  args[process.argv[i].slice(2)]=process.argv[i+1]===undefined||process.argv[i+1].startsWith('--')?true:process.argv[++i];
const still={x:0,y:0,z:0,pitch:0,roll:0,twist:0,brace:0,breath:0,gazeYaw:0,gazePitch:0,sway:0};
const state=args.slam?{...still,y:-.1,pitch:.25,brace:1}:still;
const steer=+(args.steer??0),throttle=+(args.throttle??0);

const cell=430,scale=235,colours={L:'#d0453a',R:'#2f8f4e',c:'#24435c'};
const views=[['side, bow left',p=>[p.z,-p.y]],['from behind',p=>[p.x,-p.y]],['from above, bow up',p=>[p.x,p.z]]];

function drawing(station,rigs,title,column){
  const centre=station.crew[0].eye.clone().lerp(station.crew[0].hip,.75);
  let out='';
  views.forEach(([label,flat],row)=>{
    const [cx,cy]=flat(centre),at=p=>{const [u,v]=flat(p);return [column*cell+cell/2+(u-cx)*scale,row*cell+cell/2+(v-cy)*scale]};
    const line=(a,b,colour,width)=>{const [x1,y1]=at(a),[x2,y2]=at(b);return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`};
    const dot=(p,r,colour)=>{const [x,y]=at(p);return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${colour}"/>`};
    out+=`<svg x="${column*cell}" y="${row*cell}" width="${cell}" height="${cell}" viewBox="${column*cell} ${row*cell} ${cell} ${cell}"><rect x="${column*cell}" y="${row*cell}" width="${cell}" height="${cell}" fill="#fff" stroke="#bbb"/>`;
    const w=station.wheel;
    if(w){
      const ring=Array.from({length:41},(_,i)=>new Vector3(Math.cos(i*Math.PI/20),Math.sin(i*Math.PI/20),0).multiplyScalar(w.radius).applyQuaternion(w.turn).add(w.hub));
      if(w.type!=='bar')for(let i=1;i<ring.length;i++)out+=line(ring[i-1],ring[i],'#999',5);
      out+=dot(w.hub,3,'#999');
    }
    for(const l of station.levers)out+=line(l.pivot,l.knob,'#c90',4)+dot(l.knob,5,'#c90');
    out+=line(new Vector3(centre.x-.5,station.sole,centre.z-.9),new Vector3(centre.x+.5,station.sole,centre.z+.6),'#ddd',2);
    for(const {rig} of rigs){
      names.forEach((n,i)=>{
        if(parentOf[i]<1)return;
        const side=/_([LR])$/.exec(n)?.[1]??'c',thin=/\d_/.test(n);
        out+=line(rig.frames[parentOf[i]].at,rig.frames[i].at,colours[side],thin?1.6:5);
      });
      const head=rig.frame.head,top=new Vector3(0,1,0).applyQuaternion(head.turn).multiplyScalar(.17).add(head.at);
      out+=line(head.at,top,colours.c,16);
      for(const s of ['L','R'])out+=dot(rig.frame['hand_'+s].at,3.5,colours[s]);
      if(rig.person.eye)out+=dot(rig.person.eye,4,'#e0f');
      out+=dot(rig.person.hip,4,'#e0f');
    }
    out+=`<text x="${column*cell+10}" y="${row*cell+20}" font-size="15" font-family="Arial" fill="#333">${row?label:title+', '+label}</text></svg>`;
  });
  return out;
}

const sources=args.station?[[args.id??'boat',JSON.parse(await fs.readFile(args.station,'utf8'))]]:
  Object.entries(fallbackStations).filter(([id])=>!args.boats||args.boats.split(',').includes(id));
let svg='';
sources.forEach(([id,data],column)=>{
  const station=parseStation(data,id),rigs=station.crew.map(person=>({rig:new Rig(station,person),man:person.index?null:new Helmsman(station)}));
  for(const {rig,man} of rigs){
    if(man)for(let i=0;i<150;i++)man.step(1/60,{steer,throttle});
    rig.pose(state,man,{throttle});
    const deg=v=>(v*180/Math.PI).toFixed(0).padStart(4),r=rig.report;
    console.log(`${id.padEnd(10)} ${rig.person.role.padEnd(12)} trunk ${(rig.neckRest.distanceTo(rig.person.hip)).toFixed(3)} m (0.49 to 0.565 is natural), lean ${deg(rig.leanRest)}°`+
      ['L','R'].map(s=>` | ${s} short ${(r.reach[s]*1000).toFixed(0).padStart(3)} mm, wrist ${deg(r.wrist[s].bend)}°, forearm ${deg(r.wrist[s].twist)}°`).join(''));
  }
  svg+=drawing(station,rigs,id,column);
});
if(args.out){
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${sources.length*cell}" height="${views.length*cell}">${svg}</svg>`)).png().toFile(args.out);
}
