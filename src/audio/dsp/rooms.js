// Audio thread. Rooms and solids: the box of air around the helmsman, the
// hull as a set of ringing panels, loose things that jump on hard landings,
// and the far shore that throws the engine back.
export function rooms(K){
  const {exp,cos,sin,abs,max,min,PI}=Math;
  const rate=K.rate,N=K.block;

  // Small enclosure as six delay lines with a lossless mix (Householder) and
  // a loss per round trip. The lengths come from the box, so a narrow canopy
  // sounds boxy and an open cockpit only gives a few early returns.
  K.Room=class{
    constructor(){
      this.in=K.fresh();this.wet=new K.Glide(0,.05);
      this.lines=Array.from({length:6},()=>({buf:new Float32Array(4096),len:200,g:.5,low:0}));
      this.at=0;this.k=1;this.shape='';
    }
    // Box in metres, decay in seconds, damping corner in Hz.
    set({box=[1.2,1.1,2],decay=.12,damp=3500}){
      const shape=box+'|'+decay+'|'+damp;
      if(shape===this.shape)return;
      this.shape=shape;
      const [w,h,l]=box;
      // Axial round trips and three diagonals, never simple ratios.
      const paths=[2*w,2*h,2*l,1.87*Math.hypot(w,h),1.79*Math.hypot(w,l),1.71*Math.hypot(h,l)];
      this.lines.forEach((d,i)=>{
        d.len=K.clamp(Math.round(paths[i]/343*rate)+i*3,16,4000);
        d.g=exp(-6.91*d.len/rate/decay);
      });
      this.k=K.pole(damp);
    }
    render(outL,outR){
      const w0=this.wet.step(),dw=(this.wet.next-w0)/N,x=this.in;
      if(!(w0<1e-6&&this.wet.next<1e-6)){
        const [a,b,c,d,e,f]=this.lines,k=this.k;let at=this.at,w=w0;
        for(let i=0;i<N;i++){
          const ya=a.low+=k*(a.buf[(at-a.len)&4095]*a.g-a.low),yb=b.low+=k*(b.buf[(at-b.len)&4095]*b.g-b.low);
          const yc=c.low+=k*(c.buf[(at-c.len)&4095]*c.g-c.low),yd=d.low+=k*(d.buf[(at-d.len)&4095]*d.g-d.low);
          const ye=e.low+=k*(e.buf[(at-e.len)&4095]*e.g-e.low),yf=f.low+=k*(f.buf[(at-f.len)&4095]*f.g-f.low);
          const s=(ya+yb+yc+yd+ye+yf)/3,u=x[i]+1e-18;
          a.buf[at&4095]=u+ya-s;b.buf[at&4095]=u+yb-s;c.buf[at&4095]=u+yc-s;
          d.buf[at&4095]=u+yd-s;e.buf[at&4095]=u+ye-s;f.buf[at&4095]=u+yf-s;
          outL[i]+=w*(ya-yb+yc+yd-ye+yf);outR[i]+=w*(-ya+yb+yc-yd+ye+yf);
          at++;w+=dw;
        }
        this.at=at&4095;
      }
      x.fill(0);
    }
  };

  // Ringing solid. `hit` takes blows (one sample of height 1 rings every mode
  // at its own gain), `run` takes steady sound (gain 1 at each resonance).
  K.Solid=class{
    constructor(){this.hit=K.fresh();this.run=K.fresh();this.modes=[];this.live=0}
    // List of [Hz, seconds to -60 dB, gain, balance -1..1].
    set(list){
      this.modes=list.map(([hz,t60,g,side])=>{
        const r=exp(-6.91/(t60*rate)),w=K.TAU*hz/rate;
        return {a1:2*r*cos(w),a2:-r*r,hit:g*sin(w),run:2*(1-r)*g*sin(w)*2,l:Math.sqrt(.5*(1-side))*1.414,r:Math.sqrt(.5*(1+side))*1.414,y1:0,y2:0};
      });
    }
    render(outL,outR,g0,g1,spill){
      const {hit,run}=this,dg=(g1-g0)/N;
      let busy=0;
      for(let i=0;i<N;i++)busy+=abs(hit[i])+abs(run[i]);
      if(busy>1e-7)this.live=1;
      if(this.live){
        let top=0;
        for(const m of this.modes){
          const {a1,a2,l,r}=m,h=m.hit,s=m.run;let {y1,y2}=m,g=g0;
          for(let i=0;i<N;i++){
            const y=h*hit[i]+s*run[i]+a1*y1+a2*y2;
            y2=y1;y1=y;
            outL[i]+=g*l*y;outR[i]+=g*r*y;
            if(spill)spill[i]+=y;
            g+=dg;
          }
          top=max(top,abs(y1)+abs(y2));
          m.y1=y1;m.y2=y2;
        }
        if(top<1e-9&&busy<=1e-7){this.live=0;for(const m of this.modes)m.y1=m.y2=0}
      }
      hit.fill(0);run.fill(0);
    }
  };

  // Loose things aboard: a hatch lid, a bottle, a harness buckle. Each is a
  // small ball on the deck. The deck moves with the measured acceleration, so
  // it lifts off, falls back and bounces by itself.
  K.Loose=class{
    constructor(seed){this.dice=new K.Dice(seed);this.items=[];this.solid=new K.Solid()}
    // [grip g, bounce 0..1, loudness, mode list]
    set(list){
      this.items=list.map(([grip,bounce,loud,modes])=>{
        const solid=new K.Solid();solid.set(modes);
        return {grip,bounce,loud,solid,h:0,v:0,buzz:0};
      });
    }
    // up: specific force of the deck in g (1 at rest), shake: rough running.
    render(up,shake,outL,outR,g0,g1){
      const dt=N/rate;
      for(const it of this.items){
        // Free fall relative to the deck. A strap or latch holds with `grip`.
        const held=it.h<=0?max(0,up+it.grip-1e-3):0;
        if(it.h>0||up+it.grip<0){
          it.v-=9.81*(up+(it.h>0?0:it.grip))*dt;
          it.h+=it.v*dt;
          if(it.h<=0){
            const speed=-it.v;
            it.h=0;
            it.v=speed>.03?speed*it.bounce:0;
            if(it.v>0)it.h=1e-6;
            this.strike(it,speed*1.1);
          }
        }else{it.v=0;it.h=0}
        // Rough running makes it chatter without leaving its place.
        it.buzz+=shake*dt*(9+14*this.dice.next())/max(.35,held+.3);
        if(it.buzz>1){it.buzz=0;this.strike(it,.05+.3*shake*this.dice.next())}
        it.solid.render(outL,outR,g0*it.loud,g1*it.loud);
      }
    }
    strike(it,speed){
      if(speed<.02)return;
      const at=(this.dice.next()*N*.6)|0,g=min(1.6,speed);
      // A hard edge: two samples up, then a short scrape of noise.
      it.solid.hit[at]+=g;it.solid.hit[at+1]-=.55*g;
      for(let i=2,e=.4*g;i<40;i++,e*=.88)it.solid.hit[at+i]+=e*this.dice.span(-1,1);
    }
  };

  // Echoes of the surroundings: up to four walls (shore, bridge, stand) and
  // a diffuse tail for woods and mountains.
  K.Echo=class{
    constructor(){
      this.in=K.fresh();this.ring=new Float32Array(1<<18);this.w=0;
      this.walls=[0,1,2,3].map(()=>({d:300,to:300,g:new K.Glide(0,.12),low:0,k:.2,l:.7,r:.7}));
      this.tail=new K.Glide(0,.2);
      this.lines=[2903,3547,4391,5227].map(len=>({buf:new Float32Array(8192),len,low:0}));
      this.back=.7;this.k=.2;this.at=0;
    }
    clear(){this.ring.fill(0);for(const l of this.lines)l.buf.fill(0)}
    // walls: [metres there and back, gain, corner Hz, pan], tail: [gain, seconds, corner]
    set({walls=[],tail}){
      this.walls.forEach((o,i)=>{
        const w=walls[i];
        if(!w){o.g.set(0);return}
        if(o.g.quiet)o.d=w[0];
        o.to=w[0];o.g.set(w[1]);o.k=K.pole(w[2]);
        o.l=Math.sqrt(.5*(1-w[3]));o.r=Math.sqrt(.5*(1+w[3]));
      });
      this.tail.set(tail?tail[0]:0);
      if(tail){this.back=exp(-6.91*.085/tail[1]);this.k=K.pole(tail[2])}
    }
    render(c,outL,outR){
      const {in:x,ring}=this,M=ring.length-1,w=this.w,scale=rate/c;
      for(let i=0;i<N;i++)ring[(w+i)&M]=x[i];
      for(const o of this.walls){
        const g0=o.g.step(),g1=o.g.next;
        const from=o.d;o.d+=(o.to-o.d)*.02;
        if(g0<1e-6&&g1<1e-6)continue;
        const a=min(M-N-4,from*scale),b=min(M-N-4,o.d*scale),step=1-(b-a)/N,dg=(g1-g0)/N;
        let r=w-a-2,g=g0,low=o.low;
        for(let i=0;i<N;i++){
          const j=Math.floor(r),u=ring[j&M];
          low+=o.k*(u+(ring[(j+1)&M]-u)*(r-j)-low);
          outL[i]+=g*o.l*low;outR[i]+=g*o.r*low;
          r+=step;g+=dg;
        }
        o.low=abs(low)>1e-15?low:0;
      }
      const t0=this.tail.step(),t1=this.tail.next;
      if(t0>1e-6||t1>1e-6){
        const [a,b,p,q]=this.lines,{k,back}=this,dt=(t1-t0)/N;let at=this.at,g=t0;
        for(let i=0;i<N;i++){
          const ya=a.low+=k*(a.buf[(at-a.len)&8191]-a.low),yb=b.low+=k*(b.buf[(at-b.len)&8191]-b.low);
          const yc=p.low+=k*(p.buf[(at-p.len)&8191]-p.low),yd=q.low+=k*(q.buf[(at-q.len)&8191]-q.low);
          const s=(ya+yb+yc+yd)*.5,u=x[i]+1e-18;
          a.buf[at&8191]=u+back*(ya-s);b.buf[at&8191]=u+back*(yb-s);
          p.buf[at&8191]=u+back*(yc-s);q.buf[at&8191]=u+back*(yd-s);
          outL[i]+=g*(ya+yc);outR[i]+=g*(yb+yd);
          at++;g+=dt;
        }
        this.at=at&8191;
      }
      this.w=(w+N)&M;
      x.fill(0);
    }
  };
}
