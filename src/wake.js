import * as THREE from 'three';

const lifetime=9, count=224;
const {clamp,smoothstep}=THREE.MathUtils;

// RGBA encodes surface froth, aerated water, crest height and agitation.
// The wakes of old turns stay fixed in world space. Only the small eddies
// move with the local flow. Bend reflected light before shading the foam.
const normalGLSL=/* glsl */`
    vec4 wakeCell=vec4(0.);
    vec2 wakeP=world.xz*trailRect.w;
    vec2 wakeWarp=vec2(0.);
    // One sampler shared by the sharp near wake and the larger, longer
    // lived spray footprint. The two regions have independent world scales.
    vec2 atlasSize=vec2(textureSize(trailMask,0));
    float trailSplit=atlasSize.x/atlasSize.y;
    if(trailRect.z>0.){
      vec2 uv=(world.xz-trailRect.xy)*trailRect.z+.5;
      if(max(abs(uv.x-.5),abs(uv.y-.5))<.493){
        uv.y*=trailSplit;
        vec4 mask=texture2D(trailMask,uv);
        if(max(mask.a,mask.r)>.001 || max(mask.b,mask.g)>.001){
          vec2 eddy=texture2D(foamMap,wakeP*.162+time*vec2(.009,-.018)).rb-.5;
          vec2 fine=texture2D(foamMap,wakeP*.59+time*vec2(-.025,.014)+eddy*.13).rb-.5;
          wakeWarp=(.28*eddy+.086*fine)*smoothstep(.0,.32,mask.a+mask.r+mask.g+mask.b);
          vec2 adv=uv+wakeWarp*(trailRect.z/trailRect.w)*vec2(1.,trailSplit);
          adv.y=clamp(adv.y,0.,trailSplit-.5/atlasSize.y);
          wakeCell=mix(mask,texture2D(trailMask,adv),.84);
          entrained=clamp(foamScale.y*(.86*wakeCell.r+.46*wakeCell.g),.0,1.);
          // A dense cosmetic mask used to obscure the entire hollow. Keep
          // some prop wash in its centre but let the sloping walls show.
          float clearHollow=smoothstep(.04,.77,-hullWave.x);
          wakeCell.rga*=vec3(1.)-clearHollow*vec3(.76,.80,.77);
          float size=atlasSize.x;
          vec2 dx=vec2(1./size,0.);
          vec2 gradient=vec2(texture2D(trailMask,adv+dx).b-texture2D(trailMask,adv-dx).b,
                             texture2D(trailMask,min(adv+dx.yx*trailSplit,vec2(1.,trailSplit-.5/atlasSize.y))).b-texture2D(trailMask,adv-dx.yx*trailSplit).b);
          slope+=gradient*((1.-.86*clearHollow)*.010*size*trailRect.z/trailRect.w);
          slope+=wakeCell.a*(.40*fine+.23*eddy);
        }
      }
    }
    if(sprayRect.z>0.){
      // Evaluate at the displaced water position. There is no horizontal
      // billboard to cut through a crest or float above a trough.
      vec2 uv=(world.xz-sprayRect.xy)*sprayRect.zw;
      float edge=max(abs(uv.x),abs(uv.y));
      if(edge<.49){
        vec2 st=(uv+.5)*vec2(1.,1.-trailSplit)+vec2(0.,trailSplit);
        vec2 layer=texture2D(trailMask,st).rg;
        if(layer.r+layer.g>.003){
          vec2 swirl=texture2D(foamMap,wakeP*.29+time*vec2(.014,-.021)).rb-.5;
          vec2 churn=st+swirl*sprayRect.zw*vec2(1.,1.-trailSplit)*(.58/trailRect.w);
          churn.y=max(churn.y,trailSplit+.5/atlasSize.y);
          layer=mix(layer,texture2D(trailMask,churn).rg,.78)*(1.-smoothstep(.44,.49,edge));
          wakeCell.rg=max(wakeCell.rg,layer);
          entrained=max(entrained,clamp(foamScale.y*dot(layer,vec2(.86,.46)),0.,1.));
        }
      }
    }
`;
const wakeGLSL=/* glsl */`
    if(foamScale.x*foamScale.y>0. && wakeCell.r+wakeCell.g>.004){
      vec2 pLocal=wakeP+wakeWarp*.57+ripples*.036;
      float lod=log2(max(.0001,pixel*trailRect.w*float(textureSize(foamMap,0).x)));
      // Only fresh prop wash shares the boat's heading. Old turns keep
      // their position and pick up the local orbital motion of the water.
      float jet=wakeCell.a*(1.-smoothstep(1.,6.,length(wakeP-trailRect.xy*trailRect.w)));
      vec2 flow=(foamVelocity-.38*jet*wakeVelocity)*trailRect.w;
      vec4 rafts=foamFilm(pLocal*.22+time*vec2(-.011,.016),max(.0,lod-2.6),flow*.22+vec2(.011,-.016));
      vec4 films=foamFilm(pLocal*.93+time*vec2(.019,-.032)+rafts.rb*.071,max(.0,lod-.65),flow*.93+vec2(-.019,.032));
      vec4 beads=foamFilm(pLocal*2.85-wakeWarp*.15,max(.0,lod+1.),flow*2.85);
      float gaps=.38*rafts.r+.29*films.b+.19*films.r+.14*beads.b;
      float rims=.61*films.g+.39*beads.g;
      float density=foamScale.y*wakeCell.r*(.68+.54*rafts.b);
      float foam=smoothstep(.40,1.05,density+2.85*(gaps-.5)+.22*rims);
      float lace=smoothstep(.12,.61,density+.77*(gaps-.5))*rims;
      foam=clamp(.83*foam+.49*lace,0.,1.)*smoothstep(.008,.44,density);
      float bubbles=clamp(foamScale.y*wakeCell.g*(.53+.8*rafts.b+1.05*(films.b-.5)),0.,1.);
      vec3 lightWake=(.048+.952*day)*vec3(1.,1.-.20*dusk,1.-.38*dusk)*(.55+.45*shadow);
      vec3 blueWake=lightWake*vec3(.034,.32,.366);
      vec3 whiteWake=lightWake*vec3(.79,.92,.97)*(.58+.26*beads.r+.32*films.r+.26*rims);
      color=mix(color,blueWake,.57*foamScale.x*bubbles);
      color=mix(color,whiteWake,foamScale.x*min(.96,.85*foam+.13*density));
    }
`;

export class Wake {
  constructor(N=352){
    this.visible=true;
    this.sprayRect=new THREE.Vector4();
    this.mask=new THREE.DataTexture();
    this._allocate(N);
    this.mask.magFilter=this.mask.minFilter=THREE.LinearFilter;
    this.rect=new THREE.Vector4();
    this.origin=new THREE.Vector3();
    this.forward=new THREE.Vector3();
    this.velocity=new THREE.Vector2();
    this.history=Array.from({length:count},()=>({}));
    this.reset();
  }

  _allocate(N,rows=Math.min(N,352)){
    this.size=N;
    this.rows=rows;
    const data=new Uint8Array(4*N*(N+this.rows));
    this.field=data.subarray(0,N*N*4);
    this.fallout=data.subarray(N*N*4);
    this.mask.image={data,width:N,height:N+this.rows};
    this.mask.needsUpdate=true;
  }

  _install(material){
    this._uninstall();
    if(!material)return;
    const normal='/* KEEL_WAKE_NORMAL */',color='/* KEEL_WAKE_COLOUR */';
    if(!material.fragmentShader.includes(normal)||!material.fragmentShader.includes(color))return;
    this.material=material;
    // Geometry now comes from the same interaction grid as the hull forces.
    this.original=material.fragmentShader;
    material.uniforms.wakeVelocity={value:this.velocity};
    material.uniforms.trailMask={value:this.mask};
    material.uniforms.trailRect={value:this.rect};
    material.uniforms.sprayRect={value:this.sprayRect};
    material.fragmentShader=
      'uniform sampler2D trailMask;\nuniform vec4 trailRect,sprayRect;\nuniform vec2 wakeVelocity;\n'+
      this.original.replace(normal,normalGLSL+normal).replace(color,wakeGLSL+color);
    material.needsUpdate=true;
  }

  _uninstall(){
    if(!this.material)return;
    this.material.fragmentShader=this.original;
    delete this.material.uniforms.wakeVelocity;
    delete this.material.uniforms.trailMask;
    delete this.material.uniforms.trailRect;
    delete this.material.uniforms.sprayRect;
    this.material.needsUpdate=true;
    this.material=null;
  }

  reset(){
    this.clock=this.next=this.used=this.span=0;
    this.life=lifetime;
    this.velocity.set(0,0);
    this.rect.set(0,0,0,0);
    this.sprayRect.set(0,0,0,0);
    this.cellX=this.cellZ=0;
    this.bowGain=this.driveGain=1;
    this.previous=null;
    this.dirty=false;
  }

  _stamp(x,z,radius,foam,air,crest,agitation){
    const N=this.size,s=N/this.span;
    const px=(x-this.rect.x)*s+N*.5-.5, pz=(z-this.rect.y)*s+N*.5-.5;
    const r=Math.max(1.85,radius*s);
    const x0=Math.max(1,Math.ceil(px-r)), x1=Math.min(N-2,Math.floor(px+r));
    const z0=Math.max(1,Math.ceil(pz-r)), z1=Math.min(N-2,Math.floor(pz+r));
    if(x1<x0||z1<z0)return;
    const scale=1/(r*r), data=this.field;
    // The mask stores truncated bytes. With v <= 3*d², contributions
    // below one byte cannot change any channel. Clip the circle by row.
    const peak=Math.max(foam,air,crest,agitation);
    if(peak<1)return;
    const floor=1/Math.sqrt(3*peak);
    for(let j=z0;j<=z1;j++){
      const h=1-(j-pz)*(j-pz)*scale;
      if(h<=floor)continue;
      const half=r*Math.sqrt(h-floor)+1e-7;
      const left=Math.max(x0,Math.ceil(px-half)),right=Math.min(x1,Math.floor(px+half));
      for(let i=left,k=(j*N+left)*4;i<=right;i++,k+=4){
        const d=h-(i-px)*(i-px)*scale;
        const v=d*d*(3-2*d);
        data[k]=Math.max(data[k],v*foam);
        data[k+1]=Math.max(data[k+1],v*air);
        data[k+2]=Math.max(data[k+2],v*crest);
        data[k+3]=Math.max(data[k+3],v*agitation);
      }
    }
  }

  // Every recorded section expands on its original heading. The apparent
  // half-angle narrows at high Froude number. These stamps affect only the
  // lighting and froth. HullWaves supplies the free surface and velocity.
  _crossSection(p,b,l,age,clip,sample){
    const fade=255*p.power*clip*(1-smoothstep(age,.15,lifetime));
    if(fade<1)return;
    const travel=Math.min(p.speed*age/b,19);
    const fn=p.speed/Math.sqrt(9.80665*l);
    const angle=.346-.139*smoothstep(fn,.46,1.3);
    const spread=.285+.053*travel;
    // Only the two bubble channels decay faster. The rib geometry and
    // roughness keep the original history, even when foam is turned off.
    const retain=this.life===lifetime?1:(1-smoothstep(age,.15,this.life))/(1-smoothstep(age,.15,lifetime));
    const wash=fade/(1+travel*.125);
    const phase=2*Math.PI*travel/(1.1+1.4*fn);
    const wave=fade/(1+.095*travel);
    const transverse=Math.max(0,Math.cos(phase))**2;
    if(sample%2===0)this._stamp(p.x,p.z,b*(.54+.074*travel),retain*wash*(.4+.16*transverse),
      retain*wash*.89,wave*.33*transverse,wash*.8);
    for(let side=-1;side<=1;side+=2){
      const ux=-p.dz*side*b,uz=p.dx*side*b;
      const spin=Math.sin(phase*.69+side*2.13);
      const jet=.18+.029*travel+.054*spin;
      this._stamp(p.x+ux*jet,p.z+uz*jet,b*spread,
        retain*wash*(.91+.084*spin),retain*wash,wave*.13,wash);
      // The leading rib sweeps outwards. Shorter curled ridges on its
      // inboard side break into packets with their own crest highlights.
      const edge=p.width+angle*travel+.078*spin;
      const rib=.177+.026*travel;
      const pulse=.5+.5*Math.cos(phase*1.12-.8+side*.21);
      this._stamp(p.x+ux*edge,p.z+uz*edge,b*rib,
        retain*wave*(.15+.61*pulse),retain*wave*.59,wave*(.75+.25*pulse),wave*.61);
      const echo=edge-(.32+.037*travel)*(.92+.36*Math.sin(phase*.73));
      const shoulder=wave*smoothstep(travel,.2,1.6);
      this._stamp(p.x+ux*echo,p.z+uz*echo,b*rib*.86,
        retain*shoulder*.46*(1-pulse),retain*shoulder*.48,shoulder*(.72-.37*pulse),shoulder*.55);
    }
  }

  // Use the clipped pressure shell for impact foam. This also covers
  // imported bows and wave strikes with the engine in neutral.
  _contact(body,b,l,power){
    const front=body.stats?.forwardContactZ,line=body.waterline;
    if(front==null||!body.bowCount)return;
    const root=Math.sqrt(clamp(b/3.5,.13,4));
    let budget=1800;
    for(let i=0;i<body.bowCount&&budget>0;i++){
      const c=body.bowContacts[i],j=c.offset;
      if(Math.min(c.az,c.bz)>front+l*.45)continue;
      const slam=smoothstep(-c.vy/root,.32,2.4);
      const hit=smoothstep(c.impact/root,.085,2.0);
      const strike=clamp((.14+.79*hit)*power+(.33+.66*hit)*slam,0,1);
      if(strike<.02)continue;
      const ax=line[j],az=line[j+2],dx=line[j+3]-ax,dz=line[j+5]-az;
      const steps=Math.min(budget,1+Math.floor(Math.hypot(dx,dz)*this.size/this.span));
      budget-=steps;
      for(let k=0;k<steps;k++){
        const t=(k+.5)/steps;
        const behind=(c.az+t*(c.bz-c.az)-front)/l;
        const intensity=255*strike*(1-smoothstep(behind,.21,.45));
        if(intensity<=1)continue;
        this._stamp(ax+dx*t,az+dz*t,b*(.086+.088*strike),
          intensity*.85,intensity,intensity*.52,intensity);
        // Trace the breaking shoulder outward from each wet edge. Leave
        // clear water between the spray root and the outer band of froth.
        const f=this.forward,side=Math.sign(c.ax+t*(c.bx-c.ax))||Math.sign(c.normalX);
        const curl=intensity*hit*(1-smoothstep(behind,.07,.29));
        if(curl>1&&side){
          const flare=side*b*(.075+.74*behind),lead=b*(.061-.24*behind);
          this._stamp(ax+dx*t+f.x*lead-f.z*flare,az+dz*t+f.z*lead+f.x*flare,
            b*(.085+.044*strike),.83*curl,.87*curl,.62*curl,.88*curl);
        }
      }
    }
  }

  // Follow the raised shoulders beyond the spray root. Locate the ridge
  // in the computed surface on each side so the white water fades when
  // the wave subsides. Use a weighted centre to avoid grid-cell jumps.
  _breakers(field,body,b,l,power,speed){
    const front=body.stats?.forwardContactZ;
    if(!field?.active||front==null||front>=(body.stats.contactLimit??0)||!body.bowCount||power<.02)return;
    const f=this.forward,o=this.origin,probe=this.probe??={};
    const angle=.326-.115*smoothstep(speed/Math.sqrt(9.80665*l),.46,1.3);
    const n=clamp(Math.ceil(l*14/b),20,108);
    for(let side=-1;side<=1;side+=2){
      for(let i=0;i<n;i++){
        const u=(i+.5)/n,d=u*l;
        const x=o.x-f.x*(front+d),z=o.z-f.z*(front+d);
        const mid=b*(.13+.204*(1-Math.exp(-2.2*d/b)))+angle*d;
        let weight=0,moment=0,height=0;
        for(let j=-5;j<=5;j++){
          const r=mid+j*b*.055;
          if(r<=0)continue;
          probe.h=probe.vx=probe.vy=probe.vz=0;
          const h=field.add(x-f.z*side*r,z+f.x*side*r,probe).h;
          if(h<=0)continue;
          const k=h*h*h*(1-j*j/34);
          weight+=k;moment+=k*r;height+=k*h;
        }
        if(weight===0)continue;
        const breaking=smoothstep(height/(weight*b),.007,.029);
        const fade=255*power*breaking*(1-smoothstep(u,.49,.98));
        if(fade<1)continue;
        const r=side*(moment/weight+.037*b);
        const shimmer=.86+.13*Math.cos(8*d/b+side*1.6-this.clock*3);
        this._stamp(x-f.z*r,z+f.x*r,b*(.104+.033*u)*shimmer,
          fade*shimmer,fade*.88,fade*.8,fade*.76);
      }
    }
  }

  // Integrate an elliptical strip, using independent texel spacing along
  // each axis. A long straight run preserves detail across the wake.
  deposit(x,z,radius,foam,air,{fx,fz,stretch}){
    const N=this.size,M=this.rows,dx=this.cellX,dz=this.cellZ;
    const cx=(x-this.sprayRect.x)/dx+.5*N-.5,cz=(z-this.sprayRect.y)/dz+.5*M-.5;
    const cross=Math.max(radius,1.35*(Math.abs(fz)*dx+Math.abs(fx)*dz));
    const along=Math.max(cross,radius*stretch,1.35*(Math.abs(fx)*dx+Math.abs(fz)*dz));
    const rx=(Math.abs(fx)*along+Math.abs(fz)*cross)/dx;
    const rz=(Math.abs(fz)*along+Math.abs(fx)*cross)/dz;
    const x0=Math.max(1,Math.ceil(cx-rx)),x1=Math.min(N-2,Math.floor(cx+rx));
    const z0=Math.max(1,Math.ceil(cz-rz)),z1=Math.min(M-2,Math.floor(cz+rz));
    const peak=Math.max(foam,air);
    if(peak<1||x1<x0||z1<z0)return;
    // Intersect each scanline with the rotated ellipse. Only the exact
    // kernel below contributes bytes, in the original deposition order.
    const l=1/(along*along),r=1/(cross*cross);
    const xx=fx*fx*l+fz*fz*r;
    const tilt=fx*fz*(r-l)/xx;
    const zz=(fx*fx+fz*fz)**2*l*r/xx;
    const support=1-1/Math.sqrt(3*peak)+1e-9;
    const data=this.fallout;
    for(let j=z0;j<=z1;j++){
      const v=(j-cz)*dz,room=support-v*v*zz;
      if(room<0)continue;
      const mid=cx+v*tilt/dx,half=Math.sqrt(room/xx)/dx;
      const left=Math.max(x0,Math.ceil(mid-half)),right=Math.min(x1,Math.floor(mid+half));
      for(let i=left,k=(j*N+left)*4;i<=right;i++,k+=4){
        const u=(i-cx)*dx;
        const a=(u*fx+v*fz)/along,c=(u*fz-v*fx)/cross;
        const d=1-a*a-c*c;
        const w=d*d*(3-2*d);
        // Overlapping spray leaves denser froth, bounded by full coverage.
        data[k]+=w*foam*(1-data[k]/255);
        data[k+1]+=w*air*(1-data[k+1]/255);
      }
    }
  }

  _settle(bow,drive,x,z,b){
    // Fit old turns as well as straight runs. Quantise the origin to texels
    // so the deposits remain planted when the camera or the boat moves.
    let x0=x,x1=x,z0=z,z1=z;
    for(const pool of [bow,drive]){
      if(!pool)continue;
      for(let i=0;i<pool.used;i++){
        const p=pool.recent(i);
        if(pool.time-p.time>=this.life)break;
        x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);
        z0=Math.min(z0,p.z);z1=Math.max(z1,p.z);
      }
    }
    const N=this.size,M=this.rows;
    const width=Math.max(12*b,x1-x0+12),depth=Math.max(12*b,z1-z0+12);
    const dx=this.cellX=Math.ceil(16*width/(N*.86))/16;
    const dz=this.cellZ=Math.ceil(16*depth/(M*.86))/16;
    this.sprayRect.set(Math.round((x0+x1)*.5/dx)*dx,Math.round((z0+z1)*.5/dz)*dz,
      1/(N*dx),1/(M*dz));
    this.fallout.fill(0);
    bow?.stamp(this,this.bowGain);
    drive?.stamp(this,this.driveGain);
  }

  update(dt,body,sea,boat,driveSpray,bowSpray,env=sea.conditions){
    const material=sea.water?.material,N=sea.sizes?.trailResolution??sea.profile?.trail??this.size;
    const rows=sea.sizes?.falloutResolution??Math.min(N,352);
    if(N!==this.size||rows!==this.rows){
      this.mask.dispose();
      this._allocate(N,rows);
      this.dirty=!!(this.span||this.cellX);
    }
    if(material!==this.material)this._install(material);
    this.rect.z=this.visible&&this.span?1/this.span:0;
    this.sprayRect.z=this.visible&&this.cellX?1/(N*this.cellX):0;
    const bg=env?.sprayGain??1,dg=env?.driveSprayGain??1;
    if(bg!==this.bowGain||dg!==this.driveGain){
      this.bowGain=bg;this.driveGain=dg;this.dirty=true;
    }
    const life=clamp(sea.conditions?.foamLife??lifetime,.5,lifetime);
    if(this.life!==life){this.life=life;this.dirty=true}
    if(!(dt>0)&&!this.dirty)return;
    this.clock+=Math.max(dt,0);
    const b=boat.beam,l=boat.length;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const center=this.origin.copy(body.cg).negate().applyQuaternion(body.q).add(body.pos);
    f.y=0;f.normalize();
    this.velocity.set(body.v.x,body.v.z);
    let speed=body.v.x*f.x+body.v.z*f.z;
    const reverse=speed<0;
    if(reverse)f.negate();
    speed=Math.abs(speed);
    const wet=body.stats?.wetted;
    const power=smoothstep(speed,.85,5.5)*(reverse ? .66 : 1)*
        (wet===undefined?1:smoothstep(wet,0,.065*b*l));
    const sternX=center.x-f.x*l*.46,sternZ=center.z-f.z*l*.46;
    const now=this.clock;
    const width=.53+.24*clamp((body.stats?.waterlineBeam??b)/b,0,1);
    if(power>.005){
      const prev=this.previous;
      const dist=prev?Math.hypot(sternX-prev.x,sternZ-prev.z):Infinity;
      if(!prev||dist>.09*b||now-prev.time>.14){
        const cuts=dist<l?clamp(Math.ceil(dist/(.11*b)),1,16):1;
        for(let i=1;i<=cuts;++i){
          const a=i/cuts,p=this.history[this.next];
          p.x=cuts===1?sternX:prev.x+(sternX-prev.x)*a;
          p.z=cuts===1?sternZ:prev.z+(sternZ-prev.z)*a;
          p.time=cuts===1?now:prev.time+(now-prev.time)*a;
          p.dx=f.x;p.dz=f.z;p.power=power;p.speed=speed;p.width=width;
          this.next=(this.next+1)%count;
          this.used=Math.min(this.used+1,count);
          this.previous=p;
        }
      }
    }else this.previous=null;
    while(this.used&&now-this.history[(this.next+count-this.used)%count].time>=lifetime)
      this.used--;
    let strike=false;
    for(let i=0;!this.used&&i<body.bowCount;i++){
      if(body.bowContacts[i].vy<-.32*Math.sqrt(clamp(b/3.5,.13,4))){strike=true;break}
    }
    const bow=bowSpray?.settling,drive=driveSpray?.settling;
    const settling=(bg>0&&bow?.active(life))||(dg>0&&drive?.active(life));
    if(!settling)this.sprayRect.z=this.cellX=this.cellZ=0;
    const near=this.used||strike||driveSpray?.active;
    if(!near&&!settling){
      this.rect.z=this.span=0;
      this.dirty=false;
      return;
    }
    this.dirty=!this.visible;
    if(this.dirty)return;
    if(settling)this._settle(bg>0?bow:null,dg>0?drive:null,sternX,sternZ,b);
    this.rect.w=1/b;
    if(!near){
      this.rect.z=this.span=0;
      this.mask.needsUpdate=true;
      return;
    }
    this.span=Math.max(22*b,l*5);
    const texel=this.span/N;
    this.rect.set(Math.round(sternX/texel)*texel,Math.round(sternZ/texel)*texel,1/this.span,1/b);
    this.field.fill(0);
    for(let i=0,j=0;i<this.used;i++,j++){
      const p=this.history[(this.next+count-1-i)%count];
      const age=now-p.time;
      const range=2*Math.max(Math.abs(p.x-this.rect.x),Math.abs(p.z-this.rect.y))/this.span;
      this._crossSection(p,b,l,age,1-smoothstep(range,.7,.95),j);
      if(age*p.speed>5*b)i+=3;
      else if(age*p.speed>2*b)i+=2;
      else if(age*p.speed>.73*b)i++;
    }
    if(!reverse||speed<.85)this._contact(body,b,l,power);
    if(!reverse)this._breakers(sea.interaction,body,b,l,power,speed);
    if(power>.005){
      const front=reverse?-.47*l:(body.stats?.forwardContactZ??-.4*l);
      const n=clamp(Math.ceil(12*l/b),16,96);
      for(let i=0;i<=n;i++){
        const u=i/n,reach=(1-u)*(.46*l-front);
        const breadth=b*(.07+(width-.07)*Math.sqrt(u));
        const radius=b*(.095+.14*u);
        const glow=power*247*smoothstep(u,.025,.31);
        for(let side=-1;side<=1;side+=2)
          this._stamp(sternX+f.x*reach-f.z*side*breadth,
            sternZ+f.z*reach+f.x*side*breadth,radius,
            glow*(.53+.27*Math.cos(5.8*u)),glow*.84,glow*.85,glow*.74);
      }
    }
    driveSpray?.stampWake(this);
    this.mask.needsUpdate=true;
  }

  dispose(){
    this._uninstall();this.mask.dispose();this.reset();
  }
}
