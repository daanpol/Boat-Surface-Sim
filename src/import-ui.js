import {readModel, meshOptions, prepareModel, SUPPORTED} from './import.js';

const byId = id => document.getElementById(id);
const axes = ['X','-X','Y','-Y','Z','-Z'].map(v=>[v, v.length===1 ? '+'+v : v]);
const units = [[1,'Metres'],[.01,'Centimetres'],[.001,'Millimetres'],[.3048,'Feet'],[.0254,'Inches'],['custom','Custom']];
const methods = [['auto','Auto'],['exact','Exact shell'],['envelope','Section envelope']];
const number = x => x.toLocaleString('en-GB',{maximumSignificantDigits:6});
const round = value => Number(value.toPrecision(6));
const errorText = err => (err?.message || String(err)).slice(0,350);

// Pressure shell silhouettes, seen from the port side and from above. Draw one
// projected winding only so overlapping faces cannot cancel each other.
function silhouettes(canvas,model) {
  const ctx=canvas.getContext('2d',{willReadFrequently:true}), {length,beam,height,triangles}=model;
  const scale=Math.min(424/length,110/Math.max(beam,height));
  ctx.fillStyle='#091622'; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle='#263a49'; ctx.lineWidth=1;
  for (let x=0;x<canvas.width;x+=32) ctx.strokeRect(x,0,32,canvas.height);
  for (let y=0;y<canvas.height;y+=32) ctx.strokeRect(0,y,canvas.width,32);
  ctx.fillStyle='#10212e'; ctx.fillRect(478,0,4,canvas.height);
  for (const [cx,axis,label,offset] of [[240,1,'PORT',height/2],[720,0,'PLAN',0]]) {
    ctx.fillStyle='#a7c3d4'; ctx.font='550 19px Inter, sans-serif';
    ctx.fillText(label,cx-220,27); ctx.fillText('←  BOW',cx+137,27);
    ctx.save(); ctx.translate(cx,100); ctx.scale(scale,-scale); ctx.translate(0,-offset);
    ctx.fillStyle='#20616a'; ctx.strokeStyle='#80e6deab'; ctx.lineWidth=.85/scale;
    const t=triangles;
    ctx.beginPath();
    for(let i=0;i<t.length;i+=9) {
      const ax=t[i+2],ay=t[i+axis],bx=t[i+5],by=t[i+3+axis],dx=t[i+8],dy=t[i+6+axis];
      if ((bx-ax)*(dy-ay)-(dx-ax)*(by-ay)<=0) continue;
      ctx.moveTo(ax,ay); ctx.lineTo(bx,by); ctx.lineTo(dx,dy); ctx.closePath();
    }
    ctx.fill();
    if (t.length<9000) ctx.stroke();
    ctx.restore();
  }
  const clean=ctx.getImageData(0,0,canvas.width,canvas.height);
  return ([x,y,z])=>{
    ctx.putImageData(clean,0,0);
    for(const [cx,d] of [[240,y-height/2],[720,x]]) {
      const u=cx+z*scale,v=100-d*scale;
      ctx.fillStyle='#ffce88'; ctx.strokeStyle='#10212e'; ctx.lineWidth=2;
      if (u>cx-232 && u<cx+232 && v>28 && v<canvas.height-4) {
        ctx.beginPath(); ctx.arc(u,v,8,0,Math.PI*2); ctx.fill(); ctx.stroke();
      }
    }
  };
}

export function setupImport({install,showDialog,closeDialog,notify,escape}) {
  const files=byId('files');
  files.accept=[...SUPPORTED,'bin','mtl','png','jpg','jpeg','bmp','webp','gif','avif','tga','tif','tiff'].map(s=>'.'+s).join(',');
  const field=(id,label,pairs,value)=>'<label class="field">'+label+'<select id="'+id+'">'+
    pairs.map(([key,text])=>'<option value="'+key+'"'+(key===value?' selected':'')+'>'+escape(String(text))+'</option>').join('')+
    '</select></label>';
  const input=(id,label,attrs='')=>'<label class="field">'+label+'<input type="number" step="any" id="'+id+'" required '+attrs+'></label>';
  function browse(){ files.value=''; files.click(); }
  function openImport(problem='') {
    showDialog('Import model',`
      <button class="drop wide" id="browseHull"><i data-i="Upload"></i>Choose model files<small>or drop a model here</small></button>
      ${typeof problem==='string' && problem ? '<p class="warn" role="alert" style="overflow-wrap:anywhere">'+escape(problem)+'</p>' : ''}
      <div style="display:grid;gap:7px"><h3>Supported formats</h3>
      <p>STEP / STP, IGES / IGS, BREP, STL, OBJ, GLB, glTF, FBX, PLY, DAE, 3MF, 3DS, AMF, VTK and VTP</p></div>
      <p>Select one model together with any texture, material and binary files. The model stays on this device.</p>
      <p>For accurate displacement, use a watertight outer hull. You can choose a hull mesh from an assembly on the next screen.</p>`);
    byId('browseHull').onclick=browse;
  }
  function configure(raw,sourceFiles) {
    const parts=meshOptions(raw.group);
    const choices=[['all',parts.length===1?'Entire model':'All visible meshes ('+parts.length+')']];
    if(parts.length>1) for(const v of parts) choices.push([v.id, v.name+' · '+v.triangles.toLocaleString('en-GB')]);
    showDialog('Set up vessel',`
      <div class="split" style="min-width:0"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escape(raw.name)}</b>
      <button id="pickOther" class="soft" style="height:29px">Change file</button></div>
      <form id="vesselImport" style="display:grid;min-width:0;gap:10px;grid-template-columns:minmax(0,1fr)">
        <div class="grid3">
        ${field('modelUnit','Model units',units,raw.scale)}
        ${field('modelUp','Up axis',axes,raw.up)}
        ${field('modelBow','Bow axis',axes,raw.forward)}</div>
        <div id="unitValue" hidden>${input('modelScale','Metres per model unit','value="1" min="0.000000001"')}</div>
        <div class="grid2">${field('modelMesh','Buoyancy geometry',choices,'all')}
        ${field('modelMethod','Hull method',methods,'auto')}</div>
        <div id="hullPreview" style="display:grid;gap:7px">
          <canvas width="960" height="170" class="wide" id="pressurePlan" style="border-radius:8px;display:block" aria-label="Hull shape with bow left and centre of gravity in amber"></canvas>
          <dl style="gap:6px"><div><dt>Length × beam × height</dt><dd id="modelBounds"></dd></div>
          <div><dt>Enclosed volume</dt><dd id="modelVolume"></dd></div>
          <div><dt>Pressure shell</dt><dd id="modelQuality"></dd></div></dl>
        </div>
        <p hidden id="hullIssue" class="warn" role="status" style="overflow-wrap:anywhere"></p>
        <hr>
        <div class="split"><h3>Mass and centre of gravity</h3><button type="button" class="soft" id="estimateMass" style="height:29px">Use estimates</button></div>
        <div class="grid2">${input('modelMass','Mass (kg)','min="0.000001"')}${input('modelY','Y · Above keel (m)')}</div>
        <div class="grid2">${input('modelX','X · +Starboard (m)')}${input('modelZ','Z · +Aft of midships (m)')}</div>
        <p>Estimates assume 20% of the hull volume submerged at 1,025 kg/m³, with CG centred amidships at 40% of hull height.</p>
        <p hidden id="hullMassWarning" class="warn" role="status"></p>
        <div class="split" style="position:sticky;bottom:0;background:#0e1b29;padding:5px 0"><button type="button" id="cancelHull">Cancel</button><button type="submit" class="primary" id="acceptHull">Load vessel</button></div>
      </form>`);
    byId('pickOther').onclick=browse;
    byId('cancelHull').onclick=closeDialog;
    const unit=byId('modelUnit'), up=byId('modelUp'), bow=byId('modelBow'), mesh=byId('modelMesh');
    const custom=byId('modelScale'), method=byId('modelMethod');
    const mass=byId('modelMass'), coords=['modelX','modelY','modelZ'].map(byId);
    const form=byId('vesselImport'), issue=byId('hullIssue'), preview=byId('hullPreview');
    const submit=byId('acceptHull'), defaults=byId('estimateMass'), caution=byId('hullMassWarning');
    const cg=()=>coords.map(el=>el.valueAsNumber);
    let model=null, mark=null, options=null;
    const edited=new Set();
    function checkValues() {
      if(!model) return;
      const pos=cg();
      mark(pos);
      let text='';
      if (mass.valueAsNumber>1025*model.volume) text='Mass exceeds the buoyancy of the fully submerged shell in seawater.';
      if (Math.abs(pos[0])>model.beam/2 || Math.abs(pos[2])>model.length/2 || pos[1]<0 || pos[1]>model.height)
        text+=' The CG is outside the hull bounds.';
      caution.textContent=text; caution.hidden=!text;
      submit.disabled=!form.checkValidity();
    }
    for (const el of [mass,...coords]) el.oninput=()=>{ edited.add(el); checkValues(); };
    function estimate() {
      const guesses=[.20*1025*model.volume,0,.4*model.height,0];
      [mass,...coords].forEach((el,i)=>{ if(!edited.has(el)) el.value=round(guesses[i]); });
      checkValues();
    }
    defaults.onclick=()=>{ edited.clear(); estimate(); };
    function calculate() {
      custom.disabled=unit.value!=='custom';
      byId('unitValue').hidden=custom.disabled;
      try {
        options={up:up.value, forward:bow.value,
          scale:custom.disabled?Number(unit.value):custom.valueAsNumber,mesh:mesh.value,mode:method.value};
        model=prepareModel(raw.group,options);
        preview.hidden=false;
        const {length,beam,height,volume,warnings,approximate,triangles}=model;
        byId('modelBounds').textContent=[length,beam,height].map(v=>number(v)).join(' × ')+' m';
        byId('modelVolume').textContent=(approximate?'≈ ':'')+number(volume)+' m³';
        byId('modelQuality').textContent=(approximate?'Envelope':'Closed')+' · '+(triangles.length/9).toLocaleString('en-GB')+' faces';
        mark=silhouettes(byId('pressurePlan'),model);
        issue.textContent=warnings.join(' '); issue.hidden=!warnings.length;
        defaults.disabled=false;
        estimate();
      } catch(err) {
        model=null; preview.hidden=true; caution.hidden=true;
        issue.textContent=errorText(err); issue.hidden=false;
        defaults.disabled=submit.disabled=true;
      }
    }
    for(const el of [unit,up,bow,mesh,method,custom]) el.onchange=calculate;
    form.onsubmit=e=>{
      e.preventDefault();
      if(!model || submit.disabled || !form.reportValidity()) return;
      const boat={...model,mass:mass.valueAsNumber,cg:cg(),name:raw.name||'Imported vessel',
        source:{files:sourceFiles,options}};
      closeDialog();
      try { install(boat); } catch(err){ notify(errorText(err)); }
    };
    calculate();
  }

  async function load(selection) {
    if (!selection?.length) return;
    const list=Array.from(selection);
    showDialog('Import model','<p id="readingHull" role="status">Reading hull geometry…</p>');
    const status=byId('readingHull');
    const current=()=>status.isConnected && byId('modal').open;
    try {
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      if(!current()) return;
      const raw=await readModel(list);
      if(current()) configure(raw,list);
    } catch(err) {
      if(current()) openImport(errorText(err));
      else if(byId('modal').open && byId('vesselImport')) openImport(errorText(err));
    }
  }
  byId('import').onclick=()=>openImport();
  files.onchange=()=>load(files.files);
  const isDrag=e=>Array.from(e.dataTransfer?.types??[]).includes('Files');
  document.addEventListener('dragover',e=>{
    if (!isDrag(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect='copy';
    byId('browseHull')?.classList.add('active');
  });
  document.addEventListener('dragleave',()=>byId('browseHull')?.classList.remove('active'));
  document.addEventListener('drop',e=>{
    if (!isDrag(e)) return;
    e.preventDefault();
    byId('browseHull')?.classList.remove('active');
    const list=Array.from(e.dataTransfer.files);
    if(list.length===1 && /\.(?:keel|json)$/i.test(list[0].name)) return;
    load(list);
  });
  return openImport;
}
