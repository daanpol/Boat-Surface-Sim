import * as T from 'three';
import {setFinish} from './marine-finish.js';
import {Drives,ratedHorsepower} from './drives.js';
import {makeDesign,designs} from './fleet.js';
import {prepareBoat} from './hifi/index.js';

const $=id=>document.getElementById(id);
const fmt=x=>Math.round(x).toLocaleString('en-GB');

// Draw the actual design (including its stock equipment) only on selection
// and on rotation. Share the main renderer, never the active boat or camera.
function preview(renderer,canvas,env){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.05,110);
  const target=new T.WebGLRenderTarget(canvas.width,canvas.height,{samples:4});
  target.texture.colorSpace=T.SRGBColorSpace;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(canvas.width,canvas.height);
  const buf=new Uint8Array(image.data.length),stride=canvas.width*4;
  const light=(color,power,x,y,z)=>{
    const l=new T.DirectionalLight(color,power);l.position.set(x,y,z);scene.add(l);
  };
  scene.add(new T.HemisphereLight(0xebf7ff,0xa9bbc0,1.63));
  light(0xffefd4,2.1,4,8,-2);
  light(0x99dfff,2.8,-5,4,2);
  light(0xe4f6ff,1.3,1,1,5);
  const hardware=new Drives(scene);
  for(const mat of Object.values(hardware.materials))setFinish(mat,env);
  let group,base,yaw=1.025,pitch=.41;
  function paint(){
    if(!group)return;
    const prev=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),color=renderer.getClearColor(new T.Color());
    const centre=new T.Vector3(0,base.height*.55,base.length*.026);
    const reach=base.length*1.14+base.beam*.19;
    const width=reach*(.96+.12*Math.abs(Math.sin(yaw))),height=width*canvas.height/canvas.width;
    const span=Math.max(height,base.height*1.3+base.beam*.50+base.length*Math.sin(pitch)*Math.abs(Math.cos(yaw)));
    camera.position.setFromSphericalCoords(30,Math.PI*.5-pitch,yaw).add(centre);
    camera.lookAt(centre);camera.left=-span*canvas.width/canvas.height*.5;camera.right=-camera.left;
    camera.top=span*.5;camera.bottom=-camera.top;camera.updateProjectionMatrix();
    try{
      renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.clear();renderer.render(scene,camera);
      renderer.readRenderTargetPixels(target,0,0,canvas.width,canvas.height,buf);
    }finally{
      renderer.setRenderTarget(prev);renderer.setClearColor(color,alpha);
    }
    for(let i=0;i<canvas.height;i++)image.data.set(buf.subarray(i*stride,(i+1)*stride),buf.length-(i+1)*stride);
    ctx.putImageData(image,0,0);
  }
  // Touch devices can report zero movementX/Y, so use CSS coordinates.
  let x=0,y=0;
  canvas.onpointerdown=e=>{
    if(!e.isPrimary)return;
    x=e.clientX;y=e.clientY;canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove=e=>{
    if(!canvas.hasPointerCapture(e.pointerId))return;
    yaw-=(e.clientX-x)*.013;
    pitch=T.MathUtils.clamp(pitch+(e.clientY-y)*.009,-.61,1.52);
    x=e.clientX;y=e.clientY;paint();
  };
  canvas.onkeydown=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();yaw+=e.key==='ArrowLeft'?.3:-.3;paint();
    }
  };
  return {
    select({boat,items}){
      base=boat;group=boat.group;
      group.traverse(mesh=>{if(mesh.material)setFinish(mesh.material,env)});
      scene.add(group);hardware.rebuild(items,boat);
      hardware.units.forEach((g,i)=>{
        const d=items[i];g.root.position.set(d.x,d.y,d.z);g.joint.rotation.x=-T.MathUtils.degToRad(d.trim);
        if(g.gate)g.gate.rotation.x=-Math.PI*.5;
      });
      paint();
    },
    dispose(){group=null;hardware.dispose();target.dispose()}
  };
}

export function fleetDialog({renderer,env={},modal,showDialog,closeDialog,releaseModel,launch,active,notify}){
  showDialog('Choose a boat',`<div id="fleet">
    <div id="fleetList" role="group" aria-label="Boat designs">${designs.map(([id,name,kind])=>
      `<button data-boat="${id}" aria-pressed="false"><b>${name}</b><small>${kind}</small></button>`).join('')}</div>
    <div id="fleetDetail">
      <div id="fleetStage"><canvas id="boatPreview" width="912" height="510" tabindex="0" aria-label="3D preview. Drag or use left and right arrows to rotate."></canvas><small>Drag to rotate</small></div>
      <div id="fleetName"></div>
      <div id="fleetFacts" aria-live="polite"></div>
      <small id="fleetEquipment"></small>
    </div>
    <div id="fleetFoot">
      <p>These are editable design estimates. Starting a trial replaces the current boat and unsaved edits. Sea and weather settings stay in place.</p>
      <button id="launchBoat" class="primary">Start trial</button>
    </div>
  </div>`);
  const viewer=preview(renderer,$('boatPreview'),env);
  let current,wanted;
  async function select(id){
    if(current?.boat.fleetId===id)return;
    wanted=id;
    await prepareBoat(id);
    // A later click or a closed dialog wins over a slower unpack.
    if(wanted!==id)return;
    const next=makeDesign(id);
    if(current)releaseModel(current.boat.group);
    current=next;
    const {boat,items}=current;
    for(const el of $('fleetList').children)el.setAttribute('aria-pressed',String(el.dataset.boat===id));
    $('fleetName').textContent=boat.name;
    $('fleetEquipment').textContent=designs.find(d=>d[0]===id)[3]+' · '+items.length+' × '+fmt(ratedHorsepower(items[0]))+' hp';
    $('fleetFacts').innerHTML=[['Length',boat.length.toFixed(2)+' m'],['Beam',boat.beam.toFixed(2)+' m'],
      ['Mass',fmt(boat.mass)+' kg'],['Power',fmt(items.reduce((sum,d)=>sum+ratedHorsepower(d),0))+' hp']]
      .map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('');
    viewer.select(next);
  }
  for(const el of $('fleetList').children)el.onclick=()=>select(el.dataset.boat);
  const cleanup=()=>{
    modal.removeEventListener('close',cleanup);
    wanted=null;
    viewer.dispose();
    if(current)releaseModel(current.boat.group);
    current=null;
  };
  modal.addEventListener('close',cleanup);
  $('launchBoat').onclick=()=>{
    const chosen=current;
    if(!chosen)return;
    try{
      launch(chosen);
      current=null;cleanup();closeDialog();
    }catch(error){notify(error.message);closeDialog()}
  };
  select(active??designs[0][0]);
}
