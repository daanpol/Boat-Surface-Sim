// The Gerstner surface at given world points: height and water velocity for the
// hull, the drives, the wind loads, the spray and the cameras.
//
// Particles of a Gerstner wave move sideways, so the water found at a world
// point p started at another place q. Newton iteration recovers q with the same
// Jacobian as the surface shader. The WebAssembly kernel solves two points at a
// time and keeps the order of every operation of the JavaScript version below
// it, so both give the same bits and a trial repeats on any machine.
import {instantiate,i32,f64x2,i32x4,v128} from './wasm.js';

const TAU=Math.PI*2;
// Linear interpolation of a periodic sine table keeps the inverse query
// inexpensive on dense imported hulls (max interpolation error < 8e-8).
export const SINE=Float64Array.from({length:8193},(_,i)=>Math.sin(TAU*i/8192));

// One record of ten doubles per wave line.
const KX=0,KZ=1,PHASE=2,A=3,OMEGA=4,DX=5,DZ=6,ORBIT=7,Q=8,AS=9,stride=10;
// Limits of one call. Longer lists are solved in several rounds.
const maxLines=128,room=512;
// Byte offsets in the kernel memory: constants, wave lines, points, cosine and
// sine of the lines for the pair in hand, sine table.
const names=['bias','twice','square','scale','pack','coupling','norm','chop','epsilon','near'];
const LINES=128,POINTS=LINES+8*stride*maxLines,WAVES=POINTS+6*8*room,TABLE=WAVES+32*maxLines;
const pages=Math.ceil((TABLE+8*SINE.length)/65536);

const {add,sub,mul,div,floor}=f64x2;
const kernels={solve:[['i32','i32'],(f,count,lines)=>{
  const pair=()=>f.let('f64x2'),row=k=>POINTS+8*room*k;
  const [bias,twice,square,scale,pack,coupling,norm,chop,epsilon,near]=names.map((_,i)=>f.let('f64x2',f64x2.load1(0,8*i)));
  const point=f.let('i32'),line=f.let('i32'),wave=f.let('i32'),end=f.let('i32',i32.add(LINES,i32.mul(lines,8*stride)));
  const turn=f.let('i32'),full=f.let('i32'),again=f.let('i32');
  const px=pair(),pz=pair(),qx=pair(),qz=pair(),error=pair(),done=pair(),hit=pair();
  const rx=pair(),rz=pair(),jxx=pair(),jxz=pair(),jzz=pair();
  const sums=Array.from({length:6},pair),[h,vx,vy,vz,h2,hv]=sums,kept=sums.map(pair);
  const t=pair(),u=pair(),index=f.let('i32x4'),cell=f.let('i32x4');
  const cosine=pair(),a=pair(),b=pair(),inv=pair(),as=pair();
  const crest=pair(),speed=pair(),swing=pair(),rate=pair();
  const low=pair(),high=pair(),dx=pair(),dz=pair();
  const field=k=>f64x2.load1(line,8*k);
  // Interpolated sine of both lanes. The two table entries of a lane are
  // adjacent, so one load fetches the pair.
  const lookup=()=>{
    f.set(low,v128.load(i32x4.lane(cell,0),TABLE));
    f.set(high,v128.load(i32x4.lane(cell,1),TABLE));
    f.set(t,f64x2.shuffle(low,high,0,2));
    return add(t,mul(u,sub(f64x2.shuffle(low,high,1,3),t)));
  };
  // Sum all lines at q: the remaining error and its Jacobian, and with
  // 'values' also the height and the velocities.
  // The sines come first in a loop of their own. One long loop would keep the
  // processor waiting for each table entry before it can start the next line.
  const sweep=values=>{
    f.set(line,LINES);f.set(wave,WAVES);
    f.loop(()=>{
      f.set(t,mul(add(add(mul(field(KX),qx),mul(field(KZ),qz)),field(PHASE)),8192/TAU));
      f.set(u,floor(t));
      f.set(index,i32x4.truncate(u));
      f.set(u,sub(t,u));
      f.set(cell,i32x4.shl(i32x4.and(i32x4.add(index,2048),8191),3));
      f.do(v128.store(wave,lookup()));
      f.set(cell,i32x4.shl(i32x4.and(index,8191),3));
      f.do(v128.store(wave,lookup(),16));
      f.set(wave,i32.add(wave,32));
      f.set(line,i32.add(line,8*stride));
      return i32.lt(line,end);
    });
    f.set(rx,sub(qx,px));f.set(rz,sub(qz,pz));
    f.set(jxx,1);f.set(jxz,0);f.set(jzz,1);
    if(values)for(const s of sums)f.set(s,0);
    f.set(line,LINES);f.set(wave,WAVES);
    f.loop(()=>{
      f.set(cosine,v128.load(wave));
      f.set(b,mul(field(A),v128.load(wave,16)));
      f.set(a,mul(field(A),cosine));
      f.set(wave,i32.add(wave,32));
      f.set(inv,div(1,sub(square,mul(twice,cosine))));
      f.set(as,mul(field(AS),inv));
      f.set(swing,mul(field(Q),mul(b,add(1,mul(pack,sub(mul(scale,inv),1))))));
      f.set(rate,add(a,mul(pack,sub(mul(mul(as,inv),sub(mul(square,cosine),twice)),a))));
      f.set(dx,field(DX));f.set(dz,field(DZ));
      if(values){
        f.set(crest,mul(as,sub(cosine,bias)));
        f.set(speed,mul(mul(mul(mul(mul(mul(b,field(OMEGA)),scale),scale),scale),inv),inv));
        f.set(h,add(h,crest));f.set(vy,add(vy,speed));
        f.set(h2,add(h2,mul(crest,crest)));f.set(hv,add(hv,mul(crest,speed)));
        f.set(t,mul(rate,field(OMEGA)));
        f.set(vx,add(vx,mul(mul(t,dx),field(ORBIT))));f.set(vz,add(vz,mul(mul(t,dz),field(ORBIT))));
      }
      f.set(rx,sub(rx,mul(swing,dx)));f.set(rz,sub(rz,mul(swing,dz)));
      f.set(rate,mul(field(Q),rate));
      f.set(t,mul(rate,field(KX)));
      f.set(jxx,sub(jxx,mul(t,dx)));f.set(jxz,sub(jxz,mul(t,dz)));
      f.set(jzz,sub(jzz,mul(mul(rate,field(KZ)),dz)));
      f.set(line,i32.add(line,8*stride));
      return i32.lt(line,end);
    });
    f.set(error,add(mul(rx,rx),mul(rz,rz)));
    f.set(hit,f64x2.lt(error,epsilon));
  };
  f.count(point,0,i32.shl(count,3),16,()=>{
    f.set(px,v128.load(point,row(0)));f.set(pz,v128.load(point,row(1)));
    f.set(qx,px);f.set(qz,pz);
    f.set(done,0);f.set(turn,8);f.set(full,0);
    f.loop(()=>{
      // The error of the next turn is far below the square of this one, so the
      // last turn can be foreseen. Only that one computes the values. After a
      // wrong guess the same place is summed once more.
      f.if(i32.eqz(full),()=>{
        sweep(false);
        f.set(full,v128.anyTrue(v128.andnot(hit,done)));
        f.set(again,full);
      },()=>f.set(again,1));
      f.if(again,()=>{
        sweep(true);
        // A lane that has converged keeps the values of that turn.
        kept.forEach((k,i)=>f.set(k,v128.select(k,sums[i],done)));
      });
      f.set(done,v128.or(done,hit));
      f.set(inv,div(1,sub(mul(jxx,jzz),mul(jxz,jxz))));
      f.set(qx,sub(qx,mul(sub(mul(jzz,rx),mul(jxz,rz)),inv)));
      f.set(qz,sub(qz,mul(sub(mul(jxx,rz),mul(jxz,rx)),inv)));
      f.set(turn,i32.sub(turn,1));
      f.set(full,i32.or(i32.eq(turn,1),v128.anyTrue(v128.andnot(f64x2.lt(error,near),done))));
      return i32.and(i32.eqz(v128.allTrue64(done)),i32.gt(turn,0));
    });
    const [H,VX,VY,VZ,H2,HV]=kept;
    f.set(VY,mul(norm,add(VY,mul(mul(2,coupling),sub(mul(H,VY),HV)))));
    f.set(H,mul(norm,add(H,mul(coupling,sub(mul(H,H),H2)))));
    f.do(v128.store(point,H,row(2)),v128.store(point,mul(VX,chop),row(3)),
      v128.store(point,VY,row(4)),v128.store(point,mul(VZ,chop),row(5)));
  });
}]};

// Columns of points for one owner. Fill x and z, read h, vx, vy and vz.
export class WaterPoints{
  constructor(size){
    this.size=size;
    for(const key of ['x','z','h','vx','vy','vz'])this[key]=new Float64Array(size);
  }
}

// Any object with sample(x,z,out,wakeWeight) can serve as a sea. Only the
// ocean solves many points at once.
export function sampleSea(sea,points,n=points.size,wakeWeight=1){
  if(sea.sampleMany)return sea.sampleMany(points,n,wakeWeight);
  const out={h:0,vx:0,vy:0,vz:0};
  for(let i=0;i<n;i++){
    sea.sample(points.x[i],points.z[i],out,wakeWeight);
    points.h[i]=out.h;points.vx[i]=out.vx;points.vy[i]=out.vy;points.vz[i]=out.vz;
  }
  return points;
}

export class WaveQuery{
  constructor({script=false}={}){
    this.kernel=script?null:instantiate('waves',kernels,pages);
    const memory=this.kernel?.memory.buffer??new ArrayBuffer(TABLE);
    this.constants=new Float64Array(memory,0,names.length);
    this.lines=new Float64Array(memory,LINES,stride*maxLines);
    this.points=Array.from({length:6},(_,k)=>new Float64Array(memory,POINTS+8*room*k,room));
    if(this.kernel)new Float64Array(memory,TABLE,SINE.length).set(SINE);
    this.count=0;
    this.one=new WaterPoints(1);
  }

  // Take over the fitted spectrum with its phases at the current time.
  load(components,{chop,bias,scale,pack,coupling,norm,maxWaveK}){
    const {lines,constants:c}=this;
    this.count=components.length;
    if(this.count>maxLines)throw RangeError('Too many wave components.');
    for(let i=0,o=0;i<this.count;i++,o+=stride){
      const w=components[i];
      lines[o+KX]=w.kx;lines[o+KZ]=w.kz;lines[o+PHASE]=w.phase;lines[o+A]=w.a;lines[o+OMEGA]=w.omega;
      lines[o+DX]=w.dx;lines[o+DZ]=w.dz;lines[o+ORBIT]=w.orbit;
      lines[o+Q]=chop*w.orbit;lines[o+AS]=w.a*scale;
    }
    c[0]=bias;c[1]=2*bias;c[2]=1+bias*bias;c[3]=scale;c[4]=pack;c[5]=coupling;c[6]=norm;c[7]=chop;
    // Keep errors in *phase* small on short, steep waves where the
    // orbital velocity changes appreciably over a millimetre.
    c[8]=1.e-10/Math.max(1,maxWaveK**2);
    c[9]=8*Math.sqrt(c[8]);
  }

  // Solve for the first n places of 'points' and store the water in 'out'.
  solve(points,n=points.size,out=points){
    if(!this.count){
      out.h.fill(0,0,n);out.vx.fill(0,0,n);out.vy.fill(0,0,n);out.vz.fill(0,0,n);
      return out;
    }
    if(!this.kernel){
      for(let i=0;i<n;i++)this._solve(points,i,out);
      return out;
    }
    const [x,z,h,vx,vy,vz]=this.points;
    for(let from=0;from<n;from+=room){
      const m=Math.min(room,n-from);
      for(let i=0;i<m;i++){x[i]=points.x[from+i];z[i]=points.z[from+i]}
      if(m&1){x[m]=x[m-1];z[m]=z[m-1]}
      this.kernel.solve(m,this.count);
      for(let i=0,k=from;i<m;i++,k++){
        out.h[k]=h[i];out.vx[k]=vx[i];out.vy[k]=vy[i];out.vz[k]=vz[i];
      }
    }
    return out;
  }

  // One point in JavaScript, in the same order as the kernel.
  _solve(points,at,out){
    const {lines,constants:c}=this,end=stride*this.count;
    const bias=c[0],twice=c[1],square=c[2],scale=c[3],pack=c[4],coupling=c[5],norm=c[6],chop=c[7],epsilon=c[8];
    const px=points.x[at],pz=points.z[at];
    let qx=px,qz=pz,h=0,vx=0,vy=0,vz=0,h2=0,hv=0;
    for(let turn=0;turn<8;turn++){
      let rx=qx-px,rz=qz-pz,jxx=1,jxz=0,jzz=1;
      h=vx=vy=vz=h2=hv=0;
      for(let o=0;o<end;o+=stride){
        const t=(lines[o+KX]*qx+lines[o+KZ]*qz+lines[o+PHASE])*(8192/TAU);
        const base=Math.floor(t),u=t-base,si=base&8191,ci=(base+2048)&8191;
        const cosine=SINE[ci]+u*(SINE[ci+1]-SINE[ci]);
        const b=lines[o+A]*(SINE[si]+u*(SINE[si+1]-SINE[si])),a=lines[o+A]*cosine;
        const inv=1/(square-twice*cosine),as=lines[o+AS]*inv;
        const crest=as*(cosine-bias);
        const speed=b*lines[o+OMEGA]*scale*scale*scale*inv*inv;
        h+=crest;vy+=speed;h2+=crest*crest;hv+=crest*speed;
        const swing=lines[o+Q]*(b*(1+pack*(scale*inv-1)));
        const rate=a+pack*(as*inv*(square*cosine-twice)-a);
        const dx=lines[o+DX],dz=lines[o+DZ],flow=rate*lines[o+OMEGA],q=lines[o+Q]*rate;
        vx+=flow*dx*lines[o+ORBIT];vz+=flow*dz*lines[o+ORBIT];
        rx-=swing*dx;rz-=swing*dz;
        jxx-=q*lines[o+KX]*dx;jxz-=q*lines[o+KX]*dz;jzz-=q*lines[o+KZ]*dz;
      }
      if(rx*rx+rz*rz<epsilon)break;
      const inv=1/(jxx*jzz-jxz*jxz);
      qx-=(jzz*rx-jxz*rz)*inv;
      qz-=(jxx*rz-jxz*rx)*inv;
    }
    out.vy[at]=norm*(vy+2*coupling*(h*vy-hv));
    out.h[at]=norm*(h+coupling*(h*h-h2));
    out.vx[at]=vx*chop;out.vz[at]=vz*chop;
  }
}
