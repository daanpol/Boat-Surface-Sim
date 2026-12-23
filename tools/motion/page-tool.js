// Frame reader for a video page (YouTube). Paste into the page, then OM.load(id), OM.over(..), OM.step(..), OM.go(..).
window.OM={frames:[]};
OM.v=function v(){return document.querySelector('video')};
OM.take=async function take(t0,secs,o={}){const v=this.v(),{crop=null,scale=1,rate=.5}=o;this.done=null;v.muted=true;v.pause();v.currentTime=t0;await new Promise(r=>{v.addEventListener('seeked',r,{once:true});setTimeout(r,8000)});
  const c=crop||[0,0,v.videoWidth,v.videoHeight],W=Math.round(c[2]*scale),H=Math.round(c[3]*scale);
  this.frames=[];this.crop=c;this.scale=scale;const cv=new OffscreenCanvas(W,H),g=cv.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';
  v.playbackRate=rate;let last=-1;const self=this;
  await new Promise(async done=>{const end=setTimeout(done,(secs/rate+30)*1000);v.addEventListener('ended',()=>{clearTimeout(end);done()},{once:true});
   const f=(n,m)=>{if(m.mediaTime>t0+secs){clearTimeout(end);done();return}
     if(m.mediaTime!==last){last=m.mediaTime;g.drawImage(v,c[0],c[1],c[2],c[3],0,0,W,H);const d=g.getImageData(0,0,W,H).data,y=new Uint8Array(W*H);for(let i=0,j=0;i<d.length;i+=4)y[j++]=(d[i]*77+d[i+1]*150+d[i+2]*29)>>8;self.frames.push({t:m.mediaTime,n:m.presentedFrames,W,H,y})}
     v.requestVideoFrameCallback(f)};v.requestVideoFrameCallback(f);await v.play().catch(()=>{})});
  v.pause();v.playbackRate=1;const T=this.frames.map(f=>f.t),dt=T.slice(1).map((x,i)=>x-T[i]).sort((a,b)=>a-b);
  return this.done={n:T.length,t0:T[0],t1:T.at(-1),dtMed:dt[dt.length>>1],dtMax:dt.at(-1),dtMin:dt[0],W,H}};
OM.sheet=function sheet(ix,crop,cols,marks){let c=document.getElementById('omsheet');if(!c){c=document.createElement('canvas');c.id='omsheet';c.style.cssText='position:fixed;left:0;top:0;z-index:99999;background:#000';document.body.append(c)}
  c.style.display='block';const vw=innerWidth,vh=innerHeight;c.width=vw;c.height=vh;const g=c.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,vw,vh);
  const w=Math.floor(vw/cols),k=w/crop[2],h=Math.floor(crop[3]*k);
  ix.forEach((i,j)=>{const f=this.frames[i];if(!f)return;const im=new ImageData(f.W,f.H);for(let q=0,p=0;q<f.y.length;q++){im.data[p++]=im.data[p++]=im.data[p++]=f.y[q];im.data[p++]=255}
   const t=new OffscreenCanvas(f.W,f.H);t.getContext('2d').putImageData(im,0,0);const x=(j%cols)*w,y=Math.floor(j/cols)*h;g.drawImage(t,crop[0],crop[1],crop[2],crop[3],x,y,w-2,h-2);
   g.fillStyle='#ff0';g.font='12px sans-serif';g.fillText('#'+i+' '+f.t.toFixed(3),x+4,y+13);
   if(marks)for(const m of marks(i)){g.strokeStyle='#0f0';g.strokeRect(x+(m[0]-crop[0])*k-4,y+(m[1]-crop[1])*k-4,8,8)}});return [vw,vh,w,h]};
OM.hide=function hide(){const c=document.getElementById('omsheet');if(c)c.style.display='none'};
OM.ncc=function ncc(A,ax,ay,B,bx,by,r){const W=A.W;let sa=0,sb=0,n=0;for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){sa+=A.y[(ay+y)*W+ax+x];sb+=B.y[(by+y)*W+bx+x];n++}
  sa/=n;sb/=n;let ab=0,aa=0,bb=0;for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++){const p=A.y[(ay+y)*W+ax+x]-sa,q=B.y[(by+y)*W+bx+x]-sb;ab+=p*q;aa+=p*p;bb+=q*q}return ab/Math.sqrt(aa*bb+1e-6)};
OM.track=function track(x0,y0,{r=14,s=14,from=0,refresh=0}={}){const F=this.frames,out=[];let ref=F[from],px=x0,py=y0,rx=x0,ry=y0,gx=x0,gy=y0;
  for(let i=from;i<F.length;i++){const B=F[i];let best=-2,mx=0,my=0;const cx=Math.round(gx),cy=Math.round(gy);const S=[];
   for(let y=-s;y<=s;y++)for(let x=-s;x<=s;x++){const X=cx+x,Y=cy+y;if(X-r<0||Y-r<0||X+r>=B.W||Y+r>=B.H){S.push(-2);continue}const q=this.ncc(ref,rx,ry,B,X,Y,r);S.push(q);if(q>best){best=q;mx=x;my=y}}
   const N=2*s+1,at=(x,y)=>S[(y+s)*N+x+s];let fx=0,fy=0;if(Math.abs(mx)<s&&Math.abs(my)<s){const a=at(mx-1,my),c=at(mx+1,my),d=at(mx,my-1),e=at(mx,my+1);fx=(a-c)/(2*(a-2*best+c)||1);fy=(d-e)/(2*(d-2*best+e)||1)}
   px=cx+mx+fx;py=cy+my+fy;if(best>.4){gx=px;gy=py}out.push([B.t,+px.toFixed(2),+py.toFixed(2),+best.toFixed(3)])}
  return out};
OM.step=async function(t0,n,o={}){const v=this.v(),{crop=null,scale=1,fps=30}=o;this.done=null;this.stop=false;v.muted=true;v.pause();
  const c=crop||[0,0,v.videoWidth,v.videoHeight],W=Math.round(c[2]*scale),H=Math.round(c[3]*scale);this.frames=[];this.crop=c;this.scale=scale;
  const cv=new OffscreenCanvas(W,H),g=cv.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';const b=performance.now();
  const k0=Math.round(t0*fps);
  for(let i=0;i<n&&!this.stop;i++){const t=(k0+i+.5)/fps;if(t>v.duration)break;
    await new Promise(r=>{let ok=false;const f=()=>{if(!ok){ok=true;r()}};v.addEventListener('seeked',f,{once:true});setTimeout(f,5000);v.currentTime=t});
    g.drawImage(v,c[0],c[1],c[2],c[3],0,0,W,H);const d=g.getImageData(0,0,W,H).data,y=new Uint8Array(W*H);for(let q=0,j=0;q<d.length;q+=4)y[j++]=(d[q]*77+d[q+1]*150+d[q+2]*29)>>8;
    this.frames.push({t:(k0+i)/fps,W,H,y})}
  // share of frames equal to the one before
  let same=0;for(let i=1;i<this.frames.length;i++){const A=this.frames[i-1].y,B=this.frames[i].y;let s=0;for(let q=0;q<A.length;q+=97)s+=Math.abs(A[q]-B[q]);this.frames[i].d=s/(A.length/97);if(this.frames[i].d<.15)same++}
  return this.done={n:this.frames.length,same,ms:Math.round(performance.now()-b),W,H}};
OM.trackAll=async function(pts,ref,a,b,{r=13,s=12}={}){const F=this.frames,out={t:F.slice(a,b).map(f=>+f.t.toFixed(4)),ref,p:{}};
 for(const [k,[x0,y0]] of Object.entries(pts)){const res=new Array(b-a);const R=F[ref];
  // template once
  const N=2*r+1,T=new Float32Array(N*N);let m=0;for(let y=0;y<N;y++)for(let x=0;x<N;x++)m+=T[y*N+x]=R.y[(y0-r+y)*R.W+x0-r+x];m/=N*N;let tt=0;for(let i=0;i<T.length;i++){T[i]-=m;tt+=T[i]*T[i]}
  const at=(B,X,Y)=>{if(X-r<0||Y-r<0||X+r>=B.W||Y+r>=B.H)return -2;let sb=0,bb=0,ab=0,i=0;for(let y=-r;y<=r;y++){let o=(Y+y)*B.W+X-r;for(let x=0;x<N;x++,o++,i++){const q=B.y[o];sb+=q;bb+=q*q;ab+=T[i]*q}}const v=bb-sb*sb/(N*N);return ab/Math.sqrt(tt*v+1e-6)};
  for(const dir of [1,-1]){let gx=x0,gy=y0,vx=0,vy=0;for(let i=ref;i>=a&&i<b;i+=dir){const B=F[i],cx=Math.round(gx+vx),cy=Math.round(gy+vy);let best=-3,mx=0,my=0;const M=2*s+1,S=new Float32Array(M*M);
    for(let y=-s;y<=s;y++)for(let x=-s;x<=s;x++){const q=at(B,cx+x,cy+y);S[(y+s)*M+x+s]=q;if(q>best){best=q;mx=x;my=y}}
    let fx=0,fy=0;if(Math.abs(mx)<s&&Math.abs(my)<s){const g=(x,y)=>S[(y+s)*M+x+s],A=g(mx-1,my),C=g(mx+1,my),D=g(mx,my-1),E=g(mx,my+1);fx=(A-C)/(2*(A-2*best+C)||1);fy=(D-E)/(2*(D-2*best+E)||1)}
    const px=cx+mx+fx,py=cy+my+fy;res[i-a]=[+px.toFixed(3),+py.toFixed(3),+best.toFixed(3)];if(best>.5){gx=px;gy=py}}}
  out.p[k]=res;await new Promise(r=>setTimeout(r,0))}
 return out};
OM.corners=function(f,rect,n,gap=22,m=14){const {W,H,y}=f,[x0,y0,w,h]=rect.map(Math.round),c=[];
 for(let Y=Math.max(m,y0);Y<Math.min(H-m,y0+h);Y+=2)for(let X=Math.max(m,x0);X<Math.min(W-m,x0+w);X+=2){let xx=0,yy=0,xy=0;for(let j=-5;j<=5;j++)for(let i=-5;i<=5;i++){const o=(Y+j)*W+X+i,gx=y[o+1]-y[o-1],gy=y[o+W]-y[o-W];xx+=gx*gx;yy+=gy*gy;xy+=gx*gy}
  c.push([(xx+yy)/2-Math.sqrt(((xx-yy)/2)**2+xy*xy),X,Y])}
 c.sort((a,b)=>b[0]-a[0]);const out=[];for(const p of c){if(out.length>=n)break;if(out.every(q=>Math.hypot(q[1]-p[1],q[2]-p[2])>gap))out.push(p)}return out};
OM.plan=function(ref,parts,n=9,gap=22){const pts={};for(const [k,r] of Object.entries(parts))this.corners(this.frames[ref],r,n,gap).forEach((c,i)=>pts[k+'_'+i]=[c[1],c[2]]);return pts};
OM.load=async function(id,q='hd1080'){const p=document.querySelector('#movie_player');this.hide();p.loadVideoById({videoId:id,suggestedQuality:q});p.setPlaybackQualityRange?.('hd720',q);const v=this.v();v.muted=true;
 for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,500));v.muted=true;if(p.getVideoData?.().video_id===id&&v.videoWidth&&v.readyState>=2&&!p.classList.contains('ad-showing'))break}
 v.pause();return {id:p.getVideoData?.().video_id,title:p.getVideoData?.().title,by:p.getVideoData?.().author,w:v.videoWidth,h:v.videoHeight,d:v.duration,ad:p.classList.contains('ad-showing'),q:p.getPlaybackQuality(),fps:p.getStatsForNerds?.().resolution}};
OM.over=async function(a,b,n,cols=4){const v=this.v();let c=document.getElementById('omsheet');c.style.display='block';const vw=innerWidth,vh=innerHeight;c.width=vw;c.height=vh;const g=c.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,vw,vh);const w=Math.floor(vw/cols),h=Math.floor(w*v.videoHeight/v.videoWidth);v.pause();
 for(let i=0;i<n;i++){const t=a+(b-a)*(i+.5)/n;await new Promise(r=>{let ok=0;const f=()=>{if(!ok){ok=1;r()}};v.addEventListener('seeked',f,{once:true});setTimeout(f,4000);v.currentTime=t});const x=i%cols*w,y=Math.floor(i/cols)*h;g.drawImage(v,x,y,w-2,h-2);g.fillStyle='#ff0';g.font='13px sans-serif';g.fillText(t.toFixed(1),x+4,y+14)}return [vw,vh,w,h]};
OM.trackR=async function(pts,ref,a,b,{r=9,s=12,renew=.86,least=.6}={}){const F=this.frames,out={t:F.slice(a,b).map(f=>+f.t.toFixed(4)),ref:ref-a,p:{}},N=2*r+1,M=2*s+1;
 const cut=(f,x,y)=>{if(x-r<0||y-r<0||x+r>=f.W||y+r>=f.H)return null;const T=new Float32Array(N*N);let m=0,tt=0;for(let j=0;j<N;j++)for(let i=0;i<N;i++)m+=T[j*N+i]=f.y[(y-r+j)*f.W+x-r+i];m/=N*N;for(let i=0;i<T.length;i++){T[i]-=m;tt+=T[i]*T[i]}return {T,tt}};
 for(const [k,[x0,y0]] of Object.entries(pts)){const res=new Array(b-a).fill(null);
  for(const dir of [1,-1]){let tp=cut(F[ref],x0,y0),ox=0,oy=0,gx=x0,gy=y0,vx=0,vy=0,lost=0;if(!tp)break;
   for(let i=ref;i>=a&&i<b;i+=dir){const B=F[i],cx=Math.round(gx+vx-ox),cy=Math.round(gy+vy-oy),S=new Float32Array(M*M);let best=-3,mx=0,my=0;
    for(let y=-s;y<=s;y++)for(let x=-s;x<=s;x++){const X=cx+x,Y=cy+y;let q=-2;if(X-r>=0&&Y-r>=0&&X+r<B.W&&Y+r<B.H){let sb=0,bb=0,ab=0,n=0;for(let j=-r;j<=r;j++){let o=(Y+j)*B.W+X-r;for(let u=0;u<N;u++,o++,n++){const z=B.y[o];sb+=z;bb+=z*z;ab+=tp.T[n]*z}}const v=bb-sb*sb/(N*N);q=v<N*N*4?-1:ab/Math.sqrt(tp.tt*v+1)}S[(y+s)*M+x+s]=q;if(q>best){best=q;mx=x;my=y}}
    let fx=0,fy=0;if(Math.abs(mx)<s&&Math.abs(my)<s){const g=(x,y)=>S[(y+s)*M+x+s],A=g(mx-1,my),C=g(mx+1,my),D=g(mx,my-1),E=g(mx,my+1);fx=Math.max(-.6,Math.min(.6,(A-C)/(2*(A-2*best+C)||1)));fy=Math.max(-.6,Math.min(.6,(D-E)/(2*(D-2*best+E)||1)))}
    const px=cx+mx+fx+ox,py=cy+my+fy+oy;
    if(best<least){if(++lost>4)break;gx+=vx;gy+=vy;continue}
    lost=0;if(i!==ref){vx=.6*(px-gx)+.4*vx;vy=.6*(py-gy)+.4*vy}gx=px;gy=py;res[i-a]=[+px.toFixed(3),+py.toFixed(3),+Math.min(1,best).toFixed(3)];
    if(best<renew){const X=Math.round(px-ox),Y=Math.round(py-oy),t2=cut(B,X,Y);if(t2){tp=t2;ox=px-X;oy=py-Y}}}}
  out.p[k]=res;await new Promise(r=>setTimeout(r,0))}
 return out};
OM.go=function(parts,ref,a,b,o={}){const F=this.frames;this.pts={};for(const [k,[rect,n,g]] of Object.entries(parts))this.corners(F[ref],rect,n,g,o.m||14).forEach((c,i)=>this.pts[k+'_'+i]=[c[1],c[2]]);this.res=null;this.trackR(this.pts,ref,a,b,o).then(r=>this.res={clip:OM.v().getAttribute('data-id')||document.querySelector('#movie_player').getVideoData().video_id,fps:o.fps||60,crop:this.crop,scale:this.scale,...r}).catch(e=>this.res={err:e.message});return Object.keys(this.pts).length};
OM.at=async function(ts,cols){const v=this.v(),c=document.getElementById('omsheet');c.style.display='block';const vw=innerWidth,vh=innerHeight;c.width=vw;c.height=vh;const g=c.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,vw,vh);const w=Math.floor(vw/cols),h=Math.floor(w*v.videoHeight/v.videoWidth);
 for(let i=0;i<ts.length;i++){await new Promise(r=>{let ok=0;const f=()=>{if(!ok){ok=1;r()}};v.addEventListener('seeked',f,{once:true});setTimeout(f,5000);v.currentTime=ts[i]});const x=i%cols*w,y=Math.floor(i/cols)*h;g.drawImage(v,x,y,w-2,h-2);g.fillStyle='#ff0';g.font='13px sans-serif';g.fillText(ts[i].toFixed(1),x+4,y+14)}};
