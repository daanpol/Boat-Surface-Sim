import {seaState} from './wave-settings.js';
import {MathUtils,Vector3} from 'three';
import {SprayPool} from './spray.js';

const {smoothstep,clamp}=MathUtils;
const budget=6144;
const bands=[
  // Grid pitch, inner fade start/end, outer fade start/end (metres).
  [1.44,0,3,31,42],[3.85,31,42,99,128],[10.5,99,128,245,325]
];
function hash(x){
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return ((x^(x>>>16))>>>0)/4294967296;
}

// Sample a short history analytically at each frame. Birth sites live in
// fixed sea coordinates so a camera cut, pause or circle around the vessel
// never teleports an existing plume or requires a particle warmup.
export class Spindrift extends SprayPool{
  constructor(scene){
    super(scene,'Wind-blown crest spray',budget);
    this.mesh.material.defines.SPINDRIFT=1;
    this.front=new Vector3();
    this.crest={};
  }
  reset(){this.clearPool()}

  _packet(crest,age,life,step,energy,key,plume){
    const scale=Math.pow(step,.52);
    const count=step<2?8:step<4?4:2;
    // A coherent gust strips a narrow stream from the lip. Vary drag
    // within the packet so the finer mist pulls ahead of heavier beads.
    const gust=hash(key+9);
    const loft=plume?this.gust*(.92+1.23*gust):0;
    const shear=(gust-.5)*scale*2.7;
    const wind=this.wind,wx=this.wx,wz=this.wz;
    const drift=.10+.105*hash(key+47);
    const rise=(1.9+4.25*this.gust)*(.63+.45*hash(key+67))+.47*clamp(crest.vy,-2,3);
    for(let i=0;i<count&&this.count<budget;i++){
      const n=key+i*971;
      const mist=plume||i<Math.ceil(.36*count),seed=hash(n+37);
      const drag=plume?3.9+3.1*seed:mist?2.2+1.9*seed:.64+.61*seed;
      const travel=(1-Math.exp(-drag*age))/drag;
      // Exact linear wind drag and gravity from the moving crest. Fine
      // suspended droplets entrain faster than the falling heavy streaks.
      const along=wind*(1-drift);
      const across=shear+(hash(n+19)-.5)*(1.4+1.8*scale);
      const vx=crest.vx-wx*along-wz*across;
      const vz=crest.vz-wz*along+wx*across;
      const up=rise*(i===0?1.:.52+.81*hash(n+62));
      // Lift fades as the mist leaves the windward face. Integrate a
      // linearly decaying vertical air speed against the drag exactly.
      const fall=9.80665/drag;
      const y=crest.h+.04+up*travel+(loft-fall)*(age-travel)
        -loft*(.5*age*age-(age-travel)/drag)/life;
      if(y<crest.h-.4)continue;
      const d=this.particles[this.count];
      d.x=crest.x+vx*travel+wx*wind*age;
      d.z=crest.z+vz*travel+wz*wind*age;
      d.y=y;
      // Avoid covering the lens when a gust carries a plume past it.
      const eye=this.eye,near=smoothstep((d.x-eye.x)**2+(d.z-eye.z)**2+(y-eye.y)**2,9,92);
      if(!near)continue;
      this.count++;
      d.vx=wx*wind+vx*(1-drag*travel);
      d.vz=wz*wind+vz*(1-drag*travel);
      d.vy=up*(1-drag*travel)+(loft-fall)*drag*travel-loft*(age-travel)/life;
      d.seed=seed;d.age=age;d.life=life;
      d.mist=+mist;d.sheet=0;
      const width=plume?.105+.19*seed:i===0?.27+.38*seed:.11+.16*seed;
      d.diameter=scale*(mist?width*(.72+.48*this.gust):.012+.027*seed);
      d.alpha=near*energy*(plume?.32:mist?.70:.89)*smoothstep(age,0,.06)
        *(1-smoothstep(crest.h-y,.10,.40));
    }
  }

  update(sea,camera,env,height){
    const gain=env.crestSprayGain??1;
    const state=sea.state??seaState(env);
    this.count=0;
    this.gust=smoothstep(env.wind,6,23);
    if(env.xray||!gain||this.gust<.04||(!sea.grid&&state.wave<.04)){
      this.mesh.visible=false;this.mesh.geometry.instanceCount=0;return;
    }
    const u=sea.uniforms,eye=camera.position,front=this.front;
    this.eye=eye;
    camera.getWorldDirection(front);
    this.wx=u.windDir.value.x;this.wz=u.windDir.value.y;this.wind=env.wind;
    const t=sea.time;
    const peak=Math.max(.12,state.wave);
    const sharpness=.42+.42*state.choppiness+.22*sea.chop;
    const reach=Math.min(1.3*this.gust,1);
    // Bound a cone enclosing the camera frustum. Expand it by the
    // maximum drift during flight and the horizontal wave excursion.
    const cone=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.hypot(1,camera.aspect));
    const bound=Math.cos(Math.min(Math.PI,cone+Math.asin(Math.min(Math.abs(front.y),1))));
    const horizontal=Math.hypot(front.x,front.z);
    const margin=6+peak+env.wind*(1+1.52*this.gust);
    const minDot=horizontal*bound;
    for(const [step,start,inner,outer,end] of bands){
      if(this.gust<.04||this.count>=budget)break;
      const cx=Math.floor(eye.x/step),cz=Math.floor(eye.z/step),r=Math.ceil(end/step);
      for(let j=cz-r;j<=cz+r;j++)for(let i=cx-r;i<=cx+r;i++){
        const key=Math.imul(i,73856093)^Math.imul(j,19349663)^Math.round(step*985);
        const qx=step*(i+hash(key)),qz=step*(j+hash(key+1));
        const dx=qx-eye.x,dz=qz-eye.z,r2=dx*dx+dz*dz;
        if(r2>=end*end||r2<=start*start)continue;
        const distance=Math.sqrt(r2);
        if(dx*front.x+dz*front.z<distance*minDot-margin)continue;
        const plume=hash(key+11)<.38*this.gust;
        const life=plume?1.54+1.01*hash(key+2):(.57+.40*hash(key+2))*(.65+.42*this.gust);
        const cycle=t/life+hash(key+3),index=Math.floor(cycle),age=(cycle-index)*life;
        const c=this.crest;
        if(!sea.crestPoint(qx,qz,age,c))continue;
        // A broad high swell alone should not shed spray. Require positive
        // curvature and a steep, compressed upper face in a strong breeze.
        const elevated=smoothstep(c.h/peak,.08,.42);
        const breaking=smoothstep(c.squeeze+.26*Math.sqrt(c.curvature*peak),.17,.392);
        const falloff=smoothstep(distance,start,inner)*(1-smoothstep(distance,outer,end))
          *(1-.64*smoothstep(distance,72,265));
        const strength=breaking*elevated*falloff*sharpness*reach*(.54+.52*this.gust);
        if(strength<.038||Math.hypot(c.x-u.hullZone.value.x,c.z-u.hullZone.value.y)<.79*u.hullZone.value.z)continue;
        this._packet(c,age,life,step,strength,key^Math.imul(index,2135681),plume);
      }
    }
    this.draw(sea,height,false,gain);
  }
}
