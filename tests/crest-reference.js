// Independent, deliberately slow reference. Sum harmonics explicitly,
// then form every distinct wave pair instead of squaring the sum.
import {MathUtils} from 'three';
export function reference(sea,qx,qz,dt=0,step=0,range=0){
  const u=sea.uniforms;
  const w=1-MathUtils.smoothstep(range,48,160);
  const bias=MathUtils.lerp(u.crestBias.value,sea.crestBias,w);
  const gain=w*sea.crestCoupling,pack=w*sea.crestPack;
  const norm=MathUtils.lerp(1,sea.crestNorm,w);
  const lines=[];
  let x=qx,z=qz,vx=0,vz=0,h=0,vy=0,gx=0,gz=0,laplace=0;
  let xx=1,xz=0,zz=1;
  for(const c of sea.components){
    const span=c.k*Math.max(step-.16,0);
    const amplitude=c.a*(1-MathUtils.smoothstep(span,.72,2.7));
    const b=bias*(1-MathUtils.smoothstep(span,.38,1.34));
    const phase=c.kx*qx+c.kz*qz+c.phase-c.omega*dt;
    let a=amplitude*Math.sqrt(1-b*b),y=0,d=0,l=0;
    let swing=(1-pack)*amplitude*Math.sin(phase),rate=(1-pack)*amplitude*Math.cos(phase);
    for(let n=1;n<=64&&a>1.e-15;n++,a*=b){
      const real=a*Math.cos(n*phase),imag=a*Math.sin(n*phase);
      y+=real;d+=n*imag;l-=(n*c.k)**2*real;
      swing+=pack*imag;rate+=pack*n*real;
    }
    const Q=sea.chop*c.orbit;
    x-=Q*c.dx*swing;z-=Q*c.dz*swing;
    vx+=Q*c.omega*c.dx*rate;vz+=Q*c.omega*c.dz*rate;
    xx-=Q*c.kx*c.dx*rate;xz-=Q*c.kx*c.dz*rate;zz-=Q*c.kz*c.dz*rate;
    const dx=-c.kx*d,dz=-c.kz*d,v=c.omega*d;
    h+=y;gx+=dx;gz+=dz;vy+=v;laplace+=l;
    for(const o of lines){
      h+=2*gain*y*o.y;
      gx+=2*gain*(y*o.dx+dx*o.y);
      gz+=2*gain*(y*o.dz+dz*o.y);
      vy+=2*gain*(y*o.v+v*o.y);
      laplace+=2*gain*(y*o.l+l*o.y+2*(dx*o.dx+dz*o.dz));
    }
    lines.push({y,dx,dz,v,l});
  }
  const J=xx*zz-xz*xz;
  return {x,z,vx,vz,h:h*norm,vy:vy*norm,laplace:laplace*norm,J,
    sx:norm*(zz*gx-xz*gz)/J,sz:norm*(xx*gz-xz*gx)/J};
}
