import {TorusGeometry} from 'three';
import {cursive} from './classic-lettering.js';

const pi=Math.PI,sides=[-1,1];

// Interior details share the outer skin's finish batches. Curved seat
// sections, piped seams and face markings are physical geometry, also
// visible from the secondaries and through the cockpit glass.
export function outfit(f,m,sole,{wood,sport,apache,race}){
  const {box,geometry,cylinder,tube,tubeLine:line,ribbon,quad}=f;
  const {silver,black,leather,textile,hard,screen,red,trim,alloy,inset,white}=m;
  const ring=(mat,p,r,t,rot=[0,0,0],n=24)=>geometry(mat,new TorusGeometry(r,t,5,n),p,rot);

  function wheel(x,y,z,r){
    const roll=-.42;
    const p=(u,v,h=0)=>[x+u,y+v*Math.cos(roll)-h*Math.sin(roll),z+v*Math.sin(roll)+h*Math.cos(roll)];
    line(black,[x,y-.08,z-.22],[x,y,z],.044);
    ring(wood?leather:black,[x,y,z],r,.016,[roll,0,0],44);
    ring(wood?red:alloy,p(0,0,.014),r,.003,[roll,0,0],44);
    const rot=[pi/2+roll,0,0];
    for(const a of [.18,pi-.18,1.5*pi]){
      const arm=(d,w,h)=>p(d*Math.cos(a)-w*Math.sin(a),d*Math.sin(a)+w*Math.cos(a),h);
      const blade=(mat,h,dir)=>quad(mat,arm(.02,-.026,h),arm(r,-.012,h),arm(r,.012,h),arm(.02,.026,h),dir);
      blade(silver,.001);blade(alloy,-.004,true);
      for(const d of [.41,.57,.73])cylinder(inset,arm(d*r,0,.003),.011-d*.006,.004,rot);
      for(const k of sides)line(silver,arm(.02,k*.026,0),arm(r,k*.012,0),.0035);
    }
    cylinder(silver,[x,y,z],.047,.042,rot);
    cylinder(wood?red:inset,p(0,0,.024),.036,.013,rot);
    ring(silver,p(0,0,.031),.032,.002,[roll,0,0],18);
    if(!wood)line(trim,p(0,r-.014,.012),p(0,r+.014,.012),.009);
    for(let i=0;i<6;i++)cylinder(alloy,p(.04*Math.cos(i*pi/3),.04*Math.sin(i*pi/3),.022),.003,.003,rot);
  }

  function helmPanel(x,y,z,width){
    const rot=[pi/2+.15,0,0];
    box(hard,[x,y,z],[width,.41,.32],.052,[.15,0,0]);
    const dials=apache?13:wood?7:4;
    for(let i=0;i<dials;i++){
      const dx=x+(i-(dials-1)/2)*(width-.19)/(dials-1);
      const r=i===Math.floor(dials*.5)?.063:.046;
      const p=(a,d,h=.0)=>[dx+r*d*Math.sin(a),y+.052+r*d*Math.cos(a)*.989-h*.149,
        z+.174+r*d*Math.cos(a)*.149+h*.989];
      cylinder(silver,p(0,0),r,.022,rot);
      cylinder(wood?leather:screen,p(0,0,.012),r*.9,.008,rot);
      ring(silver,p(0,0,.016),r*.93,.004,[.15,0,0],18);
      for(let j=0;j<=18;j++){
        const a=2.43*(j/9-1);
        line(j>15?red:wood?black:white,p(a,j%3===0?.62:.77,.017),p(a,.86,.017),.0014);
      }
      line(red,p(0,0,.019),p(Math.sin(i*1.52)*1.6,.76,.019),.0025);
      cylinder(black,p(0,0,.02),.006,.005,rot);
    }
    // Rocker switches and a separate bank of indicator lamps.
    for(let j=0;j<(sport?3:6);j++){
      const px=x-.38*width+.044*j;
      box(black,[px,y-.074,z+.157],[.034,.046,.023],.004,[.15,0,0]);
      box(wood?silver:j===2?red:alloy,[px,y-.071,z+.172],[.021,.031,.011],0,[.44,0,0]);
      cylinder(j===2?red:screen,[px,y-.035,z+.157],.006,.009,rot);
    }
    const tx=x+width*.354;
    box(alloy,[tx+.018,y-.109,z+.157],[.115,.101,.031],.011,[.16,0,0]);
    for(let i=0;i<(sport?1:2);i++){
      const at=tx+.043*i;
      box(inset,[at,y-.115,z+.174],[.026,.08,.019]);
      line(silver,[at,y-.14,z+.17],[at,y-.028,z+.28],.009);
      cylinder(i===1?red:black,[at,y-.024,z+.28],.023,.031,[0,0,pi/2]);
    }
  }

  // Wrap the upholstered bolsters around the occupant. A single seat
  // profile carries the rigid shell, grab rail, piping and back cushion.
  function chair(x,z,y,w){
    const back=apache?textile:hard;
    box(back,[x,y,z],[w,.143,.527],.06);
    box(leather,[x,y+.038,z-.028],[w*.866,.123,.493],.049);
    const stations=[[.02,.459,.048],[.105,.478,.01],[.206,.443,.071],
      [.302,.437,.086],[.417,.443,.055],[.507,.417,.093],
      [.56,.353,.152],[.60,.273,.185],[.694,.275,.212],[.748,.211,.244]];
    const p=([h,b,reach],s,u)=>{
      const curve=.244+.135*h-.048*u*u;
      return [x+s*w*b*u,y+h,z+curve-(curve-reach)*Math.abs(u)**3.6];
    };
    for(const s of sides){
      const cut=u=>stations.map(a=>p(a,s,u));
      for(let i=0;i<10;i++)ribbon(back,cut(i/10),cut((i+1)/10),s<0);
      tube(sport?trim:leather,cut(.995),.009);
      tube(textile,cut(.87),.017);
      const side=stations.slice(0,7).map(([h,b,reach])=>[x+s*w*(b-.058),y+h,z+reach+.033]);
      tube(textile,side,.051,10);
      tube(sport?white:leather,side.map(([u,v,k])=>[u,v+.006,k-.05]),.004);
      line(silver,[x+s*w*.31,sole,z],[x+s*w*.31,y-.059,z],.029);
      line(silver,[x+s*w*.31,y+.4,z+.179],[x+s*w*.31,y+.46,z+.392],.012);
      box(textile,[x+s*w*.417,y+.084,z-.103],[w*.11,.118,.313],.029);
    }
    const cap=Array.from({length:17},(_,i)=>p(stations.at(-1),Math.sign(i-8),Math.abs(i/8-1)));
    tube(back,cap,.009);
    ribbon(back,cap,cap.map(([u,h])=>[u,h-.016,z+.202]));
    const accent=stations.slice(3).map(a=>p(a,1,0));
    const stripe=k=>accent.map(([u,h,d])=>[u+k,h,d+.004]);
    ribbon(apache?leather:trim,stripe(-.039),stripe(.039));
    line(silver,[x-w*.31,y+.46,z+.392],[x+w*.31,y+.46,z+.392],.012);
    // The cushion follows the shell around the shoulders, including
    // the return into each outer bolster. Keep all padding inside it.
    const rib=(h,d=0)=>Array.from({length:17},(_,j)=>{
      const u=j/8-1;
      return [x+w*.335*u,y+h,z+.123+.13*(h-.31)-.043*u**4+d];
    });
    ribbon(leather,rib(.066,.035),rib(.084,.006),true);
    for(let j=0;j<7;j++){
      const h=.084+j*.069;
      const seam=rib(h,.006),crown=rib(h+.034),next=rib(h+.069,.006);
      ribbon(leather,seam,crown,true);
      ribbon(leather,crown,next,true);
      if(j>0)tube(textile,seam,.0024,4);
    }
    for(const s of sides){
      const front=stations.slice(1,7).map(([h])=>rib(h)[s>0?16:0]);
      const shoulder=stations.slice(1,7).map(a=>p(a,s,.92));
      ribbon(textile,front,shoulder,s>0);
    }
    box(textile,[x,y+.643,z+.235],[w*.495,.173,.127],.055,[.13,0,0]);
    box(apache?leather:textile,[x,y+.634,z+.179],[w*.419,.126,.055],.026,[.13,0,0]);
    for(const a of [-.22,-.11,0,.11,.22])line(textile,[x+a*w,y+.099,z-.219],[x+a*w,y+.099,z+.119],.002);
    if(race||apache)for(const s of sides){
      box(black,[x+s*.073,y+.471,z+.136],[.095,.049,.016],.008,[.13,0,0]);
      box(alloy,[x+s*.073,y+.471,z+.134],[.076,.027,.014],.006,[.13,0,0]);
    }
  }

  function bench(x,y,z,width){
    box(wood?hard:textile,[x,(sole+y)*.5,z],[width,y-sole,.467],.035);
    box(textile,[x,y,z],[width,.142,.551],.06);
    box(textile,[x,y+.216,z+.237],[width,.519,.136],.059,[.15,0,0]);
    box(leather,[x,y+.191,z+.187],[width*.963,.362,.119],.051,[.15,0,0]);
    // Closely spaced leather rolls with broad end cushions and a welt.
    const n=Math.max(4,Math.round((width-.09)/.091)),pitch=(width-.09)/n;
    for(let i=0;i<n;i++){
      const p=x+(i+.5-n*.5)*pitch;
      box(leather,[p,y+.036,z-.023],[pitch*.993,.111,.457],.027);
      box(leather,[p,y+.199,z+.157],[pitch*.992,.283,.10],.024,[.15,0,0]);
    }
    line(textile,[x-width*.44,y+.091,z-.216],[x+width*.44,y+.091,z-.216],.004);
    line(leather,[x-width*.455,y+.379,z+.191],[x+width*.455,y+.379,z+.191],.006);
    for(const s of sides){
      const p=x+s*(width*.5-.027);
      tube(textile,[[p,y+.026,z-.239],[p,y+.079,z-.185],[p,y+.09,z+.089],
        [p,y+.134,z+.133],[p,y+.336,z+.162],[p,y+.387,z+.193]],.018);
      box(silver,[p,y+.301,z+.327],[.022,.216,.019],.006,[.15,0,0]);
    }
    if(wood&&width>1.8)cursive(tube,silver,(a,b)=>[x+a,y+.263+b,z+.321+.15*b],.079);
  }
  return {wheel,helmPanel,chair,bench,ring};
}
