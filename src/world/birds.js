// Pelicans in line over the wave tops, gulls round the bridge, a frigatebird
// high above. All motion happens on the graphics card.
import * as T from 'three';
import {tags,tagSurface} from '../surface-tag.js';

// Wings of two segments, body, neck, head and bill in one small mesh. The
// second attribute says how far out on the wing a corner sits (signed).
function bird(){
  const p=[],w=[],c=[];
  const tri=(a,b,d,col)=>{for(const [x,y,z,s=0] of [a,b,d]){p.push(x,y,z);w.push(s);c.push(...col)}};
  const quad=(a,b,d,e,col)=>{tri(a,b,d,col);tri(a,d,e,col)};
  const brown=[.16,.13,.10],dark=[.05,.045,.04],pale=[.62,.60,.54],bill=[.45,.36,.2];
  // Body: a slim spindle along -Z.
  const rings=[[.52,.02],[.34,.085],[.08,.12],[-.2,.105],[-.42,.05]],n=6;
  for(let i=1;i<rings.length;i++)for(let k=0;k<n;k++){
    const a=k*2*Math.PI/n,b=(k+1)*2*Math.PI/n,[z0,r0]=rings[i-1],[z1,r1]=rings[i];
    quad([r0*Math.cos(a),r0*Math.sin(a),z0],[r1*Math.cos(a),r1*Math.sin(a),z1],[r1*Math.cos(b),r1*Math.sin(b),z1],[r0*Math.cos(b),r0*Math.sin(b),z0],Math.sin(a+.5)<-.2?pale:brown);
  }
  quad([-.05,.02,-.38],[.05,.02,-.38],[.035,.10,-.58],[-.035,.10,-.58],pale);
  quad([-.035,.13,-.56],[.035,.13,-.56],[.012,.06,-.98],[-.012,.06,-.98],bill);
  quad([-.02,.03,-.6],[.02,.03,-.6],[.01,.05,-.96],[-.01,.05,-.96],bill);
  tri([-.09,.0,.5],[.09,.0,.5],[0,.01,.74],dark);
  for(const s of [-1,1]){
    const a=[s*.08,.05,-.24,0],b=[s*.08,.04,.16,0],m=[s*.62,.05,-.30,s*.62],k=[s*.62,.04,.10,s*.62],e=[s*1.18,.05,-.06,s*1.18],f=[s*1.12,.04,.14,s*1.12];
    quad(a,m,k,b,brown);quad(m,e,f,k,dark);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('wing',new T.Float32BufferAttribute(w,1));
  g.setAttribute('color',new T.Float32BufferAttribute(c,3));
  g.computeVertexNormals();
  return g;
}

// flocks: [{kind:'line'|'circle',x,z,y,r,count,heading,speed,size,flap}]
export class Birds{
  constructor(flocks,sea){
    const n=flocks.reduce((s,f)=>s+f.count,0),track=new Float32Array(4*n),form=new Float32Array(4*n),style=new Float32Array(4*n);
    let i=0,seed=5;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    for(const f of flocks)for(let k=0;k<f.count;k++,i++){
      const line=f.kind==='line';
      track.set([f.x,f.y+(line?0:(rand()-.5)*f.y*.5),f.z,line?f.heading:f.r*(.6+.7*rand())],4*i);
      form.set([line?k*2.1+.5*rand():rand()*6.283,line?-1:rand()<.5?1:.8,line?k*1.25:0,line?f.r:0],4*i);
      style.set([f.speed*(line?1:.85+.3*rand()),f.size*(.92+.16*rand()),f.flap,rand()*6.283],4*i);
    }
    const g=bird();
    g.setAttribute('track',new T.InstancedBufferAttribute(track,4));
    g.setAttribute('form',new T.InstancedBufferAttribute(form,4));
    g.setAttribute('style',new T.InstancedBufferAttribute(style,4));
    const m=new T.MeshStandardMaterial({vertexColors:true,roughness:.8,side:T.DoubleSide});
    this.clock={value:0};
    m.onBeforeCompile=shader=>{
      shader.uniforms.birdClock=this.clock;
      shader.vertexShader=`attribute vec4 track,form,style;attribute float wing;uniform float birdClock;
        mat3 birdTurn;vec3 birdAt;
        void fly(){
          float t=birdClock,s=style.x;
          float yaw,bank=0.;
          if(form.y<0.){
            // A line glides back and forth between two far points.
            float reach=form.w,run=t*s+style.w*9.,lap=mod(run,2.*reach),way=lap<reach?1.:-1.;
            float along=(lap<reach?lap:2.*reach-lap)-.5*reach-way*form.x;
            vec2 d=vec2(sin(track.w),-cos(track.w));
            birdAt=vec3(track.x,track.y,track.z)+vec3(d.x,0.,d.y)*along+vec3(-d.y,0.,d.x)*(form.z*.6+14.*sin(run*.006));
            birdAt.y+=.35*sin(t*.8-form.x*.35);
            yaw=track.w+(way<0.?3.14159:0.);
          }else{
            float a=form.x+form.y*t*s/track.w;
            float r=track.w*(1.+.25*sin(t*.07+style.w));
            birdAt=vec3(track.x+r*cos(a),track.y+2.*sin(t*.11+style.w),track.z+r*sin(a));
            yaw=a+3.14159;bank=.35;
          }
          float c=cos(yaw),q=sin(yaw),cb=cos(bank),sb=sin(bank);
          birdTurn=mat3(c,0.,q, 0.,1.,0., -q,0.,c)*mat3(cb,sb,0., -sb,cb,0., 0.,0.,1.);
        }
        vec3 shape(vec3 p,float w){
          // A few beats, then a long glide.
          float beat=smoothstep(.35,.55,sin(birdClock*.55+style.w+form.x*.3))*style.z;
          float lift=abs(w)*(.10+.42*beat*sin(birdClock*9.+style.w)-.05*w*w);
          return vec3(p.x,p.y+lift,p.z)*style.y;
        }
      `+shader.vertexShader
        .replace('#include <beginnormal_vertex>','fly();vec3 objectNormal=birdTurn*normal;')
        .replace('#include <begin_vertex>','vec3 transformed=birdTurn*shape(position,wing)+birdAt;');
    };
    m.customProgramCacheKey=()=>'birds';
    tagSurface(m,tags.live);
    this.mesh=new T.InstancedMesh(g,m,n);
    const one=new T.Matrix4();
    for(let k=0;k<n;k++)this.mesh.setMatrixAt(k,one);
    this.mesh.frustumCulled=false;this.mesh.userData.mirror=false;this.mesh.name='Birds';
    this.root=this.mesh;
  }
  update(trial,sea){this.clock.value=sea.visualTime??sea.time}
  dispose(){this.mesh.geometry.dispose();this.mesh.material.dispose();this.mesh.dispose()}
}
