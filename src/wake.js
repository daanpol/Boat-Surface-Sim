import * as THREE from 'three';
import {FoamMap,farSpan,farSize} from './spray/foam-map.js';

const lifetime=9, count=224;
const {clamp,smoothstep}=THREE.MathUtils;

// Fill the masks of the water shader from the two squares of the foam map:
// a sharp one around the boat and a wide one planted in the world. Only the
// small eddies move with the local flow. The water draws bubbles and lace from
// these smooth densities, together with whitecaps and shore foam.
const normalGLSL=/* glsl */`
    if(trailRect.z>0.){
      // Sizes of both squares in texels, near on the left.
      vec2 atlas=vec2(textureSize(trailMask,0));
      vec2 nearUV=(world.xz-trailRect.xy)*trailRect.z,farUV=(world.xz-sprayRect.xy)*sprayRect.z;
      float nearEdge=max(abs(nearUV.x),abs(nearUV.y)),farEdge=max(abs(farUV.x),abs(farUV.y));
      vec2 eddy=texture2D(foamMap,world.xz*.049+time*vec2(.009,-.018)).rb-.5;
      vec2 fine=texture2D(foamMap,world.xz*.18+time*vec2(-.025,.014)+eddy*.13).rb-.5;
      vec2 warp=.80*eddy+.26*fine;
      if(farEdge<.49){
        float n=sprayRect.w;
        vec2 uv=clamp((farUV+warp*sprayRect.z*1.4+.5)*n,vec2(1.),vec2(n-1.))+vec2(trailRect.w,0.);
        vec4 far=texture2D(trailMask,uv/atlas)*(1.-smoothstep(.44,.49,farEdge));
        wakeFroth=far.r;wakeAir=far.g;
        wakeAge=far.b/max(far.r,.02);
      }
      if(nearEdge<.493){
        float n=trailRect.w;
        vec2 uv=clamp((nearUV+warp*trailRect.z+.5)*n,vec2(1.),vec2(n-1.));
        vec4 near=texture2D(trailMask,uv/atlas);
        // Keep the walls of the trough behind the transom clear and smooth.
        float hollow=smoothstep(.04,.77,-hullWave.x);
        near.rga*=vec3(1.)-hollow*vec3(.70,.74,.77);
        vec2 dx=vec2(1./atlas.x,0.),dy=vec2(0.,1./atlas.y);
        vec2 ridge=vec2(texture2D(trailMask,uv/atlas+dx).b-texture2D(trailMask,uv/atlas-dx).b,
                        texture2D(trailMask,uv/atlas+dy).b-texture2D(trailMask,uv/atlas-dy).b);
        slope+=ridge*((1.-.86*hollow)*.036*n*trailRect.z);
        slope+=near.a*(.40*fine+.23*eddy);
        // Fresh wash is as old as the time since the transom passed.
        wakeAge=mix(wakeAge,1.6*(1.-near.a),clamp(near.r/max(.05,near.r+wakeFroth),0.,1.));
        wakeFroth=max(wakeFroth,near.r)+.35*min(wakeFroth,near.r);
        wakeAir=max(wakeAir,near.g);
        wakeSlick=clamp(.75*near.a*(1.-near.r)+.6*hollow,0.,1.);
        float fresh=near.a*(1.-smoothstep(1.5,20.,length(world.xz-trailRect.xy)));
        wakeFlow=-.38*fresh*wakeVelocity;
      }
      wakeFroth*=foamScale.y;wakeAir*=foamScale.y;
      entrained=clamp(.86*wakeFroth+.46*wakeAir,0.,1.);
    }
`;
// Stand-in for a water shader that does not declare the masks itself. Delete
// it together with fallbackColour once the sea shades all of its foam.
const declareMasks='float wakeFroth=0.,wakeAir=0.,wakeSlick=0.,wakeAge=0.;vec2 wakeFlow=vec2(0.);\n';
const fallbackColour=/* glsl */`
    if(foamScale.x*foamScale.y>0. && wakeFroth+wakeAir>.004){
      float lod=log2(max(.0001,pixel*.3*float(textureSize(foamMap,0).x)));
      vec2 p=world.xz*.3+ripples*.036,flow=(foamVelocity+wakeFlow)*.3;
      vec4 rafts=foamFilm(p*.22+time*vec2(-.011,.016),max(0.,lod-2.6),flow*.22);
      vec4 films=foamFilm(p*.93+time*vec2(.019,-.032)+rafts.rb*.071,max(0.,lod-.65),flow*.93);
      vec4 beads=foamFilm(p*2.85,max(0.,lod+1.),flow*2.85);
      float gaps=.38*rafts.r+.29*films.b+.19*films.r+.14*beads.b;
      float rims=.61*films.g+.39*beads.g;
      float density=wakeFroth*(.68+.54*rafts.b);
      float foam=smoothstep(.40,1.05,density+2.85*(gaps-.5)+.22*rims);
      float lace=smoothstep(.12,.61,density+.77*(gaps-.5))*rims;
      foam=clamp(.83*foam+.49*lace,0.,1.)*smoothstep(.008,.44,density);
      float bubbles=clamp(wakeAir*(.53+.8*rafts.b+1.05*(films.b-.5)),0.,1.);
      vec3 lightWake=(.048+.952*day)*vec3(1.,1.-.20*dusk,1.-.38*dusk)*(.55+.45*shadow);
      color=mix(color,lightWake*vec3(.034,.32,.366),.57*foamScale.x*bubbles);
      color=mix(color,lightWake*vec3(.79,.92,.97)*(.58+.26*beads.r+.32*films.r+.26*rims),
        foamScale.x*min(.96,.85*foam+.13*min(1.,density)));
    }
`;

const capacity=4096;

export class Wake {
  // size is the number of texels along the near square.
  constructor(size=352){
    this.visible=true;
    this.mask={value:null};
    this.rect=new THREE.Vector4();this.sprayRect=new THREE.Vector4();
    this.origin=new THREE.Vector3();
    this.forward=new THREE.Vector3();
    this.velocity=new THREE.Vector2();
    this.near=new THREE.Vector3();
    this.history=Array.from({length:count},()=>({}));
    this.foam=new FoamMap(size,capacity);
    this.reset();
  }
  get size(){return this.foam.near}

  _install(material){
    this._uninstall();
    if(!material)return;
    const normal='/* KEEL_WAKE_NORMAL */',color='/* KEEL_WAKE_COLOUR */';
    if(!material.fragmentShader.includes(normal)||!material.fragmentShader.includes(color))return;
    this.material=material;
    // Geometry now comes from the same interaction grid as the hull forces.
    this.original=material.fragmentShader;
    material.uniforms.wakeVelocity={value:this.velocity};
    material.uniforms.trailMask=this.mask;
    material.uniforms.trailRect={value:this.rect};
    material.uniforms.sprayRect={value:this.sprayRect};
    const own=this.original.includes('float wakeFroth');
    material.fragmentShader=
      'uniform sampler2D trailMask;\nuniform vec4 trailRect,sprayRect;\nuniform vec2 wakeVelocity;\n'+
      this.original.replace(normal,(own?'':declareMasks)+normalGLSL+normal).replace(color,(own?'':fallbackColour)+color);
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
    this.rect.set(0,0,0,0);this.sprayRect.set(0,0,0,0);
    this.previous=this.dropped=null;
    this.foam.reset();
  }

  // Loads run from 0 to 1. The map keeps the largest value of each channel.
  stamp(x,z,radius,froth,air,crest,agitation){
    if(Math.max(froth,air,crest,agitation)<.004)return;
    this.foam.stamp(x,z,radius,froth,air,crest,agitation);
  }

  // Every recorded section expands on its original heading. The apparent
  // half-angle narrows at high Froude number. These stamps affect only the
  // lighting and froth. HullWaves supplies the free surface and velocity.
  _crossSection(p,b,l,age,clip,sample){
    const fade=p.power*clip*(1-smoothstep(age,.15,lifetime));
    if(fade<.004)return;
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
    if(sample%2===0)this.stamp(p.x,p.z,b*(.54+.074*travel),retain*wash*(.4+.16*transverse),
      retain*wash*.89,wave*.33*transverse,wash*.8);
    for(let side=-1;side<=1;side+=2){
      const ux=-p.dz*side*b,uz=p.dx*side*b;
      const spin=Math.sin(phase*.69+side*2.13);
      const jet=.18+.029*travel+.054*spin;
      this.stamp(p.x+ux*jet,p.z+uz*jet,b*spread,
        retain*wash*(.91+.084*spin),retain*wash,wave*.13,wash);
      // The leading rib sweeps outwards. Shorter curled ridges on its
      // inboard side break into packets with their own crest highlights.
      const edge=p.width+angle*travel+.078*spin;
      const rib=.177+.026*travel;
      const pulse=.5+.5*Math.cos(phase*1.12-.8+side*.21);
      this.stamp(p.x+ux*edge,p.z+uz*edge,b*rib,
        retain*wave*(.15+.61*pulse),retain*wave*.59,wave*(.75+.25*pulse),wave*.61);
      const echo=edge-(.32+.037*travel)*(.92+.36*Math.sin(phase*.73));
      const shoulder=wave*smoothstep(travel,.2,1.6);
      this.stamp(p.x+ux*echo,p.z+uz*echo,b*rib*.86,
        retain*shoulder*.46*(1-pulse),retain*shoulder*.48,shoulder*(.72-.37*pulse),shoulder*.55);
    }
  }

  // Use the clipped pressure shell for impact foam. This also covers
  // imported bows and wave strikes with the engine in neutral.
  _contact(body,b,l,power){
    const front=body.stats?.forwardContactZ,line=body.waterline;
    if(front==null||!body.bowCount)return;
    const root=Math.sqrt(clamp(b/3.5,.13,4));
    let budget=700;
    for(let i=0;i<body.bowCount&&budget>0;i++){
      const c=body.bowContacts[i],j=c.offset;
      if(Math.min(c.az,c.bz)>front+l*.45)continue;
      const slam=smoothstep(-c.vy/root,.32,2.4);
      const hit=smoothstep(c.impact/root,.085,2.0);
      const strike=clamp((.14+.79*hit)*power+(.33+.66*hit)*slam,0,1);
      if(strike<.02)continue;
      const ax=line[j],az=line[j+2],dx=line[j+3]-ax,dz=line[j+5]-az;
      const steps=Math.min(budget,1+Math.floor(Math.hypot(dx,dz)/(.055*b)));
      budget-=steps;
      for(let k=0;k<steps;k++){
        const t=(k+.5)/steps;
        const behind=(c.az+t*(c.bz-c.az)-front)/l;
        const intensity=strike*(1-smoothstep(behind,.21,.45));
        if(intensity<=.004)continue;
        this.stamp(ax+dx*t,az+dz*t,b*(.086+.088*strike),
          intensity*.85,intensity,intensity*.52,intensity);
        // Trace the breaking shoulder outward from each wet edge. Leave
        // clear water between the spray root and the outer band of froth.
        const f=this.forward,side=Math.sign(c.ax+t*(c.bx-c.ax))||Math.sign(c.normalX);
        const curl=intensity*hit*(1-smoothstep(behind,.07,.29));
        if(curl>.004&&side){
          const flare=side*b*(.075+.74*behind),lead=b*(.061-.24*behind);
          this.stamp(ax+dx*t+f.x*lead-f.z*flare,az+dz*t+f.z*lead+f.x*flare,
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
        const fade=power*breaking*(1-smoothstep(u,.49,.98));
        if(fade<.004)continue;
        const r=side*(moment/weight+.037*b);
        const shimmer=.86+.13*Math.cos(8*d/b+side*1.6-this.clock*3);
        this.stamp(x-f.z*r,z+f.x*r,b*(.104+.033*u)*shimmer,
          fade*shimmer,fade*.88,fade*.8,fade*.76);
      }
    }
  }

  update(dt,body,sea,boat,driveSpray,field){
    const material=sea.water?.material,N=sea.sizes?.trailResolution??sea.profile?.trail??this.size;
    if(N!==this.size){this.foam.dispose();this.foam=new FoamMap(N,capacity)}
    if(material!==this.material)this._install(material);
    if(!this.visible){this.rect.z=0;return}
    if(!(dt>0)){this._publish();return}
    this.clock+=dt;
    this.life=clamp(sea.conditions?.foamLife??lifetime,.5,lifetime);
    this.foam.begin();
    const near=this._trail(dt,body,sea,boat,driveSpray);
    if(!near)this.span=0;
    this._draw(dt,sea,field,near);
  }

  // The map shows what has been drawn last. While paused nothing changes.
  _publish(){
    const {foam}=this;
    this.mask.value=foam.texture;
    this.rect.set(this.near.x,this.near.y,foam.blank?0:this.near.z||1e-6,foam.near);
    this.sprayRect.set(foam.uniforms.farRect.value.x,foam.uniforms.farRect.value.y,1/farSpan,farSize);
  }

  _draw(dt,sea,field,near){
    if(!field?.renderer)return;
    const {life}=this,{place,heading,parcels,light}=field;
    this.foam.watch(parcels.state,light.uniforms.familyGain,field.quads);
    this.foam.update(field.renderer,{dt,tick:parcels.steps,near:near?this.near:null,
      x:place.x-.36*farSpan*heading.x,z:place.z-.36*farSpan*heading.y,
      keepFroth:Math.exp(-3.1*dt/life),keepAir:Math.exp(-4.4*dt/life)});
    this._publish();
  }

  // Everything around the boat that follows from its present motion and the
  // sections it has recorded. Returns whether there is anything to draw.
  _trail(dt,body,sea,boat,driveSpray){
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
    if(!this.used&&!strike&&!driveSpray?.active)return false;
    this.span=Math.max(22*b,l*5);
    const texel=this.span/this.size,near=this.near;
    near.set(Math.round(sternX/texel)*texel,Math.round(sternZ/texel)*texel,1/this.span);
    for(let i=0,j=0;i<this.used;i++,j++){
      const p=this.history[(this.next+count-1-i)%count];
      const age=now-p.time;
      const range=2*Math.max(Math.abs(p.x-near.x),Math.abs(p.z-near.y))/this.span;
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
        const glow=.97*power*smoothstep(u,.025,.31);
        for(let side=-1;side<=1;side+=2)
          this.stamp(sternX+f.x*reach-f.z*side*breadth,
            sternZ+f.z*reach+f.x*side*breadth,radius,
            glow*(.53+.27*Math.cos(5.8*u)),glow*.84,glow*.85,glow*.74);
      }
    }
    driveSpray?.stampWake(this);
    this._leave(sternX,sternZ,f,b,width,power,speed,dt);
    return true;
  }

  // The transom leaves two strips of foam and a churned middle in the world.
  // Loads are per metre travelled, so speed does not change their density.
  _leave(x,z,f,b,width,power,speed,dt){
    const last=this.dropped,step=.32*b,way=last?Math.hypot(x-last.x,z-last.z):Infinity;
    if(!(way<4*b+2*speed*dt+20)){this.dropped={x,z};return}
    const n=Math.min(40,Math.floor(way/step));
    for(let i=1;i<=n;i++){
      const t=i*step/way,px=last.x+(x-last.x)*t,pz=last.z+(z-last.z)*t;
      const puff=.72+.28*Math.sin(1.7*px+2.3*pz)*Math.sin(.6*px-.9*pz);
      for(const [side,r,froth,air] of [[0,.46,.34,.62],[-1,.30,.46,.40],[1,.30,.46,.40]]){
        const out=side*width*b*.92;
        this.foam.leave(px-f.z*out,pz+f.x*out,r*b,power*puff*froth,power*puff*air);
      }
    }
    if(n){last.x+=(x-last.x)*n*step/way;last.z+=(z-last.z)*n*step/way}
  }

  dispose(){
    this._uninstall();this.foam.dispose();
  }
}
