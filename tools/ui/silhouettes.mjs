// Trace the side view of every boat from the model that the build really shows,
// drives included, and write src/ui/silhouettes.js. Run it again after a boat has changed:
//   node tools/ui/silhouettes.mjs [Keel-dev.html]
import fs from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {openPage} from './walk.mjs';
import {gpuSlot} from '../gpu-slots.mjs';
import {rings} from '../../src/ui/chart-art.js';
import {boats} from '../../src/ui/boats.js';

const perMetre=80,tolerance=.012;
// Douglas and Peucker on a closed ring.
function thin(points,t){
  if(points.length<4)return points;
  const [a,b]=[points[0],points.at(-1)],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1e-9;
  let far=0,at=0;
  for(let i=1;i<points.length-1;i++){
    const p=points[i],d=l<1e-6?Math.hypot(p[0]-a[0],p[1]-a[1]):Math.abs((b[0]-a[0])*(a[1]-p[1])-(a[0]-p[0])*(b[1]-a[1]))/l;
    if(d>far){far=d;at=i}
  }
  return far>t?[...thin(points.slice(0,at+1),t).slice(0,-1),...thin(points.slice(at),t)]:[a,b];
}
const area=r=>Math.abs(r.reduce((s,[x,y],i)=>{const [u,v]=r[(i+1)%r.length];return s+x*v-u*y},0)/2);

const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--mute-audio','--allow-file-access-from-files']});
const out=[];
try{
  const {page}=await openPage(browser,{html:process.argv[2]??'Keel-dev.html',hash:'atlantic',width:640,height:360});
  for(const {id} of boats){
    const mask=await page.evaluate(async({id,perMetre})=>{
      const {T,renderer}=KEEL;
      await KEEL.boatOnly(id);KEEL.set({wave:0,wind:0,islands:false,seabed:'deep'});KEEL.action('reset');
      await pump(3);
      const rig=KEEL.boat.group.parent,scene=new T.Scene(),home=rig.parent,place=rig.position.clone(),turn=rig.quaternion.clone();
      const box=new T.Box3(),own=[KEEL.boat.group,KEEL.drives.group],hidden=rig.children.filter(c=>!own.includes(c)&&c.visible);
      hidden.forEach(c=>{c.visible=false});
      scene.add(rig);rig.position.set(0,0,0);rig.quaternion.identity();rig.updateMatrixWorld(true);
      for(const g of own)g.traverseVisible(o=>{if(o.isMesh)box.expandByObject(o)});
      const w=Math.ceil((box.max.z-box.min.z+.2)*perMetre),h=Math.ceil((box.max.y-box.min.y+.2)*perMetre);
      const camera=new T.OrthographicCamera(-w/2/perMetre,w/2/perMetre,h/2/perMetre,-h/2/perMetre,.1,80);
      const [y,z]=[(box.max.y+box.min.y)/2,(box.max.z+box.min.z)/2];
      camera.position.set(30,y,z);camera.lookAt(0,y,z);camera.updateMatrixWorld();
      const target=new T.WebGLRenderTarget(w,h);
      scene.overrideMaterial=new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide});
      const old=renderer.getRenderTarget();
      renderer.setRenderTarget(target);renderer.setClearColor(0,1);renderer.clear();renderer.render(scene,camera);
      const px=new Uint8Array(w*h*4);
      renderer.readRenderTargetPixels(target,0,0,w,h,px);renderer.setRenderTarget(old);
      home.add(rig);rig.position.copy(place);rig.quaternion.copy(turn);hidden.forEach(c=>{c.visible=true});target.dispose();
      const bits=new Uint8Array(w*h);
      for(let i=0;i<bits.length;i++)bits[i]=px[4*i]>127?1:0;
      let text='';for(let i=0;i<bits.length;i+=8192)text+=String.fromCharCode(...bits.subarray(i,i+8192));
      return {w,h,y,z,bits:btoa(text)};
    },{id,perMetre});
    const {w,h,y,z}=mask,bits=Buffer.from(mask.bits,'base64');
    // Seen from starboard the bow lies at the right: picture x grows towards -z.
    // Rows start at the bottom. In the path y grows down from the keel datum.
    const metres=([i,j])=>[(i+.5-w/2)/perMetre-z,-((j+.5-h/2)/perMetre+y)];
    const found=rings((i,j)=>bits[j*w+i],w,h,.5).map(r=>r.map(metres)).filter(r=>area(r)>.012);
    const path=found.map(r=>{const half=r.length>>1;return 'M'+[...thin(r.slice(0,half+1),tolerance).slice(0,-1),...thin([...r.slice(half),r[0]],tolerance).slice(0,-1)].map(p=>p.map(v=>v.toFixed(2)).join(' ')).join('L')+'Z'}).join('');
    const xs=found.flat().map(p=>p[0]),aft=Math.min(...xs),bow=Math.max(...xs);
    out.push(`  ${id}:{aft:${aft.toFixed(3)},bow:${bow.toFixed(3)},path:'${path}'}`);
    console.log(id,'length',(bow-aft).toFixed(2),'m',path.length,'bytes');
  }
}finally{await browser.close();release()}
await fs.writeFile('src/ui/silhouettes.js',`// Side views of the fleet, traced from the models by tools/ui/silhouettes.mjs. Do not edit.
// Metres, bow to the right, y down from the keel datum. aft and bow are the ends.
export const silhouettes={
${out.join(',\n')}
};
`);
