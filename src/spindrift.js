import {MathUtils,Vector3} from 'three';
import {SprayPool} from './spray.js';

const {smoothstep,clamp}=MathUtils;
const budget=6144,breakerBudget=4096,g=9.80665;
// Thin the same stable particle sequences in the distance. Emit the sparse
// set everywhere first, so many simultaneous impacts still share the pool.
const levels=[[0,6,85,138],[6,15,48,88],[15,30,18,53]];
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
    this.breakingCount=0;
    this.front=new Vector3();
    this.crest={};
  }
  reset(){this.breakingCount=0;this.clearPool()}

  _packet(crest,age,life,step,energy,key){
    const scale=Math.pow(step,.52);
    const count=step<2?5:step<4?2:1;
    const wind=this.wind,wx=this.wx,wz=this.wz;
    const drift=.10+.105*hash(key+47);
    const rise=(1.9+4.25*this.gust)*(.63+.45*hash(key+67))+.47*clamp(crest.vy,-2,3);
    for(let i=0;i<count&&this.count<budget;i++){
      const n=key+i*971;
      const mist=i<2,seed=hash(n+37);
      const drag=mist?2.20+1.9*seed:.64+.61*seed;
      const travel=(1-Math.exp(-drag*age))/drag;
      // Exact linear wind drag and gravity from the moving crest. Fine
      // suspended droplets entrain faster than the falling heavy streaks.
      const along=wind*(1-drift);
      const across=(hash(n+19)-.5)*(1.2+1.4*scale);
      const vx=crest.vx-wx*along-wz*across;
      const vz=crest.vz-wz*along+wx*across;
      const up=rise*(i===0?1.:.52+.81*hash(n+62));
      const y=crest.h+.04+up*travel-9.80665*(age-travel)/drag;
      if(y<crest.h-.4)continue;
      const d=this.particles[this.count];
      d.x=crest.x+vx*travel+wx*wind*age;
      d.z=crest.z+vz*travel+wz*wind*age;
      d.y=y;
      // Avoid covering the lens when a gust carries a plume past it.
      const eye=this.eye,near=smoothstep((d.x-eye.x)**2+(d.z-eye.z)**2+(y-eye.y)**2,4,42);
      if(!near)continue;
      this.count++;
      d.vx=wx*wind+vx*(1-drag*travel);
      d.vz=wz*wind+vz*(1-drag*travel);
      d.vy=up*(1-drag*travel)-9.80665*travel;
      d.seed=seed;d.age=age;d.life=life;
      d.mist=+mist;d.sheet=0;
      const width=i===0?.37+.42*seed:.15+.21*seed;
      d.diameter=scale*(mist?width*(.72+.38*this.gust):.014+.036*seed);
      d.alpha=near*energy*(mist?.73:.87)*smoothstep(age,0,.065);
    }
  }

  // These sites follow the actual turning lip and its line of contact.
  // Continuous stripping on the lip gives way to a short impact burst.
  // The clocks are local to the moving sites, independent of render timing.
  _breaker(site,first,last,weight){
    const {id,x,y,z,dx,dz,speed,radius,impact}=site;
    const r=clamp(radius,.06,2.4);
    const fall=Math.sqrt(4*g*r); // velocity after dropping one roll diameter
    const scale=Math.sqrt(r),wind=this.wind;
    // Even a still-air plunge ejects liquid. Wind adds stripping at the lip.
    const energy=weight*site.strength*(impact?1:.32+.68*smoothstep(wind,0,5));
    const end=impact?last:Math.min(last,18);
    for(let i=first;i<end&&this.count<breakerBudget;i++){
      const lane=Math.imul(id,73559)+i*13007+(impact?1237:0);
      const mist=i%3===0;
      const life=(mist?.78:.58)*(.68+.48*scale)*(.79+.38*hash(lane+5));
      // Impact ejects many drops at once, then shuts off. Stagger lip
      // emissions across the lifetime to keep feeding the moving source.
      const delay=impact?(.053+.13*scale)*hash(lane+1)**2:
        life*(i%6<3?.25:1)*hash(lane+1);
      const clock=site.age-delay;
      if(clock<=0)continue;
      const cycle=impact?0:Math.floor(clock/life),age=clock-cycle*life;
      if(age>=life)continue;
      const key=lane+Math.imul(cycle,2135681);
      const seed=hash(key+3);
      // Impact ejects a wide, upward fan. At the lip, droplets retain
      // more forward motion and mist is stripped away in thinner streaks.
      const forward=impact?speed*.40+fall*(.04+.56*hash(key+9)):
        speed*.79+fall*(.12+.27*hash(key+9));
      const side=fall*(hash(key+11)-.5)*(impact?1.18:.56);
      const up=fall*(impact?.83:.34)*(.34+1.35*hash(key+7))+
        (.08+.06*this.gust)*wind*(mist?1:.52);
      const drag=mist?1.76+4.12*seed:.55+.67*seed;
      const decay=Math.exp(-drag*age),travel=(1-decay)/drag;
      const h=y+.03*r+up*travel-g*(age-travel)/drag;
      if(h<y-.36*r)continue;

      // Backtrack the translating release point to the particle's birth.
      // Use world-space drag toward the independent wind bearing.
      const advance=forward*travel-speed*age;
      const across=side*travel+r*.84*(hash(key+13)-.5);
      const air=wind*(age-travel);
      const px=x+dx*advance-dz*across+this.wx*air;
      const pz=z+dz*advance+dx*across+this.wz*air;
      const eye=this.eye;
      const near=smoothstep((px-eye.x)**2+(h-eye.y)**2+(pz-eye.z)**2,.64,8);
      if(!near)continue;
      const d=this.particles[this.count++];
      d.x=px;d.z=pz;d.y=h;
      d.vx=(dx*forward-dz*side)*decay+this.wx*wind*(1-decay);
      d.vz=(dz*forward+dx*side)*decay+this.wz*wind*(1-decay);
      d.vy=up*decay-g*travel;
      d.seed=seed;d.age=age;d.life=life;d.mist=+mist;d.sheet=0;
      d.diameter=scale*(mist?(.26+.32*seed)*(impact?1:.74):.012+.027*seed);
      d.alpha=near*energy*(mist?(impact?.42:.32):.92)*smoothstep(age,0,.026);
    }
  }

  _breaking(sites,margin,minDot){
    for(const [first,last,start,end] of levels){
      for(const site of sites){
        if(this.count>=breakerBudget)return;
        if(!(site.strength>0&&site.age>0))continue;
        const x=site.x-this.eye.x,z=site.z-this.eye.z;
        const distance=Math.sqrt(x*x+z*z);
        if(distance>=end||x*this.front.x+z*this.front.z<distance*minDot-margin)continue;
        this._breaker(site,first,last,1-smoothstep(distance,start,end));
      }
    }
  }

  update(sea,camera,env,height){
    const gain=env.crestSprayGain??1;
    const sites=sea.breakers?.sites;
    this.count=this.breakingCount=0;
    this.gust=smoothstep(env.wind,6,23);
    if(env.xray||!gain||(!sites?.length&&this.gust<.04)||(!sea.grid&&env.wave<.04)){
      this.mesh.visible=false;this.mesh.geometry.instanceCount=0;return;
    }
    const u=sea.uniforms,eye=camera.position,front=this.front;
    this.eye=eye;
    camera.getWorldDirection(front);
    this.wx=u.windDir.value.x;this.wz=u.windDir.value.y;this.wind=env.wind;
    const t=sea.time;
    const peak=Math.max(.12,env.wave);
    const sharpness=.42+.42*env.choppiness+.22*sea.chop;
    const reach=Math.min(1.3*this.gust,1);
    // Bound a cone enclosing the camera frustum. Expand it by the
    // maximum drift during flight and the horizontal wave excursion.
    const cone=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.hypot(1,camera.aspect));
    const bound=Math.cos(Math.min(Math.PI,cone+Math.asin(Math.min(Math.abs(front.y),1))));
    const horizontal=Math.hypot(front.x,front.z);
    const margin=6+peak+env.wind*.84;
    const minDot=horizontal*bound;
    if(sites?.length){
      this._breaking(sites,margin,minDot);
      this.breakingCount=this.count;
    }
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
        const life=(.57+.40*hash(key+2))*(.65+.42*this.gust);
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
        this._packet(c,age,life,step,strength,key^Math.imul(index,2135681));
      }
    }
    this.draw(sea,height,false,gain);
  }
}
