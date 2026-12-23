import {Group,MathUtils,CylinderGeometry} from 'three';
import {yard} from './vessel.js';
import {blade,bladeX,canard,cant,finStation} from './foils.js';

const halfPi=Math.PI/2;
function skidFin(root){
  const mount=new Group();
  mount.name='Port sponson · skid fin';
  root.add(mount);
  mount.position.z=finStation;
  const f=yard(mount);
  const tool=f.finish(0xa6b6bd,.26,.73,{surface:'alloy'});
  const bright=f.finish(0xe4e9e9,.15,.82,{surface:'chrome'});
  const dark=f.finish(0x293445,.30,.57,{surface:'alloy'});
  const bearing=f.finish(0x13181e,.40,.10,{surface:'rubber'});
  const xRot=[0,0,halfPi];
  // Flat canted plate with a ground bevel across its swept leading edge.
  const row=([y,a,b])=>{
    a-=finStation;b-=finStation;
    const x=bladeX(y),toe=Math.min(.09,.2*(b-a));
    return [[x,y,a],[x-.014,y,a+toe],[x-.014,y,b-.05],[x-.005,y,b],
            [x+.005,y,b],[x+.014,y,b-.05],[x+.014,y,a+toe]];
  };
  const sections=blade.map(row);
  sections.slice(1).forEach((current,i)=>{
    const prev=sections[i];
    for(let k=0;k<current.length;k++){
      const n=(k+1)%current.length;
      f.quad(k===1||k===5?tool:bright,prev[k],current[k],current[n],prev[n]);
    }
  });
  for(const end of [sections[0],sections.at(-1)])
    for(let j=1;j<end.length-1;j++)f.quad(tool,end[0],end[j],end[j+1],end[0],end===sections[0]);

  // A pair of cheek plates is bolted to a reinforced box aft of the step.
  f.box(dark,[-2.132,.55,.135],[.207,.266,1.203],.032,[0,0,.032]);
  f.box(tool,[-2.226,.538,.14],[.098,.213,1.152],.022);
  for(const y of [.435,.273]){
    const x=bladeX(y);
    f.box(y>.4?dark:tool,[x-.029,y,.117],[.037,.091,1.02],.011,[0,0,cant]);
    for(const z of [-.32,-.151,.031,.216,.397,.561]){
      f.cylinder(bearing,[x-.048,y,z],.033,.013,xRot);
      f.geometry(bright,new CylinderGeometry(.024,.024,.021,6),[x-.061,y,z],xRot);
    }
  }
  for(const z of [-.283,.05,.548]){
    const rear=z>.3;
    const foot=[-2.292,.545,z],post=[rear?-2.004:-2.087,rear?.691:.746,z+(rear?.91:-.70)];
    f.box(dark,post,[.163,.101,.144],.018);
    f.box(dark,foot,[.145,.128,.116],.024);
    f.tubeLine(bright,foot,post,.020);
    const along=t=>foot.map((x,i)=>x+t*(post[i]-x));
    f.tubeLine(tool,along(.33),along(.56),.031);
    for(const t of [.29,.56])f.tubeLine(dark,along(t),along(t+.04),.035);
    f.cylinder(bright,[-2.368,.545,z],.033,.017,xRot);
  }
  f.build();
  mount.traverse(o=>{if(o.isMesh)o.name='Skid fin · '+o.material.userData.surface});
}

// The solid foil turns about the quarter-chord axle. Build the paintwork
// into the wing surface so its lines follow the section without z-fighting.
function flap(root){
  const wing=new Group();
  wing.name='Canard · quarter-chord pivot';
  wing.position.set(0,canard.y,canard.z);
  root.add(wing);
  const f=yard(wing);
  const red=f.finish(0xd71f17,.205,.18,{surface:'paint'});
  const gold=f.finish(0xffb321,.24,.31,{surface:'paint'});
  const black=f.finish(0x15182b,.28,.18,{surface:'carbon'});
  const white=f.finish(0xfff9ea,.21,.17,{surface:'paint'});
  const steel=f.finish(0xe2e7ec,.225,.7,{surface:'alloy'});
  const dark=f.finish(0x191b21,.265,.25);
  const width=canard.span/2;
  const section=(x,u,side)=>{
    const t=.6*(.2969*Math.sqrt(u)-.126*u-.3516*u*u+.2843*u**3-.1015*u**4);
    return [x,side*canard.chord*t,canard.chord*(u-.25)];
  };
  const span=[0,.197,.238,.254,.806,.84,1.147,1.188,1.254,width];
  const steps=Array.from({length:31},(_,i)=>(1-Math.cos(i*Math.PI/30))*.5);
  for(const side of [-1,1]){
    for(let i=1;i<steps.length;i++){
      const u=steps[i-1],v=steps[i];
      for(const face of [-1,1]){
        for(let j=1;j<span.length;j++){
          const a=side*span[j-1],b=side*span[j];
          const paint=v<.061?gold:u>.974?black:j===2||j===5?white:j===3||j===7?gold:j===1||j===9?black:red;
          f.quad(paint,section(a,u,face),section(a,v,face),section(b,v,face),section(b,u,face),side*face<0);
        }
      }
      const x=side*width;
      f.quad(black,section(x,u,-1),section(x,u,1),section(x,v,1),section(x,v,-1),side<0);
    }
    const axle=[0,0,halfPi];
    f.cylinder(steel,[side*1.325,0,0],.028,.187,axle);
    f.cylinder(dark,[side*1.292,0,0],.055,.024,axle);
    f.cylinder(steel,[side*1.318,0,0],.044,.021,axle);
    // End ribs and flush fasteners rotate with the foil.
    for(const x of [.79,1.237]){
      f.tube(black,steps.slice(1).map(u=>section(x*side,u,1)),.005,6);
      for(const u of [.11,.24,.53,.76])f.cylinder(steel,section((x-.017)*side,u,1),.008,.005);
    }
  }
  f.quad(black,section(-width,1,-1),section(width,1,-1),section(width,1,1),section(-width,1,1));
  f.build();
  // Moving meshes keep raster shadows and planar capture. They cannot
  // be included in the rigid, object-space ray tracing tree.
  wing.traverse(o=>{o.userData.canard=true});
  return wing;
}

export function installHydroplane(boat){
  // A new model brings its own foils and fin.
  if(boat.group.foils){boat.hydroplane=boat.group.foils;return}
  skidFin(boat.group);
  const wing=flap(boat.group);
  boat.hydroplane={wing,setAngle(degrees){
    wing.rotation.x=MathUtils.degToRad(MathUtils.clamp(degrees,-canard.limit,canard.limit));
  }};
}
