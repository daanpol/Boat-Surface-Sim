import { makeDrive, hasLeg, bollardThrust, ratedHorsepower } from './drives.js';

const names = {stern:'Sterndrive',arneson:'Arneson surface drive',mercury:'Mercury outboard',
  shaft:'Inboard shaft + rudder',jet:'Waterjet',electric:'Electric thruster',ducktail:'Ducktail plate'};
const mercuryRatings=[250,300,350,400,450,500];
const round = x => Math.round(x*1000)/1000;
const clamp = (v,min,max) => Math.min(max,Math.max(min,v));
const icon = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
const plus = icon('M12 5v14 M5 12h14');
const cross = icon('M3 6h18 M9 6V3h6v3 M5 6l1 14h12l1-14 M10 10v6 M14 10v6');
const mirror = icon('M12 2v3m0 4v6m0 4v3 M8 5L2 18h6Z M16 5l6 13h-6Z');
const side = x => x < 0 ? 'Port' : x > 0 ? 'Starboard' : 'Centre';
const number = (d,key,name,step,min,max) =>
  `<label class="field">${name}<input data-num="${key}" type="number" step="${step}" min="${min}" max="${max}" value="${Number(d[key])}"></label>`;
const slider = (d,key,label,min,max,step) =>
  `<label class="slider"><span>${label}<output></output></span><input aria-label="${label}" type="range" min="${min}" max="${max}" step="${step}" data-slider="${key}" value="${key==='bucket'?d[key]*100:Number(d[key])}"></label>`;

export function drivesEditor({boat,body,items,drives,notify,pilot}) {
  const panel = document.getElementById('editor');
  const get = selector => panel.querySelector(selector);
  const posLimit = Math.max(100,boat.length*4,boat.beam*4);
  let index = 0, toAdd = 'stern', frame;
  const staticN=d=>Math.round(bollardThrust(d,boat,body?.rho));
  const newDrive=type=>{
    const d=makeDrive(type,{...boat,designDraft:body?.designDraft||boat.designDraft});
    if(type!=='ducktail'){
      d.hp??=Math.max(.1,Math.min(1e5,Math.round(ratedHorsepower(d)*10)/10));
      d.thrust=staticN(d);
    }
    return d;
  };

  function updateName() {
    const d = items[index];
    const short = names[d.type] || 'Drive';
    const name = (index+1)+' · '+short+' · '+side(d.x);
    get('[data-current]').options[index].textContent=name;
    get('[data-copy]').lastChild.textContent = d.x===0 ? 'Duplicate' : 'Mirror';
  }

  function insert(item,mirrored=false) {
    // Mirroring is exact. For additions, choose a nearby free station.
    const spacing = Math.max(0.06,boat.beam*0.18);
    const clear = x => !items.some(d => Math.abs(d.x-x)<spacing*0.65 &&
      Math.abs(d.z-item.z)<spacing*0.5 && Math.abs(d.y-item.y)<spacing*0.75 &&
      (d.type==='ducktail')===(item.type==='ducktail'));
    if (mirrored && !clear(item.x)) {
      notify?.('Another unit is near the mirrored mount. Check X, Y and Z.');
    } else if (!clear(item.x)) {
      for (let n=1;n<=items.length*2+2;n++) {
        const newX = round(spacing * Math.ceil(n/2) * (n%2 ? 1 : -1));
        if (clear(newX)) { item.x=newX; break; }
      }
      notify?.('Mount occupied. New unit at X '+item.x+' m.');
    }
    items.push(item);
    index = items.length-1;
    drives.rebuild(items,boat);
    render();
  }

  function render() {
    const d = items[index];
    drives.select(d ? index : -1);
    frame = null;
    panel.innerHTML = `
      ${body.foils?`<div class="split"><h3>Front flap</h3><button class="soft" id="centreWing">Centre</button></div>
        <label class="slider"><span>Nose down / up<output id="wingDeg"></output></span>
          <input type="range" min="-15" max="15" step=".1" value="${pilot.input.flap}" id="wingAngle" aria-label="Front flap angle"></label>
        <p>Y lowers the nose. U raises it. P centres the flap. Pull back on the left stick for lift. The port skid fin adds grip in left turns.</p>
        <p id="wingForce"></p><hr>`:''}
      <div class="row"><select aria-label="Drive type" data-kind>
        ${Object.entries(names).map(([v,n])=>`<option value="${v}" ${v===toAdd?'selected':''}>${n}</option>`).join('')}
      </select><button class="primary" data-add>${plus}Add</button></div>`;
    if(body.foils){
      get('#wingAngle').oninput=e=>pilot.setFlap(e.target.valueAsNumber);
      get('#centreWing').onclick=()=>pilot.setFlap(0);
    }
    panel.scrollTop = 0;
    get('[data-kind]').onchange = e => { toAdd=e.target.value; };
    get('[data-add]').onclick = () => insert(newDrive(toAdd));
    if (!d) {
      panel.insertAdjacentHTML('beforeend','<p>No hardware installed. Select a drive or trim plate above to fit it to the hull.</p>');
      return;
    }
    const plate = d.type==='ducktail', electric=d.type==='electric', jet=d.type==='jet';
    if(jet)d.roll??=0;
    const mount = `<div class="grid3">${['x','y','z'].map(k=>number(d,k,k.toUpperCase()+' (m)',0.01,-posLimit,posLimit)).join('')}</div>`;
    const shaft=d.type==='shaft',mercury=d.type==='mercury';
    const rating = plate?'':`
      <div style="display:grid;gap:8px">
        <div class="split"><h3>Drive rating</h3><span data-rating style="font-size:11px;color:var(--a)"></span></div>
        ${mercury?`<label class="field">Mercury power preset
          <select data-mercury><option value="">Custom</option>
            ${mercuryRatings.map(hp=>`<option value="${hp}">${hp} hp</option>`).join('')}
          </select></label>`:''}
        <div class="grid2">
          ${number({hp:round(ratedHorsepower(d))},'hp','Shaft power (hp)','any',0,1e5)}
          ${number({thrust:staticN(d)},'thrust','Bollard pull (N)','any',0,1e9)}
        </div>
        <div class="split" style="font-size:12px">
          <div><h3>Power now</h3><span data-drive-watts></span></div>
          <div><h3>Thrust now</h3><span data-load style="color:var(--a)">0 N</span></div>
        </div>
        <p>Enter hp to estimate thrust from power, immersion and speed through water. Enter N to use the original thrust curve. The other field shows an estimate.</p>
      </div>`;
    const steering = number(d,'steer','Steer limit (°)',1,0,65);
    const heading = number(d,'heading','Heading (°)',1,-360,360);
    panel.insertAdjacentHTML('beforeend',`
      <div style="display:grid;gap:7px"><div class="split"><h3>Installed · ${items.length}</h3>
        <label class="check" style="font-size:12px"><input type="checkbox" data-enable ${d.enabled?'checked':''}>Enabled</label>
      </div>
      <select aria-label="Installed hardware" data-current>
        ${items.map((item,i)=>`<option value="${i}" ${i===index?'selected':''}>${i+1} · ${names[item.type] || 'Drive'} · ${side(item.x)}</option>`).join('')}
      </select></div>
      ${rating}
      ${mount}
      <p>+X starboard · +Y above keel · +Z aft of midships</p>
      ${jet?`<div class="field">
        <div class="split">
          <label for="jetRoll">Installation roll (°)</label>
          <input type="number" id="jetRoll" data-num="roll" min="-180" max="180" step="0.1"
            value="${Number(d.roll)}" aria-describedby="rollHint" style="width:82px">
        </div>
        <label class="slider"><input type="range" aria-label="Installation roll" aria-describedby="rollHint"
          data-slider="roll" min="-180" max="180" step="0.1" value="${Number(d.roll)}"></label>
        <p id="rollHint">Viewed from astern, positive roll tilts the top of the jet toward port. Mirror reverses the angle.</p>
      </div>`:''}
      ${plate ?
        `<div class="grid2">${number(d,'width','Width (m)',0.01,0.01,posLimit)}${number(d,'chord','Chord (m)',0.01,0.01,posLimit)}</div>${slider(d,'trim','Plate angle',-30,45,0.1)}` :
        `${electric?heading:steering}
        ${electric ? '' : jet ? slider(d,'bucket','Reverse bucket',0,100,0.1) : shaft ? slider(d,'trim','Shaft angle',-35,0,0.1) : slider(d,'trim','Trim offset',-20,45,0.1)}`}
      ${body.foils&&d.type==='arneson'?`<div>${slider({finBias:d.finBias??0},'finBias','Fin compensation',0,3,.01)}
        <p>Maximum starboard offset to balance port fin drag. It builds with speed and immersion and fades at full helm. Set zero for direct steering.</p></div>`:''}
      ${hasLeg(d)?`<div class="grid2">${number(d,'legArea',shaft?'Rudder area (m²)':'Leg side area (m²)',.001,0,100)}${number(d,'legSpan',shaft?'Rudder span (m)':'Leg span (m)',.01,.01,50)}</div>`:''}
      <p data-hint></p>
      <div class="grid2"><button class="soft" data-copy>${mirror}Mirror</button>
        <button class="soft" data-remove>${cross}Remove</button></div>
      <div class="split" style="border-top:1px solid var(--line);padding-top:10px;font-size:12px">
        ${plate?'<div><h3>Plate load</h3><span data-load style="color:var(--a)">0 N</span></div>':''}
        <div><h3>${jet?'Intake':'Immersion'}</h3><span data-wet>0%</span></div>
        ${plate || electric ? '' : `<div><h3>Steer · ${jet?'bucket':shaft?'shaft':'trim'}</h3><span data-angle></span></div>`}
      </div>
      ${hasLeg(d)?`<div class="split" style="font-size:12px">
        <div><h3>${shaft?'Rudder side force':'Leg side force'}</h3><span data-leg>0 kN</span></div>
        <div><h3>Drive yaw</h3><span data-turn>0 kN·m</span></div>
        <div><h3>Wet ${shaft?'rudder':'leg'}</h3><span data-leg-wet>0%</span></div>
      </div>`:''}`);

    const ratingMode=get('[data-rating]'), preset=get('[data-mercury]');
    const powerField=get('[data-num="hp"]'),forceField=get('[data-num="thrust"]');
    function showRating(){
      if(plate)return;
      const powered=d.hp!==undefined;
      ratingMode.textContent=powered?'Set by hp':'Set by N';
      powerField.value=powered?d.hp:round(ratedHorsepower(d));
      forceField.value=powered?staticN(d):d.thrust;
      powerField.style.color=powered?'var(--a)':'';
      forceField.style.color=powered?'':'var(--a)';
      if(preset)preset.value=mercuryRatings.includes(d.hp)?d.hp:'';
    }
    showRating();
    if(preset)preset.onchange=()=>{
      if(preset.value){
        powerField.value=preset.value;
        powerField.onchange();
      }else powerField.select();
    };
    function hint() {
      const sideways = Math.abs(Math.sin(d.heading*Math.PI/180))>=Math.SQRT1_2-1e-12;
      get('[data-hint]').textContent = plate ? 'Positive angles lower the trailing edge. The plate lifts the stern when moving forward.' :
        jet ? 'Reverse deploys the bucket automatically. At 63.3% the jet produces near-zero thrust.' :
        electric ? 'Heading runs clockwise from the bow. '+(sideways?'Q / E control this thruster.':'W / S control this thruster.') :
        shaft ? 'The shaft pivots at the hull exit. Negative angles lower the propeller. A and D steer the rudder independently.' :
        d.type==='arneson' ? 'Z / X adjust the shaft trim. Place the propeller hub at the running waterline for half-disc immersion.' :
        mercury ? 'Power presets set the rating per motor. The housing and leg dimensions are illustrative. Z / X adjust outboard trim.' :
        'Z / X adjust trim. The submerged leg steers even in neutral. Area and span describe the side profile below the mount for force calculations. Zero area disables the leg force.';
    }
    hint();
    updateName();
    get('[data-current]').onchange = e => { index=Number(e.target.value); render(); };
    get('[data-enable]').onchange = e => { d.enabled=e.target.checked; };
    get('[data-copy]').onclick = () => {
      const mirrored=d.x!==0,copy={...d,x:-d.x};
      if(jet&&mirrored)copy.roll=-d.roll;
      insert(copy,mirrored);
    };
    get('[data-remove]').onclick = () => {
      items.splice(index,1);
      index = Math.max(0,Math.min(index,items.length-1));
      drives.rebuild(items,boat);
      render();
    };
    panel.querySelectorAll('[data-num]').forEach(input => {
      const key=input.dataset.num;
      input.onchange = () => {
        if (Number.isFinite(input.valueAsNumber)) {
          d[key]=clamp(input.valueAsNumber,+input.min,+input.max);
          if(key==='hp')d.thrust=staticN(d);
          if(key==='thrust')delete d.hp;
          if(key==='width'||key==='chord') drives.rebuild(items,boat);
          if(key==='x')updateName();
          if(key==='heading') hint();
          if(key==='roll'){
            const range=get('[data-slider="roll"]');
            range.value=d.roll;
            range.oninput();
          }
        }
        if(key==='hp'||key==='thrust')showRating();
        else input.value=d[key];
      };
      input.onkeydown = e => { if(e.key==='Enter') input.blur(); };
    });
    panel.querySelectorAll('[data-slider]').forEach(input => {
      const key=input.dataset.slider;
      const paint = () => {
        const val=input.valueAsNumber;
        if(key==='roll')get('[data-num="roll"]').value=val;
        else input.previousElementSibling.querySelector('output').textContent=val.toFixed(key==='finBias'?2:1)+(key==='bucket'?'%':'°');
        input.style.setProperty('--val',100*(val-input.min)/(input.max-input.min)+'%');
      };
      input.oninput = () => {
        d[key]=input.valueAsNumber/(key==='bucket'?100:1);
        paint();
      };
      paint();
    });
    const leg=get('[data-leg]'),turn=get('[data-turn]'),wetLeg=get('[data-leg-wet]');
    const power=get('[data-drive-watts]');
    const load=get('[data-load]'),wet=get('[data-wet]'),angle=get('[data-angle]');
    frame = () => {
      const stat=drives.telemetry[index];
      if (!stat) return;
      if(power)power.textContent=(d.hp===undefined?'≈ ':'')+(stat.shaftWatts/1000).toFixed(1)+' kW';
      load.textContent=Math.round(stat.thrust).toLocaleString('en-GB')+' N';
      wet.textContent=Math.round(stat.immersion*100)+'%';
      if(leg){
        leg.textContent=(stat.legSide/1000).toFixed(2)+' kN';
        turn.textContent=(stat.yawMoment/1000).toFixed(2)+' kN·m';
        wetLeg.textContent=Math.round(100*stat.legWet)+'%';
      }
      if(angle)angle.textContent=stat.steer.toFixed(1)+'° · '+(jet ? (100*stat.bucket).toFixed(1)+'%' : stat.trim.toFixed(1)+'°');
    };
    frame();
  }
  render();
  return () => {
    frame?.();
    if(body.foils){
      const s=body.stats;
      get('#wingDeg').textContent=s.flapDeg.toFixed(1)+'°';
      get('#wingAngle').value=s.flapDeg;
      get('#wingForce').textContent='Canard '+Math.round(s.flapLift)+' N · Pitch '+Math.round(s.flapPitch)+' N·m';
    }
  };
}
