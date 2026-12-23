// The pose of the game as JSON for the Blender scripts, so that clothes and
// hands are modelled in the position they are used in.
//
//   node tools/blender/crew/pose.mjs --boat warpath [--person 0] [--steer 0] [--throttle 0] [--station file.json]
//   node tools/blender/crew/pose.mjs --rest          the upright figure
//
// Output: {names, frames: [[x,y,z, qx,qy,qz,qw], ...], wheel, levers, person} in simulator axes.
import fs from 'node:fs/promises';
import {fallbackStations,parseStation} from '../../../src/crew/station.js';
import {Rig} from '../../../src/crew/rig.js';
import {Helmsman} from '../../../src/crew/hands.js';
import {names,bones} from '../../../src/crew/bones.js';

const args={};
for(let i=2;i<process.argv.length;i++)if(process.argv[i].startsWith('--'))
  args[process.argv[i].slice(2)]=process.argv[i+1]===undefined||process.argv[i+1].startsWith('--')?true:process.argv[++i];
const row=({at,turn})=>[...at.toArray(),...turn.toArray()].map(v=>+v.toFixed(6));
const out={names};
if(args.rest)out.frames=names.map(n=>row(bones[n]));
else{
  const id=args.boat??'warpath',data=args.station?JSON.parse(await fs.readFile(args.station,'utf8')):fallbackStations[id];
  const station=parseStation(data,id),person=station.crew[+(args.person??0)],rig=new Rig(station,person,{glove:+(args.glove??.0016)});
  const man=person.role==='driver'?new Helmsman(station):null,steer=+(args.steer??0),throttle=+(args.throttle??0);
  if(man)for(let i=0;i<180;i++)man.step(1/60,{steer,throttle});
  // A pose for fitting clothes keeps both hands on the wheel.
  if(man&&args.both&&station.wheel.type==='round')for(const [side,angle] of [['L',170],['R',10]])
    Object.assign(man.hands[side],{place:'wheel',rim:angle*Math.PI/180-man.wheel,t:1,from:null,aim:undefined});
  const still={x:0,y:0,z:0,pitch:0,roll:0,twist:0,brace:0,breath:0,gazeYaw:0,gazePitch:0,sway:0};
  out.frames=rig.pose(still,man,{throttle}).map(row);
  const w=station.wheel;
  if(w)out.wheel={hub:w.hub.toArray(),turn:w.turn.toArray(),radius:w.radius,tube:w.tube,type:w.type,
    grips:w.grips&&Object.fromEntries(Object.entries(w.grips).map(([k,g])=>[k,{at:g.at.toArray(),along:g.along.toArray()}]))};
  out.levers=station.levers.map(l=>({pivot:l.pivot.toArray(),knob:l.knob.toArray()}));
  out.person={hip:person.hip.toArray(),feet:person.feet.map(f=>f.toArray()),posture:person.posture,outfit:person.outfit,sole:station.sole};
}
process.stdout.write(JSON.stringify(out));
