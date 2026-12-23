// A nautical chart of a course, from the depth table of the place or, until
// that exists, from the marks and the shore. The model is traced once per
// course. Painting goes to a canvas, once per size and look.
import {shoreRadius} from '../courses.js';

const {PI,min,max,floor,round,hypot,sin,cos}=Math;
export const palettes={
  day:{water:['#D4EAEE','#BAD5E1','#98C5F2','#73B6EF'],dry:'#83B295',land:'#C9B97A',coast:'#525A5C',edge:'#5E7C8C73',ink:'#101312',
    number:'#17323EBD',road:'#7A6E45',bridge:'#2B3032',route:'#FF5E1A',casing:'#101312',paper:'#D4EAEE'},
  night:{water:['#0A0E10','#121D22','#1B3039','#25495A'],dry:'#2E4A3E',land:'#4A4330',coast:'#8B8670',edge:null,ink:'#F4F2EB',
    number:null,road:null,bridge:'#9A937A',route:'#F4F2EB',casing:null,paper:'#0A0E10'}
};
// Closed rings around the cells whose value lies above level, by marching
// squares. Outside the grid counts as below, so every ring closes.
export function rings(value,cols,rows,level){
  const at=(i,j)=>i<0||j<0||i>=cols||j>=rows?-1e3:value(i,j);
  const next=new Map(),cut=new Map(),key=(i,j,down)=>((j+1)*(cols+2)+i+1)*2+down;
  const cross=(i,j,down)=>{
    const k=key(i,j,down);
    if(!cut.has(k)){
      const p=at(i,j),q=down?at(i,j+1):at(i+1,j);
      const t=min(.98,max(.02,(level-p)/(q-p)));
      cut.set(k,down?[i,j+t]:[i+t,j]);
    }
    return k;
  };
  let row=Array.from({length:cols+2},(_,i)=>at(i-1,-1)>level);
  for(let j=-1;j<rows;j++){
    const below=Array.from({length:cols+2},(_,i)=>at(i-1,j+1)>level);
    for(let i=-1;i<cols;i++){
      const a=row[i+1],b=row[i+2],c=below[i+2],d=below[i+1],code=a|b<<1|c<<2|d<<3;
      if(!code||code===15)continue;
      const top=()=>cross(i,j,0),left=()=>cross(i,j,1),right=()=>cross(i+1,j,1),low=()=>cross(i,j+1,0);
      if(code===5){next.set(top(),left());next.set(low(),right());continue}
      if(code===10){next.set(right(),top());next.set(left(),low());continue}
      const from=a&&!b?top():c&&!d?low():d&&!a?left():right();
      const to=b&&!a?top():d&&!c?low():a&&!d?left():right();
      next.set(from,to);
    }
    row=below;
  }
  const out=[];
  for(const start of next.keys()){
    if(!next.has(start))continue;
    const ring=[];
    for(let k=start;next.has(k);){ring.push(cut.get(k));const n=next.get(k);next.delete(k);k=n}
    if(ring.length>2)out.push(ring);
  }
  return out;
}
const area=ring=>ring.reduce((s,[x,y],i)=>{const [u,v]=ring[(i+1)%ring.length];return s+x*v-u*y},0)/2;
// Corners cut twice: the steps of the grid become the bends of a coast.
function soften(ring,times=2){
  for(;times--;)ring=ring.flatMap(([x,y],i)=>{const [u,v]=ring[(i+1)%ring.length];return [[.75*x+.25*u,.75*y+.25*v],[.25*x+.75*u,.25*y+.75*v]]});
  return ring;
}
const box=points=>points.reduce(([a,b,c,d],[x,z])=>[min(a,x),min(b,z),max(c,x),max(d,z)],[Infinity,Infinity,-Infinity,-Infinity]);

// A round line through the marks for courses without a surveyed one.
function through(gates){
  const n=gates.length,out=[];
  for(let i=0;i<n;i++){
    const p=[-1,0,1,2].map(d=>gates[(i+d+n)%n]);
    for(let k=0;k<12;k++){
      const t=k/12,w=[-t*t*t+2*t*t-t,3*t*t*t-5*t*t+2,-3*t*t*t+4*t*t+t,t*t*t-t*t].map(v=>v/2);
      out.push([p.reduce((s,g,j)=>s+w[j]*g.x,0),p.reduce((s,g,j)=>s+w[j]*g.z,0)]);
    }
  }
  return out;
}
const models=new Map();
export function chartModel(course){
  if(!models.has(course.id))models.set(course.id,build(course));
  return models.get(course.id);
}
function build(course){
  const {chart,gates}=course,line=chart?.line??(gates.length?through(gates):[]);
  const model={id:course.id,gates,line,names:[],lines:chart?.lines??[],marks:chart?.marks??[],credit:chart?.credit??'',depth:null,bands:[]};
  if(chart){
    const {x,z,cell,cols,rows}=chart.grid;
    model.limit=[x,z,x+cols*cell,z+rows*cell];
    model.depth=chart.depth;
    model.names=chart.names.map(([px,pz,text,kind])=>({x:px,z:pz,text,kind:kind??(/channel|bay|sound|pass/i.test(text)?'channel':'land')}));
    // Every second cell is enough for a sheet, and four times as quick.
    const s=cols>300?2:1,w=floor(cols/s),h=floor(rows/s);
    const field=new Float32Array(w*h);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++)field[j*w+i]=-chart.depth(x+(i+.5)*s*cell,z+(j+.5)*s*cell);
    const trace=(level,least)=>rings((i,j)=>field[j*w+i],w,h,level).filter(r=>Math.abs(area(r))>least)
      .map(r=>soften(r).map(([i,j])=>[x+(i+.5)*s*cell,z+(j+.5)*s*cell]));
    model.bands=[[-5,1],[-2,2],[-1,3]].map(([level,tint])=>({tint,rings:trace(level,3)}));
    model.dry=trace(-.2,2);model.land=trace(.35,1);
  }else if(course.shore){
    const [cx,cz,rx,rz]=course.shore,shore=k=>Array.from({length:240},(_,i)=>{const a=i*PI/120,r=shoreRadius(a)*k;return [cx+rx*r*cos(a),cz+rz*r*sin(a)]});
    model.lake=[shore(1),shore(.93),shore(.86)];
    model.stakes=course.trees;
  }
  model.box=box([...gates.map(g=>[g.x,g.z]),...line,...(model.lake&&!gates.length?model.lake[0]:[])]);
  return model;
}
// Where the sheet lies: the whole course with room around it, inside the survey.
export function sheet(model,w,h,{margin=.12,pad=[0,0,0,0]}={}){
  let [x0,z0,x1,z1]=model.box;
  if(!(x1>x0))[x0,z0,x1,z1]=[-1500,-1000,1500,1000];
  const [left,top,right,bottom]=pad,iw=w-left-right,ih=h-top-bottom;
  let k=min(iw/((x1-x0)*(1+2*margin)),ih/((z1-z0)*(1+2*margin)));
  if(model.limit)k=max(k,w/(model.limit[2]-model.limit[0]),h/(model.limit[3]-model.limit[1]));
  let ox=left+iw/2-k*(x0+x1)/2,oz=top+ih/2-k*(z0+z1)/2;
  if(model.limit){
    ox=min(-k*model.limit[0],max(w-k*model.limit[2],ox));
    oz=min(-k*model.limit[1],max(h-k*model.limit[3],oz));
  }
  return {k,ox,oz,w,h,x:v=>ox+k*v,y:v=>oz+k*v};
}

const hash=(i,j)=>{let h=Math.imul(i,374761393)+Math.imul(j,668265263);h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296};
// u: device pixels per rem. show: which layers. trace: [{points,gain}] of a run.
export function paintChart(ctx,model,view,{look='day',u=10,numbers=true,names=true,route=true,scale=true,start='Start and finish',trace=null,pick=null}={}){
  const C=palettes[look],{w,h,x:X,y:Y,k}=view,day=look==='day';
  const path=list=>{ctx.beginPath();for(const r of list){r.forEach(([a,b],i)=>i?ctx.lineTo(X(a),Y(b)):ctx.moveTo(X(a),Y(b)));ctx.closePath()}};
  const polyline=(list,closed)=>{ctx.beginPath();list.forEach(([a,b],i)=>i?ctx.lineTo(X(a),Y(b)):ctx.moveTo(X(a),Y(b)));if(closed)ctx.closePath()};
  const fill=(list,color)=>{path(list);ctx.fillStyle=color;ctx.fill('evenodd')};
  const stroke=(color,width)=>{ctx.strokeStyle=color;ctx.lineWidth=width*u;ctx.stroke()};
  const font=(size,weight,lean)=>{ctx.font=(lean?'italic ':'')+weight+' '+size*u+'px Inter,sans-serif'};
  const word=(text,a,b,color=C.ink,align='center',halo=C.paper)=>{
    ctx.textAlign=align;
    if(halo&&day){ctx.strokeStyle=halo+'B0';ctx.lineWidth=.5*u;ctx.strokeText(text,a,b)}
    ctx.fillStyle=color;ctx.fillText(text,a,b);
  };
  ctx.save();ctx.lineJoin=ctx.lineCap='round';ctx.textBaseline='alphabetic';
  ctx.fillStyle=C.water[0];ctx.fillRect(0,0,w,h);
  if(model.lake){
    ctx.fillStyle=C.land;ctx.fillRect(0,0,w,h);
    model.lake.forEach((ring,i)=>fill([ring],C.water[2-i]));
    path([model.lake[0]]);stroke(C.coast,day?.2:.12);
    for(const [a,b] of model.stakes){ctx.beginPath();ctx.arc(X(a),Y(b),day?.45*u:.2*u,0,2*PI);ctx.fillStyle=day?'#3E5A3C':C.dry;ctx.fill()}
  }
  for(const band of model.bands){fill(band.rings,C.water[band.tint]);if(C.edge)stroke(C.edge,.1)}
  if(model.dry){fill(model.dry,C.dry)}
  if(model.land){fill(model.land,C.land);stroke(C.coast,day?.2:.1)}
  for(const {kind,points} of model.lines){
    if(!C[kind])continue;
    polyline(points);if(kind==='bridge'&&day)stroke(C.paper,.8);
    stroke(C[kind],kind==='bridge'?.4:.22);
  }
  const taken=[];
  const free=(a,b,ww,hh)=>!taken.some(([p,q,r,s])=>Math.abs(a-p)<(ww+r)/2&&Math.abs(b-q)<(hh+s)/2);
  if(names){
    for(const n of model.names){
      const lean=n.kind==='channel';font(2,650,lean);
      const wide=ctx.measureText(n.text).width+1.2*u,a=X(n.x),b=Y(n.z);
      if(a<wide/2||a>w-wide/2||b<3*u||b>h-2*u)continue;
      taken.push([a,b-.7*u,wide,2.8*u]);
    }
  }
  if(numbers&&C.number&&model.depth){
    ctx.fillStyle=C.number;ctx.textAlign='center';
    const gx=6.2*u,gy=4.8*u,near=route||trace?model.line:[];
    for(let j=0;j*gy<h;j++)for(let i=0;i*gx<w;i++){
      const a=(i+.5+.5*(hash(i,j)-.5))*gx,b=(j+.6+.5*(hash(j,i)-.5))*gy,d=model.depth((a-view.ox)/k,(b-view.oz)/k);
      if(d<.4||!free(a,b,3*u,2*u)||near.some(([p,q])=>hypot(X(p)-a,Y(q)-b)<1.7*u))continue;
      const whole=floor(d),part=floor(d%1*10);
      font(1.25,500,true);ctx.fillText(whole,a,b);
      if(d<20){const o=ctx.measureText(String(whole)).width/2;font(.9,500,true);ctx.fillText(part,a+o+.3*u,b+.35*u)}
    }
  }
  if(names)for(const n of model.names){
    const lean=n.kind==='channel';font(2,650,lean);
    if(taken.some(([p,q])=>p===X(n.x)&&q===Y(n.z)-.7*u))word(n.text,X(n.x),Y(n.z));
  }
  const {gates,line}=model;
  if(gates.length&&(route||trace)){
    const g=gates[0],half=max(g.half,2.4*u/k);
    if(trace){polyline(line,true);ctx.setLineDash([.9*u,.7*u]);stroke(C.ink+'66',.2);ctx.setLineDash([])}
    else{polyline(line,true);if(C.casing)stroke(C.casing,1.05);stroke(C.route,day?.6:.34)}
    if(trace)for(const {points,flags,faint} of trace){
      polyline(points);stroke(day?'#F4F2EB':C.ink,faint?.5:1.45);
      if(faint){polyline(points);stroke(C.ink+'88',.25);continue}
      for(let i=1;i<points.length;){
        let j=i;while(j<points.length&&flags[j-1]===flags[i-1])j++;
        polyline(points.slice(i-1,j));
        if(!flags[i-1])ctx.setLineDash([1.6*u,1.1*u]);
        ctx.lineCap='butt';stroke(flags[i-1]?C.ink:pick?.slow??'#A93AA6',.85);ctx.lineCap='round';ctx.setLineDash([]);
        i=j;
      }
    }
    if(day){
      // The timing line lies across the course.
      ctx.beginPath();ctx.moveTo(X(g.x-half*g.dz),Y(g.z+half*g.dx));ctx.lineTo(X(g.x+half*g.dz),Y(g.z-half*g.dx));
      ctx.setLineDash([.8*u,.5*u]);ctx.lineCap='butt';stroke(C.ink,.5);ctx.setLineDash([]);
      const [cx,cz]=[(model.box[0]+model.box[2])/2,(model.box[1]+model.box[3])/2];
      if(!trace)for(const f of [.045,.105]){
        const i=floor(f*line.length),[a,b]=line[i],[c,d]=line[(i+1)%line.length];
        ctx.save();ctx.translate(X(a),Y(b));ctx.rotate(Math.atan2(d-b,c-a));
        ctx.beginPath();ctx.moveTo(-1.3*u,-1.3*u);ctx.lineTo(1.5*u,0);ctx.lineTo(-1.3*u,1.3*u);ctx.lineTo(-.6*u,0);ctx.closePath();
        ctx.fillStyle=C.casing;ctx.fill();ctx.restore();
      }
      font(2.6,850);
      // Marks closer together than a number is wide share one.
      let last=null;
      gates.forEach((m,i)=>{
        if(!i)return;
        const a=X(m.x),b=Y(m.z);
        if(last&&hypot(a-last[0],b-last[1])<3.2*u)return;
        last=[a,b];
        ctx.beginPath();ctx.arc(a,b,1.05*u,0,2*PI);ctx.fillStyle=C.route;ctx.fill();stroke(C.casing,.28);
        // The number stands outside the course.
        let s=m.dz,t=-m.dx;if((m.x+s-cx)**2+(m.z+t-cz)**2<(m.x-s-cx)**2+(m.z-t-cz)**2){s=-s;t=-t}
        word(String(i),a+2.6*s*u,b+2.6*t*u+.95*u);
      });
      font(2,700);
      const side=(g.x-cx)*g.dz-(g.z-cz)*g.dx>0?1:-1,a=X(g.x)+side*g.dz*3.6*u,b=Y(g.z)-side*g.dx*3.6*u;
      word(start,a,b+.7*u);
    }
  }
  if(scale){
    // One, two or five of a kind, about a sixth of the sheet.
    const want=.16*w/k,step=10**floor(Math.log10(want)),size=step*(want/step>=5?5:want/step>=2?2:1),a=4.8*u,b=h-4.4*u,l=size*k;
    ctx.fillStyle=C.ink;ctx.fillRect(a,b,l,.36*u);
    ctx.fillStyle=C.paper;for(const f of [.25,.75])ctx.fillRect(a+f*l,b+.06*u,l/4,.24*u);
    font(1.9,650);word('0',a,b-.6*u,C.ink,'left');word(size>=1000?size/1000+' km':size+' m',a+l,b-.6*u,C.ink,'right');
  }
  ctx.restore();
}
// Fit a canvas to its box in device pixels. Returns null when it has no size.
export function fitCanvas(canvas,cssW,cssH,ratio=globalThis.devicePixelRatio||1){
  const w=round(cssW*ratio),h=round(cssH*ratio);
  if(!w||!h)return null;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  return {w,h,ctx:canvas.getContext('2d')};
}
// The outline of a course for a list, as path data in a w x h box.
export function outline(course,w=100,h=72){
  const m=chartModel(course),line=m.line.length?m.line:m.lake?.[0]??[];
  if(!line.length)return '';
  const [x0,z0,x1,z1]=box(line),k=min(w/(x1-x0),h/(z1-z0)),step=max(1,floor(line.length/90));
  return 'M'+line.filter((_,i)=>i%step===0).map(([x,z])=>((x-(x0+x1)/2)*k+w/2).toFixed(1)+' '+((z-(z0+z1)/2)*k+h/2).toFixed(1)).join('L')+'Z';
}
