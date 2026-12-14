import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {HullWaves} from '../src/interaction.js';

const dt=1/60;
const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,`${x} expected ${y} ± ${tol}`);

// A synthetic two-metre wet edge. Local −Z is forward, and waterline
// endpoints and contact velocities are in world coordinates, as in Hydro.
function source(t,{yaw=0,speed=7,impact=1.6,pieces=1,interval=dt,edit}={}){
  const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw);
  const forward=new Vector3(0,0,-1).applyQuaternion(q);
  const pos=new Vector3(21.33,.4,-34.17);
  const v=forward.clone().multiplyScalar(speed);
  const body={q,pos,v,length:12,beam:3.5,designDraft:.54,stats:{forwardContactZ:-4},
    waterline:[],bowCount:pieces,bowContacts:[]};
  const point=x=>new Vector3(x,-pos.y,-4).applyQuaternion(q).add(pos);
  for(let i=0;i<pieces;i++){
    const ax=-1+2*i/pieces,bx=-1+2*(i+1)/pieces;
    body.bowContacts.push({ax,bx,az:-4,bz:-4,offset:body.waterline.length,
      vx:v.x,vy:0,vz:v.z,impact});
    body.waterline.push(...point(ax).toArray(),...point(bx).toArray());
  }
  edit?.(body);
  const field=new HullWaves();
  t.after(()=>field.dispose());
  field.advance(interval,body);
  field.bow(body,interval);
  return {body,field,forward,contact:point(0)};
}

// Inspect the raw deposits before the FFT, damping or impulse limits.
function measure({field,forward,contact}){
  const n=field.rect.w,cell=field.dx;
  let plus=0,minus=0,front=0,aft=0,port=0,starboard=0;
  for(let i=0;i<field.rise.length;i++){
    const q=field.rise[i];
    if(q===0)continue;
    assert.ok(Number.isFinite(q));
    const x=field.rect.x+cell*(i%n-n/2)-contact.x;
    const z=field.rect.y+cell*(Math.floor(i/n)-n/2)-contact.z;
    const along=x*forward.x+z*forward.z;
    const across=-x*forward.z+z*forward.x;
    if(q>0){
      plus+=q;front+=q*along;
      if(across>0)starboard+=q;else port+=q;
    }else{
      minus-=q;aft-=q*along;
    }
  }
  assert.ok(plus>0&&minus>0&&port>0&&starboard>0);
  near(plus,minus,plus*1e-6);
  return {lift:plus*cell*cell,front:front/plus,aft:aft/minus};
}

test('Advancing bow deposits balanced water ahead and astern of the contact before clamping',t=>{
  const s=source(t);
  const {front,aft}=measure(s);
  assert.ok(front>0&&aft<0);
  assert.ok(s.field.pending&&!s.field.active);
  s.field.advance(dt,s.body);
  assert.ok(s.field.stats.crest>0&&s.field.stats.trough<0);
  const height=d=>{
    const p=s.contact.clone().addScaledVector(s.forward,d);
    return s.field.add(p.x,p.z,{h:0,vx:0,vy:0,vz:0}).h;
  };
  assert.ok(height(front)>0&&height(aft)<0);
});

test('Bow run-up rotates with the advancing contact, independent of world heading',t=>{
  const base=measure(source(t));
  for(const yaw of [-Math.PI/2,.67,Math.PI,2.38]){
    const m=measure(source(t,{yaw}));
    near(m.lift,base.lift);near(m.front,base.front);near(m.aft,base.aft);
  }
});

test('Splitting the wet edge preserves the displaced volume and speed and normal entry control it',t=>{
  const volume=options=>measure(source(t,options)).lift;
  const base=volume({});
  near(volume({pieces:11}),base);
  near(volume({interval:dt/2}),.5*base);
  assert.ok(volume({speed:2})<base);
  assert.ok(volume({impact:.1})<base);
});

test('No bow source when dry, at rest, reversing, separating or beyond the advancing region',t=>{
  const cases=[
    {speed:0},{speed:-4},{impact:0},
    {edit:b=>{b.bowCount=0}},
    {edit:b=>{b.stats.forwardContactZ=null}},
    {edit:b=>{b.stats.forwardContactZ=1}},
    {edit:b=>{b.designDraft=0}},
    {edit:b=>{b.bowContacts[0].az=b.bowContacts[0].bz=-.1}},
    {edit:b=>{b.waterline[3]=b.waterline[0];b.waterline[5]+=1}},
    {edit:b=>{b.bowContacts[0].vx=4;b.bowContacts[0].vz=0}},
    {edit:b=>{b.q.setFromAxisAngle(new Vector3(1,0,0),Math.PI/2)}}
  ];
  for(const options of cases){
    const {field}=source(t,options);
    assert.ok(!field.pending&&!field.rise.some(Boolean)&&!field.pressure.some(Boolean));
  }
});

test('Bow gauge follows the leading waterline and ignores larger waves away from the hull',t=>{
  const {body,field,contact}=source(t,{yaw:Math.PI*.32});
  field.active=true;
  const n=field.rect.w,dx=field.dx;
  for(let i=0;i<n*n;i++){
    const x=field.rect.x+dx*(i%n-n/2),z=field.rect.y+dx*(Math.floor(i/n)-n/2);
    field.height[i]=Math.hypot(x-contact.x,z-contact.z)<1.9?.14:.43;
  }
  near(field.bowRise(body),.14);
  body.stats.forwardContactZ=-6;
  near(field.bowRise(body),0);
  body.stats.forwardContactZ=null;
  near(field.bowRise(body),0);
});
