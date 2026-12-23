// The way of the evening cruise: a thin row of light dashes on the water that
// starts well ahead of the bow, and the next place on the shore. No gates, no
// clock. Whoever leaves the line for a look at a villa is not told off.
import * as T from 'three';

const {smoothstep}=T.MathUtils;

// Progress along an open line of points. Remembers where the boat was, so a
// line that passes near itself does not make it jump.
export class Way{
  constructor(line){
    this.line=line;this.at=[0];
    for(let i=1;i<line.length;i++)this.at.push(this.at[i-1]+Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]));
    this.length=this.at.at(-1);this.s=0;this.off=Infinity;
  }
  // Nearest point of the line to the boat: distance along it and beside it.
  follow(x,z,all=false){
    let best=Infinity,s=this.s;
    for(let i=1;i<this.line.length;i++){
      if(!all&&(this.at[i]<this.s-400||this.at[i-1]>this.s+900))continue;
      const [ax,az]=this.line[i-1],[bx,bz]=this.line[i],dx=bx-ax,dz=bz-az;
      const t=T.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1),0,1),d=Math.hypot(ax+t*dx-x,az+t*dz-z);
      if(d<best){best=d;s=this.at[i-1]+t*(this.at[i]-this.at[i-1])}
    }
    // Far off the known stretch: look at the whole line again.
    if(best>500&&!all)return this.follow(x,z,true);
    this.s=s;this.off=best;
    return this;
  }
  point(s,out=[0,0,0,0]){
    const {at,line}=this,q=T.MathUtils.clamp(s,0,this.length);
    let a=0,b=at.length-1;
    while(b-a>1){const m=a+b>>1;if(at[m]>q)b=m;else a=m}
    const t=(q-at[a])/(at[b]-at[a]),l=at[b]-at[a];
    out[0]=line[a][0]+t*(line[b][0]-line[a][0]);out[1]=line[a][1]+t*(line[b][1]-line[a][1]);
    out[2]=(line[b][0]-line[a][0])/l;out[3]=(line[b][1]-line[a][1])/l;
    return out;
  }
}

// Places in the order in which the cruise passes them.
export function placesAlong(line,names){
  const way=new Way(line);
  return names.map(([x,z,name,kind,note=''])=>{way.follow(x,z,true);return {x,z,name,kind,note,s:way.s,off:way.off}}).sort((a,b)=>a.s-b.s);
}
// The place that comes next, until the boat has passed it by.
export const nextPlace=(places,s)=>places.find(p=>p.s>s-60)??null;

const COUNT=64,GAP=11,LONG=4.6,WIDE=.17;
export class Guide{
  constructor(chart,sea){
    this.sea=sea;this.way=new Way(chart.line);
    this.places=placesAlong(chart.line,chart.names);this.next=this.places[0];
    const n=COUNT*4,index=[],fade=this.fade=new Float32Array(n),edge=new Float32Array(2*n);
    for(let i=0;i<COUNT;i++){
      const k=4*i;
      index.push(k,k+1,k+2,k+2,k+1,k+3);
      edge.set([-1,-1, 1,-1, -1,1, 1,1],2*k);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(new Float32Array(3*n),3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('fade',new T.BufferAttribute(fade,1).setUsage(T.DynamicDrawUsage));
    g.setAttribute('edge',new T.BufferAttribute(edge,2));
    g.setIndex(index);
    const material=new T.ShaderMaterial({name:'Cruise line',transparent:true,depthWrite:false,toneMapped:false,side:T.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4,uniforms:{light:{value:1}},
      vertexShader:`attribute float fade;attribute vec2 edge;varying float show;varying vec2 at;
        void main(){show=fade;at=edge;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float light;varying float show;varying vec2 at;
        void main(){
          vec2 d=abs(at),w=fwidth(at);
          float a=(1.-smoothstep(1.-1.6*w.x,1.,d.x))*(1.-smoothstep(.72,1.,d.y));
          gl_FragColor=vec4(vec3(1.,.93,.80)*light,show*a);
        }`});
    this.root=new T.Mesh(g,material);
    this.root.name='Cruise line';this.root.frustumCulled=false;this.root.renderOrder=18;this.root.userData.mirror=false;
    this.root.castShadow=false;
    this.water={};this.spot=[0,0,0,0];
  }
  update(trial,sea){
    const {way,spot}=this;
    way.follow(trial.x,trial.z);
    this.next=nextPlace(this.places,way.s);
    this.root.visible=way.s<way.length-20;
    if(!this.root.visible)return;
    const sun=sea.light?.intensity??2,{position,fade}=this.root.geometry.attributes;
    this.root.material.uniforms.light.value=.10+.22*sun;
    const first=Math.ceil((way.s+34)/GAP);
    for(let i=0;i<COUNT;i++){
      const s=(first+i)*GAP,ahead=s-way.s,[x,z,dx,dz]=way.point(s,spot);
      const show=s>way.length?0:.62*smoothstep(ahead,34,80)*(1-smoothstep(ahead,330,680))*(1-.6*smoothstep(way.off,60,260));
      const wide=WIDE*(1+ahead*.004),y=ahead<260?sea.sample(x,z,this.water,0).h+.05:.12;
      for(let k=0;k<4;k++){
        const u=(k&1?1:-1)*wide,v=(k&2?.5:-.5)*LONG;
        position.setXYZ(4*i+k,x+dx*v-dz*u,y,z+dz*v+dx*u);
        fade.setX(4*i+k,show);
      }
    }
    position.needsUpdate=fade.needsUpdate=true;
  }
  dispose(){this.root.geometry.dispose();this.root.material.dispose()}
}
