// The next mark in the picture: two staffs on the real buoys, a beam between
// them and a plate with number and distance. Out of view the plate goes to the
// edge and points the way. Runs every frame and writes nothing but transforms.
import {Vector3} from 'three';
import {el,setText,setMove} from './dom.js';
import {range} from './units.js';

const a=new Vector3(),b=new Vector3(),c=new Vector3();
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
// Where the bracket goes. Pure: projected points in, places in pixels out.
// p.z is the depth in front of the camera in metres, negative behind it.
export function place({left,right,middle,side},{w,h,u,skyline}){
  const seen=middle.z>1&&middle.x>0&&middle.x<w&&middle.y<h;
  if(!seen){
    // Behind the boat the shorter way round is the side the mark lies on.
    const x=side<0?15.2*u:w-15.2*u;
    return {off:true,x,y:clamp(middle.z>1?middle.y:skyline,30*u,h-26*u),turn:side<0?180:0};
  }
  const l=left.z>1?left.x:side<0?-9*u:middle.x-(right.x-middle.x),r=right.z>1?right.x:w+9*u;
  const x0=Math.min(l,r),x1=Math.max(l,r),foot=Math.min(left.z>1?left.y:h,right.z>1?right.y:h);
  const top=clamp(foot-9*u,12.4*u,h*.6),wide=x1-x0>26*u;
  return {off:false,x0,x1,y0:(l<r?left:right).y,y1:(l<r?right:left).y,top,x:clamp((Math.max(0,x0)+Math.min(w,x1))/2,12*u,w-12*u),y:wide?top:top-3.4*u};
}
export class MarkBracket{
  constructor(parent){
    this.root=el(`<div id="mark" hidden><i class="post"></i><i class="post"></i><i class="beam"></i>
      <div class="tag"><svg viewBox="0 0 24 52"><path d="M4 12L20 26L4 40Z" fill="#FF5E1A"/></svg><b></b><span></span></div></div>`,parent);
    [this.l,this.r]=this.root.querySelectorAll('.post');
    this.beam=this.root.querySelector('.beam');this.tag=this.root.querySelector('.tag');
    [this.arrow,this.number,this.far]=this.tag.children;
    this.wait=0;
  }
  hide(){if(!this.root.hidden)this.root.hidden=true}
  #project(camera,v){
    const depth=-c.copy(v).applyMatrix4(camera.matrixWorldInverse).z,side=c.x;
    v.project(camera);
    return {x:(v.x+1)*.5*camera.viewportWidth,y:(1-v.y)*.5*camera.viewportHeight,z:depth,side};
  }
  update(camera,trial,body,u,now){
    const g=trial?.target;
    if(!g||trial.result)return this.hide();
    if(this.root.hidden)this.root.hidden=false;
    const half=g.clear??g.half;
    a.set(g.x+half*g.dz,1,g.z-half*g.dx);b.set(g.x-half*g.dz,1,g.z+half*g.dx);
    const left=this.#project(camera,a),right=this.#project(camera,b);
    const middle=this.#project(camera,c.set(g.x,1,g.z).clone());
    const h=camera.viewportHeight,p=place({left,right,middle,side:middle.side},{w:camera.viewportWidth,h,u,skyline:.4*h});
    if(this.off!==p.off){this.off=p.off;this.root.classList.toggle('off',p.off)}
    setMove(this.tag,`translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`);
    if(p.off)setMove(this.arrow,`rotate(${p.turn}deg)`);
    else{
      const post=(node,x,y)=>setMove(node,`translate(${x.toFixed(1)}px,${p.top.toFixed(1)}px) scaleY(${Math.max(0,y-p.top).toFixed(1)})`);
      post(this.l,p.x0,p.y0);post(this.r,p.x1,p.y1);
      setMove(this.beam,`translate(${p.x0.toFixed(1)}px,${p.top.toFixed(1)}px) scaleX(${(p.x1-p.x0).toFixed(1)})`);
    }
    if(now-this.wait<100)return;
    this.wait=now;
    setText(this.number,trial.next?String(trial.next):'Line');
    setText(this.far,range(Math.hypot(g.x-body.pos.x,g.z-body.pos.z)));
  }
}
