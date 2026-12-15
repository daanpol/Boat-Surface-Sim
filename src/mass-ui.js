import {Vector3} from 'three';
import {helmEye} from './neck.js';

// Fixed local axes. Y is height above keel, Z is distance aft of midships.
const axes=['X','Y','Z'];
const inertiaNames=['Pitch · X','Yaw · Y','Roll · Z'];
const fmt=(x,n=3)=>(Number(x.toFixed(n)) || 0).toLocaleString('en-GB',{maximumFractionDigits:n});
const clean=x=>Number(x.toPrecision(10));
const $=id=>document.getElementById(id);
const read=id=>$(id).valueAsNumber;
const field=(id,label,value,attrs='')=>
  `<label class="field">${label}<input type="number" step="any" required id="${id}" value="${clean(value)}" ${attrs}></label>`;
const xyz=(id,labels,values,attrs='')=>
  `<div class="grid3">${labels.map((label,i)=>field(id+i,label,values[i],attrs)).join('')}</div>`;
const axisKey='X is positive to starboard, Y up from the keel and Z aft of midships. All positions are in metres.';
const row=(key,value)=>`<div><dt>${key}</dt><dd>${value}</dd></div>`;
const validNumber=x=>Number.isFinite(x) && x>0;
// Keep the same generous editing envelope as external drive mounts.
export const eyeLimit=boat=>Math.max(100,4*boat.length,4*boat.beam,4*boat.height);

// Signed tetrahedral moments about a point on the requested waterplane.
// The cap is coplanar with the origin and contributes exactly zero volume.
// Project the oriented immersed faces onto XZ for waterplane moments.
export function levelProperties(triangles,level) {
  let volume=0,mx=0,my=0,mz=0,area=0,ax=0,axx=0;
  function face(a,b,c) {
    const [x,y,z]=a, [u,v,w]=b, [p,q,r]=c;
    const nx=(v-y)*(r-z)-(w-z)*(q-y);
    const ny=(w-z)*(p-x)-(u-x)*(r-z);
    const nz=(u-x)*(q-y)-(v-y)*(p-x);
    const dV=(nx*x+ny*y+nz*z)/6;
    volume+=dV;
    mx+=dV*(x+u+p)/4;
    my+=dV*(y+v+q)/4;
    mz+=dV*(z+w+r)/4;
    const dA=-ny/2;
    area+=dA;
    ax+=dA*(x+u+p)/3;
    axx+=dA*(x*x+u*u+p*p+x*u+x*p+u*p)/6;
  }
  for(let i=0;i<triangles.length;i+=9) {
    const wet=[];
    for(let j=0;j<3;j++) {
      const k=i+j*3, n=i+(j+1)%3*3;
      const x=triangles[k], y=triangles[k+1]-level, z=triangles[k+2];
      const v=triangles[n+1]-level;
      if(y<0) wet.push([x,y,z]);
      if((y<0)!==(v<0)) {
        const t=y/(y-v);
        wet.push([x+(triangles[n]-x)*t,0,z+(triangles[n+2]-z)*t]);
      }
    }
    for(let j=2;j<wet.length;j++) face(wet[0],wet[j-1],wet[j]);
  }
  if(!(volume>0)) return null;
  const KB=level+my/volume;
  const IT=area>1e-10 ? Math.max(0,axx-ax*ax/area) : 0;
  return {volume, area, cb:[mx/volume,KB,mz/volume].map(v=>Math.abs(v)<1e-10 ? 0:v), KM:KB+IT/volume};
}

export function weigh(loads) {
  const sums=[0,0,0];
  let total=0;
  for(const {mass,x,y,z} of loads) {
    if(![mass,x,y,z].every(Number.isFinite) || mass<0) return null;
    total+=mass;
    sums[0]+=mass*x; sums[1]+=mass*y; sums[2]+=mass*z;
  }
  if(!validNumber(total) || !sums.every(Number.isFinite)) return null;
  return {mass:total,cg:sums.map(s=>s/total)};
}

export function massEditor({boat,body,apply,showDialog,closeDialog,notify,escape,chooseBoat}) {
  const editor=$('editor');
  const boxFactors=[boat.length**2+boat.height**2,boat.length**2+boat.beam**2,boat.beam**2+boat.height**2];
  const boxInertia=mass=>boxFactors.map(a=>mass*a/12);
  const loads=Array.isArray(boat.loads) ? boat.loads : [];
  const eye=helmEye(boat,new Vector3()).toArray();
  const factory=helmEye({...boat,helmOverride:undefined},new Vector3()).toArray().map(clean);
  const limit=eyeLimit(boat);
  const readEye=()=>axes.map((_,i)=>read('vEye'+i));
  const validEye=point=>point.every(v=>Number.isFinite(v)&&Math.abs(v)<=limit);
  const eyeIssue=`Enter three pilot eye coordinates between −${fmt(limit)} and +${fmt(limit)} m.`;
  editor.innerHTML=`
    <button class="soft" id="chooseBoat" style="width:100%">Choose boat</button>
    <dl>
      ${row('Length × beam',fmt(boat.length,2)+' × '+fmt(boat.beam,2)+' m')}
      ${row('Level draft',body.stats.overloaded?'Overloaded':fmt(body.designDraft)+' m')}
      ${row('Weight',fmt(boat.mass*9.80665/1000,2)+' kN')}
    </dl>
    <div class="grid2">
      <button id="weigh" class="soft">Weight list</button>
      <button id="byDraft" class="soft">From draft</button>
    </div>
    <hr>
    <div class="grid2">${field('vMass','Mass · kg',boat.mass,'min="0.000001"')}${field('vRho','Water · kg/m³',body.rho,'min="1"')}</div>
    <h3>Centre of gravity</h3>
    ${xyz('vCg',['X · m','Y · m','Z · m'],boat.cg)}
    <p>${axisKey}</p>
    <label class="check" style="font-size:12px">Override inertia · kg·m²<input type="checkbox" id="customI" ${boat.inertia?'checked':''}></label>
    <div id="momentInputs" ${boat.inertia?'':'hidden'}>${xyz('vI',inertiaNames,boat.inertia || boxInertia(boat.mass),'min="0.000000001"')}</div>
    <hr>
    <div class="split">
      <h3>Pilot eye position</h3>
      <button class="soft" id="resetEye" aria-label="Restore the original pilot eye position">Restore</button>
    </div>
    ${xyz('vEye',['X · m','Y · m','Z · m'],eye,`min="-${limit}" max="${limit}"`)}
    <p>These coordinates set the resting Helm view and the pilot’s location for load calculations. Use the same axes as the CG. Include pilot mass separately in the weight list.</p>
    <p id="massWarning" role="status" class="warn" hidden></p>
    <button class="primary wide" id="commitMass">Apply &amp; reset</button>`;
  const inertia=()=> $('customI').checked ? axes.map((_,i)=>read('vI'+i)) : undefined;
  const manual=()=>({mass:read('vMass'),cg:axes.map((_,i)=>read('vCg'+i))});
  const excess=(mass,rho)=>mass>body.capacity*rho*(1+1e-9);
  function checks() {
    const {mass,cg}=manual();
    const rho=read('vRho'), I=inertia();
    const warning=$('massWarning');
    let issue='';
    if(!validNumber(mass) || !validNumber(rho) || !cg.every(Number.isFinite)) issue='Enter valid mass, density and CG values.';
    else if(I && (!I.every(validNumber) || 2*Math.max(...I)>I[0]+I[1]+I[2]+1e-6)) issue='Each moment must be positive and no greater than the sum of the other two.';
    else if(!validEye(readEye())) issue=eyeIssue;
    $('commitMass').disabled=!!issue;
    if(!issue && excess(mass,rho)) issue='Mass exceeds full immersion displacement. The vessel will sink.';
    warning.hidden=!issue; warning.textContent=issue;
  }
  // Old editor event handlers must not run when a different panel opens.
  editor.querySelectorAll('input').forEach(el=>el.addEventListener('input',checks));
  $('resetEye').onclick=()=>{
    factory.forEach((v,i)=>$('vEye'+i).value=v);
    checks();
  };
  $('customI').onchange=()=>{
    $('momentInputs').hidden=!$('customI').checked;
    if(!boat.inertia && validNumber(read('vMass'))) {
      boxInertia(read('vMass')).forEach((value,i)=>$('vI'+i).value=clean(value));
    }
    checks();
  };
  function commit({mass,cg},rho,nextLoads=loads,modal=false) {
    const I=inertia();
    const point=readEye();
    if(!validEye(point)){
      if(modal)closeDialog();
      notify(eyeIssue);
      return;
    }
    if(I && (!I.every(validNumber) || 2*Math.max(...I)>I[0]+I[1]+I[2]+1e-6)) {
      if(modal) closeDialog();
      notify('Check the three inertia values.');
      return;
    }
    if(modal) closeDialog();
    // Drop the override on restore. Preserve unedited precision when
    // applying a weight list, draft or CG change to a custom station.
    const helmOverride=point.every((v,i)=>v===factory[i])?undefined:
      point.map((v,i)=>v===clean(eye[i])?eye[i]:v);
    apply({mass,cg,inertia:I,loads:nextLoads,rho,helmOverride});
  }
  $('commitMass').onclick=()=>commit(manual(),read('vRho'));
  checks();

  $('chooseBoat').onclick=chooseBoat;
  $('weigh').onclick=()=>{
    const rho=validNumber(read('vRho')) ? read('vRho') : body.rho;
    const m=manual();
    const cg=m.cg.every(Number.isFinite)?m.cg:boat.cg;
    const initial=loads.length ? loads : [{
      name:'Base boat',mass:validNumber(m.mass)?m.mass:boat.mass,x:cg[0],y:cg[1],z:cg[2]
    }];
    showDialog('Weight list',`
      <style>
        #loadRows{display:grid;gap:10px;max-height:38vh;overflow:auto;scrollbar-width:thin;padding:2px}
        #loadRows .field{gap:4px;min-width:0}
        #loadRows input[type=number]{appearance:textfield;-moz-appearance:textfield}
        #loadRows input::-webkit-inner-spin-button{appearance:none}
        #loadRows button{padding:0;width:30px;font-size:19px;color:var(--muted)}
        @media(max-width:490px) {
          #loadRows .loadrow{grid-template-columns:repeat(4,minmax(0,1fr)) 30px}
          #loadRows .field:first-child{grid-column:1/-1}
        }
      </style>
      <p>Include the hull, machinery, fuel and payload once each. ${axisKey}</p>
      <div id="loadRows"></div>
      <button id="addLoad" class="soft wide">+ Add item</button>
      <dl id="loadResult" aria-live="polite"></dl>
      <p id="listInfo"></p>
      <button id="useLoads" class="primary">Apply weight list &amp; reset</button>`);
    const host=$('loadRows');
    let items,result;
    function update() {
      items=Array.from(host.children,el=>{
        const [name,mass,x,y,z]=el.querySelectorAll('input');
        return {name:name.value,mass:mass.valueAsNumber,x:x.valueAsNumber,y:y.valueAsNumber,z:z.valueAsNumber};
      });
      result=weigh(items);
      $('useLoads').disabled=!result;
      $('loadResult').innerHTML=result ?
        row('Total mass',fmt(result.mass,2)+' kg')+row('CG · X / Y / Z',result.cg.map(x=>fmt(x)).join(' / ')+' m') : '';
      const issue=!result || excess(result.mass,rho);
      $('listInfo').className=issue?'warn':'';
      $('listInfo').textContent=!result ? 'Complete each position and enter a positive total mass.' :
        issue ? 'Total mass exceeds displacement. The vessel will sink.' :
        'Applying uses the weighted average of all positions and replaces the manual mass and CG.';
    }
    function add(item) {
      const el=document.createElement('div');
      el.className='loadrow';
      const valid=x=>Number.isFinite(x)?clean(x):0;
      el.innerHTML=`<label class="field">Item<input type="text" value="${escape(String(item?.name||'')).replaceAll('"','&quot;')}" placeholder="Item name"></label>`+
        ['mass','x','y','z'].map((key,i)=>`<label class="field">${['kg','X · m','Y · m','Z · m'][i]}<input type="number" step="any" required ${i?'':'min="0"'} value="${valid(item?.[key])}"></label>`).join('')+
        '<button aria-label="Remove item" title="Remove item">×</button>';
      host.append(el);
      el.querySelector('button').onclick=()=>{el.remove();update();};
      return el;
    }
    initial.forEach(add);
    $('addLoad').onclick=()=>{add({}).querySelector('input').focus();update();};
    host.oninput=update;
    update();
    $('useLoads').onclick=()=>{if(result) commit(result,rho,items,true);};
  };

  $('byDraft').onclick=()=>{
    const kg=read('vCg1');
    const rho=read('vRho');
    showDialog('Mass from level draft',`
      <p>Set the still-water draft and vertical CG. The hull’s submerged volume gives the displacement mass. The horizontal CG is placed above the centre of buoyancy for level trim.</p>
      <div class="grid3">
        ${field('targetDraft','Draft · m',body.designDraft,'min="0"')}
        ${field('targetKG','CG Y · m',Number.isFinite(kg)?kg:boat.cg[1])}
        ${field('targetRho','Water · kg/m³',validNumber(rho)?rho:body.rho,'min="1"')}
      </div>
      <dl id="draftResult" aria-live="polite"></dl>
      <p id="draftInfo"></p>
      ${boat.approximate?'<p class="warn">Displacement uses the estimated hull envelope.</p>':''}
      <button class="primary wide" id="useDraft">Apply draft &amp; reset</button>`);
    let target;
    function update() {
      const y=read('targetKG'), d=read('targetDraft'), water=read('targetRho');
      const info=$('draftInfo');
      target=null;
      $('useDraft').disabled=true;
      $('draftResult').innerHTML='';
      info.className='warn';
      if(!validNumber(d) || d>=boat.height || !Number.isFinite(y) || !validNumber(water)) {
        info.textContent='Enter a draft between 0 and '+fmt(boat.height)+' m, a vertical CG and positive water density.';
        return;
      }
      const level=levelProperties(boat.triangles,d);
      const volume=body.volumeAt(d);
      if(!level || !(level.area>1e-10) || !(volume>0)) {
        info.textContent='No waterplane at this draft. Choose a level through the hull.';
        return;
      }
      const [x,kb,z]=level.cb;
      const gm=level.KM-y;
      target={mass:volume*water,cg:[x,y,z]};
      $('useDraft').disabled=false;
      $('draftResult').innerHTML=
        row('Mass',fmt(target.mass,2)+' kg')+
        row('Displaced volume',fmt(volume)+' m³')+
        row('Waterplane area',fmt(level.area)+' m²')+
        row('CG · X / Y / Z',target.cg.map(x=>fmt(x)).join(' / ')+' m')+
        row('Buoyancy height · KB',fmt(kb)+' m')+
        row('Initial transverse GM',fmt(gm)+' m');
      info.className=gm<=0?'warn':'';
      info.textContent=(gm<=0?'Non-positive GM indicates poor initial stability. ':'')+
        'GM assumes a rigid load at small heel angles and excludes free-surface effects. Draft alone cannot determine vertical CG.';
    }
    ['targetDraft','targetKG','targetRho'].forEach(id=>$(id).oninput=update);
    update();
    $('useDraft').onclick=()=>{if(target) commit(target,read('targetRho'),loads,true);};
  };
}
