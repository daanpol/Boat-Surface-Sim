// From the state of a person to the 55 joints of his skeleton, in hull axes.
//
// The pose is a pure function of the state: nothing is integrated here and no
// frame depends on the one before. The seat carries the pelvis, the neck model
// or the chest places the head, hands go to what they hold, feet stay where
// they stand, and elbows, knees and spine follow from that.
import {Vector3,Quaternion,Matrix4,MathUtils} from 'three';
import {bones,names,fingers,hipPoint,eyes,boneFrame} from './bones.js';
import {Hand,freePose,triggerFinger} from './grasp.js';

const {clamp,smoothstep,degToRad,lerp}=MathUtils;
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0),Z=new Vector3(0,0,1);
const V=()=>new Vector3(),Q=()=>new Quaternion();
const between=(a,b)=>bones[b].at.clone().sub(bones[a].at);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const matrix=new Matrix4(),basis=(x,y,z)=>matrix.makeBasis(x,y,z);
const makeHold=()=>({at:V(),across:V(),toward:V(),outer:V(),radius:.016,range:[-.45,1.35],lap:false});
const sides=['L','R'],signs={L:-1,R:1};
const skews=[0,.22,.45,.68]; // Angles of a tube across the palm that the fingers are solved for.

// The trunk, from the hips to the root of the neck, as the upright figure has
// it. `slump` says how much each part tips when the back rounds, `sway` how it
// shares a lean to the side: a pelvis stays flatter on the seat than the ribs.
const trunk=[
  {joint:'pelvis',part:bones.spine1.at.clone().sub(hipPoint),slump:-1,sway:.5,yaw:0},
  {joint:'spine1',part:between('spine1','spine2'),slump:-.45,sway:.85,yaw:.3},
  {joint:'spine2',part:between('spine2','chest'),slump:.15,sway:1.05,yaw:.6},
  {joint:'chest',part:between('chest','neck'),slump:.75,sway:1.31,yaw:1}
];
const neckPart=between('neck','head'),eyePart=eyes.clone().sub(bones.head.at);
const upper=bones.upperArm_R.length,lower=bones.forearm_R.length+bones.forearmTwist_R.length;
const thigh=bones.thigh_R.length,shank=bones.shin_R.length;
export const armLength=upper+lower;

// Length and direction of the line from hip to neck for a rounded back.
function chord(slump){
  let y=0,z=0;
  for(const {part,slump:k} of trunk){
    const a=-k*slump,c=Math.cos(a),s=Math.sin(a);
    y+=part.y*c-part.z*s;z+=part.y*s+part.z*c;
  }
  return {length:Math.hypot(y,z),pitch:Math.atan2(-z,y)};
}
const chords=Array.from({length:48},(_,i)=>({slump:i*.02,...chord(i*.02)}));
export const trunkLength=chords[0].length;
// The back rounds until hip and neck are as far apart as asked for.
function slumpFor(length){
  let i=1;
  while(i<chords.length-1&&chords[i].length>length)i++;
  const a=chords[i-1],b=chords[i],t=clamp((a.length-length)/(a.length-b.length),0,1);
  return {slump:lerp(a.slump,b.slump,t),pitch:lerp(a.pitch,b.pitch,t)};
}

// Turn of a forearm bone to the palm, measured around the forearm.
const twistX=V(),twistZ=V(),palm=V();
function palmAngle(forearm,hand){
  palm.copy(Z).applyQuaternion(hand);
  return Math.atan2(palm.dot(twistX.copy(X).applyQuaternion(forearm)),palm.dot(twistZ.copy(Z).applyQuaternion(forearm)));
}
const restPalm=Object.fromEntries(sides.map(s=>[s,palmAngle(bones['forearm_'+s].turn,bones['hand_'+s].turn)]));

// How different people carry their elbows and knees.
const styles={
  race:{elbow:18,knee:[.12,.8,-1],toeIn:14},
  seated:{elbow:24,knee:[.22,.7,-1],toeIn:8},
  standing:{elbow:26,knee:[.14,.1,-1],toeIn:10},
  astride:{elbow:52,knee:[.30,.55,-1],toeIn:16}
};
const styleOf=({posture,outfit})=>posture==='astride'?styles.astride:posture==='standing'||posture==='bolster'?styles.standing:
  outfit?.startsWith('race')?styles.race:styles.seated;

// Finger poses for one tube at a few angles across the palm. Solving them takes
// some milliseconds, so everybody aboard shares them.
const solved=new Map();
function gripFor(hand,radius){
  const key=[hand.side,hand.glove,radius].join();
  if(!solved.has(key))solved.set(key,skews.map(skew=>{const tube=hand.seat(radius,skew);return {skew,tube,pose:hand.wrap(tube)}}));
  return solved.get(key);
}

export class Rig{
  constructor(station,person,{glove=.0016}={}){
    this.station=station;this.person=person;this.style=styleOf(person);
    this.facing=Q().setFromAxisAngle(Y,-person.yaw);
    this.frames=names.map(()=>({at:V(),turn:Q()}));
    this.frame=Object.fromEntries(names.map((n,i)=>[n,this.frames[i]]));
    this.turnOf={};
    for(const n of names)this.turnOf[n]=Q();
    this.hand=Object.fromEntries(sides.map(s=>[s,new Hand(s,glove)]));
    this.free=Object.fromEntries(sides.map(s=>[s,{open:freePose(this.hand[s],'open'),relaxed:freePose(this.hand[s],'relaxed')}]));
    const blankArm=()=>({wrist:V(),turn:Q(),pose:{},lift:0});
    this.arms={L:blankArm(),R:blankArm()};this.start=blankArm();
    this.shoulderAt=V();this.elbowAt=V();this.wristAt=V();this.upperTurn=Q();this.foreTurn=Q();this.goalHold=makeHold();this.startHold=makeHold();
    this.report={reach:{L:0,R:0},wrist:{L:null,R:null}};
    this.hipRest=person.hip.clone();
    this.settle();
  }

  // The resting trunk of this seat: the neck lies behind and below the eyes.
  settle(){
    const {eye,lean:leanGiven}=this.person,hip=this.hipRest;
    this.neckTurn=Q();
    const root=V();
    if(eye){
      const head=eye.clone().sub(eyePart.clone().applyQuaternion(this.facing));
      let lean=0;
      // The neck shares the lean of the chest. A few rounds agree on both.
      for(let i=0;i<8;i++){
        this.neckTurn.copy(this.facing).multiply(Q().setFromAxisAngle(X,-this.neckPitch(lean)));
        root.copy(head).sub(neckPart.clone().applyQuaternion(this.neckTurn));
        lean=Math.atan2(-V().subVectors(root,hip).applyQuaternion(this.facing.clone().invert()).z,root.y-hip.y);
      }
      this.leanRest=lean;
    }else{
      this.leanRest=leanGiven;
      const {length,pitch}=chord(.18);
      root.set(0,Math.cos(this.leanRest),-Math.sin(this.leanRest)).multiplyScalar(length).applyQuaternion(this.facing).add(hip);
      this.neckTurn.copy(this.facing).multiply(Q().setFromAxisAngle(X,-this.neckPitch(this.leanRest)));
    }
    this.neckRest=root;
  }
  // Pitch of the neck beyond that of the upright figure.
  neckPitch(lean){return clamp(.45*lean,-.30,.55)}

  // `state` comes from BodyMotion.at(), `man` is a Helmsman or null for people
  // who only hold on. In the helm view `head` is the pose of the camera.
  pose(state,man,{head=null,neck=null,strength=1,wheel=man?.wheel??0,throttle=0,lookTurn=null}={}){
    // The shoulders of a rider go along with his handlebar.
    let twist=this.station.wheel?.type==='bar'&&man?.45*wheel:0,stoop=0;
    // A hold that is out of reach brings the shoulder along, then the chest.
    for(let round=0;round<4;round++){
      this.sit(state,head,neck,strength,lookTurn,twist,stoop);
      for(const side of sides)this.stand(side,state,throttle);
      for(const side of sides)this.reach(side,state,man,wheel,throttle);
      const {L,R}=this.report.reach;
      if(Math.max(L,R)<.001)break;
      twist=clamp(twist+(R-L)/.15,-.42,.42);
      stoop=clamp(stoop+(.4*Math.max(L,R)+.6*Math.min(L,R))/.35,0,.25);
    }
    return this.frames;
  }

  // ---- trunk, neck and head ---------------------------------------------------
  sit(state,head,neck,strength,lookTurn,reachTwist,reachStoop){
    const {facing,turnOf:T,frame:F}=this;
    const hip=s1.set(state.x,state.y,state.z).multiplyScalar(strength).add(this.hipRest);
    const root=s2,joint=s3,lookAt=this.lookAt??=Q();
    // Where the chest swings to on its own.
    const swing=q1.setFromAxisAngle(Z,-strength*(state.roll+.006*state.sway)).multiply(q2.setFromAxisAngle(X,-strength*state.pitch-reachStoop));
    root.subVectors(this.neckRest,this.hipRest).applyQuaternion(q3.copy(facing).multiply(swing).multiply(q4.copy(facing).invert())).add(hip);
    if(head){
      // The camera is the head. The chest hangs under it and gives way a little.
      joint.copy(eyePart).applyQuaternion(head.rotation).negate().add(head.position);
      const free=s4.copy(joint).sub(s5.copy(neckPart).applyQuaternion(this.neckTurn));
      const drift=root.sub(free),limit=.035;
      if(drift.length()>limit)drift.setLength(limit);
      root.add(free);
      lookAt.copy(head.rotation);
    }else{
      const shift=neck?s5.copy(neck.offset).multiplyScalar(strength):s5.set(0,0,0);
      joint.copy(neckPart).applyQuaternion(q3.slerpQuaternions(swing,q0,.35).multiply(this.neckTurn)).add(root).add(shift);
      if(lookTurn)lookAt.copy(lookTurn).multiply(facing);else lookAt.copy(facing);
      lookAt.multiply(q3.setFromAxisAngle(Y,state.gazeYaw)).multiply(q4.setFromAxisAngle(X,state.gazePitch));
    }

    // Round the back until it spans from the seat to the neck, then aim it.
    const line=s4.subVectors(root,hip).applyQuaternion(q3.copy(facing).invert());
    const {slump,pitch}=slumpFor(line.length());
    const aimPitch=Math.atan2(-line.z,Math.hypot(line.y,1e-6))-pitch,aimRoll=Math.atan2(line.x,Math.hypot(line.y,line.z));
    const end=s5.copy(hip),twist=state.twist+reachTwist;
    for(const {joint:name,part,slump:k,sway,yaw} of trunk){
      T[name].copy(facing).multiply(q3.setFromAxisAngle(Z,-sway*aimRoll)).multiply(q4.setFromAxisAngle(X,-(aimPitch+k*slump)))
        .multiply(q5.setFromAxisAngle(Y,yaw*twist));
      end.add(s6.copy(part).applyQuaternion(T[name]));
    }
    // What is left of the error is a degree or less. Turn the whole back by it.
    const fix=q3.setFromUnitVectors(s6.subVectors(end,hip).normalize(),s7.subVectors(root,hip).normalize());
    const at=s5.copy(hip);
    for(const {joint:name,part} of trunk){
      T[name].premultiply(fix);
      F[name].at.copy(at);
      if(name==='pelvis')F[name].at.add(s6.subVectors(bones.pelvis.at,hipPoint).applyQuaternion(T[name]));
      this.set(name);
      at.add(s6.copy(part).applyQuaternion(T[name]));
    }
    T.root.copy(facing);F.root.at.copy(hip).add(s6.copy(hipPoint).negate());this.set('root');
    this.hip=hip.clone();

    // The neck runs from the chest to the skull and shares their turn.
    F.neck.at.copy(root);
    T.neck.slerpQuaternions(T.chest,lookAt,.5);
    s6.copy(neckPart).applyQuaternion(T.neck).normalize();
    T.neck.premultiply(q3.setFromUnitVectors(s6,s7.subVectors(joint,root).normalize()));
    this.set('neck');
    F.head.at.copy(joint);T.head.copy(lookAt);this.set('head');
  }
  // World rotation of a joint: the turn of that part of the body on top of the
  // rest pose of the figure.
  set(name){this.frame[name].turn.copy(this.turnOf[name]).multiply(bones[name].turn)}

  // ---- legs -------------------------------------------------------------------
  stand(side,state,throttle){
    const {frame:F,turnOf:T,person,station,style}=this,s=signs[side],i=side==='L'?0:1;
    const hip=s1.subVectors(bones['thigh_'+side].at,bones.pelvis.at).applyQuaternion(T.pelvis).add(F.pelvis.at);
    const ankle=s2.copy(person.feet[i]),high=ankle.y-station.sole;
    // Feet stay on the sole. On pedals or a bulkhead they tip up.
    const toes=degToRad(style.toeIn)*s;
    let tip=high>.16?clamp(.35+1.1*(high-.16),0,1.0):0;
    const pedal=station.pedals.find(p=>p.foot===side&&p.name==='throttle');
    if(pedal&&person.index===0)tip-=pedal.travel*Math.max(0,throttle);
    T['foot_'+side].copy(this.facing).multiply(q1.setFromAxisAngle(Y,toes)).multiply(q2.setFromAxisAngle(X,tip));
    const pole=s3.fromArray(style.knee);pole.x*=s;pole.applyQuaternion(this.facing);
    // The rider opens the inner knee when he hangs off the saddle.
    if(person.posture==='astride')pole.x+=1.6*state.x*(Math.sign(state.x)===s?1:.2);
    const bend=this.bone2(hip,ankle,thigh,shank,pole,s4,s5);
    this.put('thigh_'+side,hip,boneFrame(s6.subVectors(s4,hip),bend,q1));
    this.put('shin_'+side,s4,boneFrame(s6.subVectors(s5,s4),bend.negate(),q1));
    F['foot_'+side].at.copy(s5);this.set('foot_'+side);
    T['toe_'+side].copy(T['foot_'+side]);
    F['toe_'+side].at.copy(s5).add(s6.subVectors(bones['toe_'+side].at,bones['foot_'+side].at).applyQuaternion(T['foot_'+side]));
    this.set('toe_'+side);
  }
  put(name,at,turn){this.frame[name].at.copy(at);this.frame[name].turn.copy(turn)}

  // Two bones from `root` to `goal`. Writes the middle joint and the reached
  // end, returns the direction in which the middle joint stands out.
  bone2(root,goal,a,b,pole,middle,end){
    const u=t1.subVectors(goal,root),want=u.length();
    u.multiplyScalar(1/Math.max(want,1e-6));
    const d=clamp(want,Math.abs(a-b)+.01,.994*(a+b));
    const cos=clamp((a*a+d*d-b*b)/(2*a*d),-1,1),out=t2.copy(pole).addScaledVector(u,-pole.dot(u));
    if(out.lengthSq()<1e-8)out.set(u.z,0,-u.x);
    out.normalize();
    middle.copy(root).addScaledVector(u,a*cos).addScaledVector(out,a*Math.sqrt(1-cos*cos));
    end.copy(root).addScaledVector(u,d);
    this.short=want-d;
    return out;
  }

  // ---- arms -------------------------------------------------------------------
  reach(side,state,man,wheel,throttle){
    const arm=this.arms[side],h=man?.hands[side];
    const goal=this.holdOf(side,h?.place??'hold',h&&man.angle(side,wheel),wheel,throttle,this.goalHold);
    this.holdOn(side,goal,arm,state);
    if(h&&h.t<1&&h.from){
      // On the way from one hold to the next: an arc in front of the wheel.
      const {start}=this,from=this.holdOf(side,h.from.place,h.from.aim,wheel,throttle,this.startHold);
      this.holdOn(side,from,start,state);
      const t=smoothstep(h.t,0,1),arc=Math.sin(Math.PI*h.t);
      arm.wrist.lerpVectors(start.wrist,arm.wrist,t).addScaledVector(goal.toward,.038*arc).addScaledVector(goal.outer,.012*arc);
      arm.turn.slerpQuaternions(start.turn,arm.turn,t);arm.lift=lerp(start.lift,arm.lift,t);
      const {open}=this.free[side],air=Math.min(1,1.5*arc);
      for(const k in arm.pose)arm.pose[k].copy(q1.slerpQuaternions(start.pose[k],arm.pose[k],t).slerp(open[k],air));
    }
    this.solveArm(side,arm,state);
    this.fingers(side,arm,man,throttle);
  }

  // What a hand holds: a piece of tube with its axis `across` the palm, from
  // the little finger to the index, the side the arm comes `toward`, and the
  // `outer` side that the back of the hand is on.
  holdOf(side,place,angle,wheel,throttle,out){
    const {station,person,facing}=this,s=signs[side],w=station.wheel;
    out.lap=false;
    if(place==='wheel'||place==='grip'){
      const grip=place==='grip'&&w.grips?.[side];
      out.radius=w.tube;out.range=[-.45,1.35];
      out.toward.copy(Z).applyQuaternion(w.turn);
      if(grip){
        const turn=q1.copy(w.turn).multiply(q2.setFromAxisAngle(Z,wheel));
        out.at.copy(grip.at).applyQuaternion(turn).add(w.hub);
        out.across.copy(grip.along).applyQuaternion(turn);
        // Arms come to a handlebar from behind and a little from above.
        if(w.type==='bar')out.toward.set(0,.3,1).applyQuaternion(facing);
      }else{
        // `angle` is where the driver sees his hand. The rim is there by now.
        const c=Math.cos(angle),d=Math.sin(angle);
        out.at.set(c,d,0).multiplyScalar(w.radius).applyQuaternion(w.turn).add(w.hub);
        out.across.set(-s*d,s*c,0).applyQuaternion(w.turn);
      }
    }else{
      const held=person.hold?.[side==='L'?0:1],lever=(place==='lever'||held==='lever')&&station.levers[0],spot=!lever&&held;
      out.range=[-.5,.9];
      out.across.set(-s,0,0).applyQuaternion(facing);out.toward.set(0,.22,1).applyQuaternion(facing);
      if(lever){
        out.radius=lever.radius;
        out.at.subVectors(lever.knob,lever.pivot).applyQuaternion(q1.setFromAxisAngle(X,-lever.travel*throttle)).add(lever.pivot);
      }else if(spot){
        out.radius=spot.radius;out.at.copy(spot.at);
        if(spot.along){
          // Any other rail: the arm comes from the chest, the palm from above.
          out.across.copy(spot.along);
          out.toward.subVectors(this.frame.chest.at,spot.at);out.toward.y*=.35;
        }
      }
      else this.lap(side,out);
    }
    out.toward.addScaledVector(out.across,-out.toward.dot(out.across)).normalize();
    out.outer.crossVectors(out.across,out.toward).multiplyScalar(s);
    return out;
  }
  // Hands that hold nothing rest on the thighs.
  lap(side,out){
    const F=this.frame;
    // A man on his feet lets the hand rest on the side of his hip.
    const standing=this.style===styles.standing;
    out.at.lerpVectors(F['thigh_'+side].at,F['shin_'+side].at,standing?.12:.72).add(s1.set((standing?.085:-.02)*signs[side],standing?.02:.085,standing?-.03:0));
    out.radius=.03;out.lap=true;
  }
  // Place the hand on the tube. It may roll around the tube, lie across it at an
  // angle, and the elbow may swing out: all three to keep the wrist straight.
  // The wrist needs the elbow and the elbow the wrist, a few rounds settle it.
  holdOn(side,hold,arm,state){
    const s=signs[side],{at,across,toward,outer,radius,range}=hold,hand=this.hand[side],set=gripFor(hand,radius);
    let roll=.25,skew=.22,lift=0;
    const hx=t3,hy=t4,hz=t5,flat=t6,last=8;
    for(let i=0;i<=last;i++){
      flat.copy(toward).multiplyScalar(-Math.cos(roll)).addScaledVector(outer,Math.sin(roll));
      hy.copy(flat).multiplyScalar(Math.cos(skew)).addScaledVector(across,Math.sin(skew));
      hx.copy(across).multiplyScalar(s*Math.cos(skew)).addScaledVector(flat,-s*Math.sin(skew));
      hz.crossVectors(hx,hy);
      arm.turn.setFromRotationMatrix(basis(hx,hy,hz));
      arm.wrist.copy(at).addScaledVector(hy,-hand.seatAt(radius)).addScaledVector(hz,-hand.seatDepth(radius,skew));
      if(i===last)break;
      const inward=this.elbow(side,arm.wrist,arm.turn,state,lift),f=t7.subVectors(this.wristAt,this.elbowAt).normalize();
      // A closed hand is strongest bent back by some fifteen degrees.
      const wantRoll=clamp(Math.atan2(f.dot(outer),-f.dot(toward))+.27,...range);
      const slant=Math.asin(clamp(f.dot(across),-1,1)),wantSkew=clamp(.2+.8*slant,0,skews.at(-1));
      roll+=.75*(wantRoll-roll);skew+=.75*(wantSkew-skew);
      // Turned too far or bent sideways: the elbow gives way.
      lift+=.5*(Math.max(0,inward-1.0)-Math.max(0,-inward-1.0)+.9*Math.max(0,slant-skew-.22));
      lift=clamp(lift,-.45,.95);
    }
    arm.lift=lift;arm.free=hold.lap;
    const j=Math.min(set.length-2,skews.findLastIndex(v=>v<=skew)),a=set[j],b=set[j+1],t=(skew-a.skew)/(b.skew-a.skew);
    for(const k in a.pose)arm.pose[k]=(arm.pose[k]??Q()).slerpQuaternions(a.pose[k],b.pose[k],t);
    if(hold.lap)for(const k in arm.pose)arm.pose[k].copy(this.free[side].relaxed[k]);
  }

  // Shoulder, elbow and forearm for a wrist. The collar bone follows a far or
  // high hand. Returns how far the forearm turns, palm down positive.
  elbow(side,wrist,hand,state,lift){
    const {turnOf:T,frame:F,style}=this,s=signs[side],chest=T.chest;
    const root=F['clavicle_'+side].at.subVectors(bones['clavicle_'+side].at,bones.chest.at).applyQuaternion(chest).add(F.chest.at);
    const beam=u1.subVectors(bones['upperArm_'+side].at,bones['clavicle_'+side].at);
    const first=u2.copy(beam).applyQuaternion(chest).add(root),far=u3.subVectors(wrist,first).length()/armLength,rise=u3.y/armLength;
    const forward=.05+.30*smoothstep(far,.72,1.02),up=.16*smoothstep(rise,-.15,.6)+.012*state.breath+.05*state.brace;
    T['clavicle_'+side].copy(chest).multiply(q5.setFromAxisAngle(Y,s*forward)).multiply(q6.setFromAxisAngle(Z,s*up));
    this.shoulderAt.copy(beam).applyQuaternion(T['clavicle_'+side]).add(root);
    // Elbows hang down and a little out. A high hand lifts the elbow.
    const out=degToRad(style.elbow)+.8*smoothstep(rise,-.05,.6)+lift;
    const pole=u4.set(s*Math.sin(out),-Math.cos(out),.18).applyQuaternion(this.facing);
    const bend=this.bone2(this.shoulderAt,wrist,upper,lower,pole,this.elbowAt,this.wristAt).negate();
    boneFrame(u5.subVectors(this.elbowAt,this.shoulderAt),bend,this.upperTurn);
    boneFrame(u5.subVectors(this.wristAt,this.elbowAt),bend,this.foreTurn);
    return -s*wrap(palmAngle(this.foreTurn,hand)-restPalm[side]);
  }
  solveArm(side,arm,state){
    const {frame:F,elbowAt,wristAt}=this,s=signs[side],inward=this.elbow(side,arm.wrist,arm.turn,state,arm.lift);
    this.set('clavicle_'+side);
    this.put('upperArm_'+side,this.shoulderAt,this.upperTurn);
    // The skin of a forearm turns more and more towards the wrist.
    const turned=share=>q2.copy(this.foreTurn).multiply(q3.setFromAxisAngle(Y,-s*share*inward));
    this.put('forearm_'+side,elbowAt,turned(.22));
    this.put('forearmTwist_'+side,u5.lerpVectors(elbowAt,wristAt,.5),turned(.80));
    this.put('hand_'+side,wristAt,arm.turn);
    // For tests and for whoever builds a helm: how far each wrist is from straight.
    const f=u5.subVectors(wristAt,elbowAt).normalize().applyQuaternion(q3.copy(arm.turn).invert());
    this.report.reach[side]=arm.free?0:Math.max(0,this.short);
    this.report.wrist[side]={bend:Math.acos(clamp(f.y,-1,1)),back:Math.asin(clamp(f.z,-1,1)),side:Math.asin(clamp(s*f.x,-1,1)),twist:inward};
  }

  fingers(side,arm,man,throttle){
    const {frame:F}=this,hand=this.hand[side],wrist=F['hand_'+side];
    if(this.station.wheel?.type==='bar'&&man&&side==='R')
      triggerFinger(hand,clamp(Math.abs(throttle),0,1)).forEach((q,i)=>arm.pose['index'+(i+1)]=q);
    for(const name of fingers){
      const chain=name==='thumb'?hand.thumb.map(b=>b.length):hand.fingers[name].length;
      const at=u1.copy(name==='thumb'?hand.thumb[0].at:hand.fingers[name].root).applyQuaternion(wrist.turn).add(wrist.at);
      for(let i=0;i<3;i++){
        const f=F[name+(i+1)+'_'+side];
        f.at.copy(at);
        f.turn.copy(wrist.turn).multiply(arm.pose[name+(i+1)]);
        at.add(u2.copy(Y).applyQuaternion(f.turn).multiplyScalar(chain[i]));
      }
    }
  }
}

// Scratch space. `s` belongs to trunk and legs, `t` to a hand on its hold,
// `u` to one arm. Functions that call each other never share a letter.
const [s1,s2,s3,s4,s5,s6,s7,t1,t2,t3,t4,t5,t6,t7,u1,u2,u3,u4,u5,u6]=Array.from({length:20},V);
const [q0,q1,q2,q3,q4,q5,q6]=Array.from({length:7},Q);
