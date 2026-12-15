// Uploaded recordings stay with this boat. Only trimmed loop audio and
// the label enter the project, never the original container or its tags.
const RATE=24000, MAX_SECONDS=20, LIMIT=MAX_SECONDS*RATE;
const labels=['Idle','Cruise','Full power'];
const validRpm=rpm=>Number.isInteger(rpm)&&rpm>=100&&rpm<=60000;

function checkClip(list,slot,rpm){
  if(!validRpm(rpm))throw Error('Use a whole RPM between 100 and 60,000.');
  if(list.some((clip,i)=>clip && (i<slot?clip.rpm>=rpm:i>slot&&clip.rpm<=rpm)))
    throw Error('RPM must increase from idle through cruise to full power.');
}

function pack(channels){
  const n=channels[0].length;
  const bytes=new Uint8Array(2*n*channels.length),view=new DataView(bytes.buffer);
  for(let c=0;c<channels.length;c++)for(let i=0;i<n;i++)
    view.setInt16(2*(c*n+i),Math.round(32767*Math.max(-1,Math.min(1,channels[c][i]))),true);
  return bytes;
}

export function writeEngineSamples(boat,meta,files){
  if(!boat.engineSamples?.some(Boolean))return;
  meta.engineSamples=boat.engineSamples.map((clip,i)=>{
    if(!clip)return null;
    const {name,rpm,channels}=clip;
    files['engine/'+i]=pack(channels);
    return {name,rpm,channels:channels.length};
  });
}

function rms(arrays){
  let sum=0;
  for(const a of arrays)for(let i=0;i<a.length;i++)sum+=a[i]*a[i];
  return Math.sqrt(sum/(arrays.length*arrays[0].length));
}

export function readEngineSamples(boat,spec,files){
  const clips=spec.engineSamples;
  if(clips===undefined)return;
  if(!Array.isArray(clips)||clips.length>labels.length)throw Error('Invalid recording list.');
  const result=[];
  for(const [i,entry] of clips.entries()){
    if(entry===null)continue;
    const {name,rpm,channels}=entry,bytes=files['engine/'+i];
    if(typeof name!=='string'||name.length>128||![1,2].includes(channels)||
       !(bytes instanceof Uint8Array)||bytes.length%(2*channels))throw Error('Invalid recording.');
    checkClip(result,i,rpm);
    const n=bytes.length/(2*channels);
    if(n<RATE*.25||n>LIMIT)throw Error('Invalid recording length.');
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const data=Array.from({length:channels},(_,c)=>
      Float32Array.from({length:n},(_,j)=>view.getInt16(2*(c*n+j),true)/32767));
    if(rms(data)<1e-5)throw Error('Empty recording.');
    result[i]={name,rpm,channels:data};
  }
  if(result.some(Boolean))boat.engineSamples=result;
}

// Use a smooth overlap at the join and the same gain curve in both ears.
// The overlap begins with the outgoing tail, so the final sample leads
// directly into the first. Subtract the DC component before normalising.
export function makeLoop(buffer){
  if(buffer.duration<.5||buffer.duration>MAX_SECONDS||buffer.sampleRate!==RATE)
    throw Error('Choose a steady clip between 0.5 and 20 seconds long.');
  const fade=Math.min(Math.floor(buffer.length/5),Math.floor(.12*RATE)),n=buffer.length-fade;
  const data=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,c)=>{
    const x=buffer.getChannelData(c),y=x.slice(0,n);
    let sum=0;
    for(let i=0;i<n;i++){
      if(i<fade){
        const angle=i*Math.PI/(2*fade);
        y[i]=x[i]*Math.sin(angle)+x[n+i]*Math.cos(angle);
      }
      sum+=y[i];
    }
    for(let i=0;i<n;i++)y[i]-=sum/n;
    return y;
  });
  const energy=rms(data);
  if(!Number.isFinite(energy)||energy<1e-5)throw Error('Recording is silent or unreadable.');
  let peak=0;
  for(const a of data)for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(a[i]));
  const gain=Math.min(.18/energy,.97/peak);
  for(const a of data)for(let i=0;i<n;i++)a[i]*=gain;
  return data;
}

export function playbackBuffer(ctx,channels,rate=RATE){
  const buffer=ctx.createBuffer(channels.length,channels[0].length,rate);
  const gain=1/Math.max(.00001,rms(channels));
  channels.forEach((a,c)=>{
    const x=buffer.getChannelData(c);
    for(let i=0;i<x.length;i++)x[i]=a[i]*gain;
  });
  return buffer;
}

// Interpolate in pitch space. The equal-power pair maintains level as
// the throttle crosses an anchor. One sample works over the whole range.
export function sampleGains(anchors,rpm){
  const gains=anchors.map(()=>0);
  const j=anchors.findIndex(a=>a.rpm>=rpm);
  if(j<1)gains[j<0?anchors.length-1:0]=1;
  else{
    const lo=anchors[j-1].rpm, hi=anchors[j].rpm;
    const a=Math.PI*.5*Math.log(rpm/lo)/Math.log(hi/lo);
    gains[j-1]=Math.cos(a);
    gains[j]=Math.sin(a);
  }
  return gains;
}

export function engineSampleControls(root,sound,boat){
  if(!root||!boat)return;
  root.innerHTML=`
    <details>
      <summary style="cursor:pointer;color:var(--a);font-size:12px">Engine recordings</summary>
      <p id="engineVoice" style="margin:8px 0 12px"></p>
      <div class="grid2">
        <label class="field">Recording<select id="clipSlot"></select></label>
        <label class="field">Source RPM<input id="clipRPM" type="number" min="100" max="60000" step="1"></label>
      </div>
      <p id="clipStatus" role="status" style="overflow-wrap:anywhere;margin:8px 0"></p>
      <div class="grid2">
        <button type="button" class="soft" id="clipLoad">Load clip</button>
        <button type="button" class="soft" id="clipRemove">Remove</button>
      </div>
      <input id="clipFile" hidden type="file" accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a">
      <p style="margin-top:8px">Use steady recordings, 0.5–20 s and up to 4 MB each. KEEL blends up to three clips by RPM and includes them when you save the project.</p>
    </details>`;
  const el=id=>root.querySelector('#'+id);
  const slot=el('clipSlot'),rev=el('clipRPM'),file=el('clipFile');
  const status=el('clipStatus'),load=el('clipLoad'),remove=el('clipRemove');
  const defaults=sound.sampleDefaults(boat);
  labels.forEach(label=>slot.add(new Option(label)));
  function refresh(){
    const clips=boat.engineSamples??[],clip=clips[slot.selectedIndex],count=clips.filter(Boolean).length;
    el('engineVoice').textContent=count?
      'This boat uses your recordings. Remove all clips to restore the built-in engine.':
      defaults.description;
    for(let i=0;i<labels.length;i++)slot.options[i].textContent=labels[i]+(clips[i]?' · loaded':'');
    rev.value=clip?.rpm??defaults.rpm[slot.selectedIndex];
    load.textContent=clip?'Replace clip':'Load clip';
    remove.disabled=!clip;
    status.textContent=clip?clip.name+' · '+(clip.channels[0].length/RATE).toFixed(1)+' s loop':'No clip in this slot.';
  }
  slot.onchange=refresh;
  rev.onchange=()=>{
    const i=slot.selectedIndex,clips=boat.engineSamples??[];
    try{
      checkClip(clips,i,rev.valueAsNumber);
      if(clips[i]){clips[i].rpm=rev.valueAsNumber;refresh();}
    }catch(error){refresh();status.textContent=error.message;}
  };
  load.onclick=()=>file.click();
  remove.onclick=()=>{
    if(boat.engineSamples)boat.engineSamples[slot.selectedIndex]=null;
    refresh();
  };
  file.onchange=async()=>{
    const f=file.files?.[0],i=slot.selectedIndex,rpm=rev.valueAsNumber;
    file.value='';
    if(!f)return;
    sound.unlock();
    try{
      checkClip(boat.engineSamples??[],i,rpm);
      if(f.size>4000000)throw Error('Choose an audio file up to 4 MB.');
      slot.disabled=rev.disabled=load.disabled=remove.disabled=true;
      status.textContent='Preparing loop…';
      const audio=new OfflineAudioContext(2,1,RATE);
      const decoded=await audio.decodeAudioData(await f.arrayBuffer()).catch(()=>null);
      if(!decoded)throw Error('Cannot read this recording. Try a WAV or MP3 clip.');
      const channels=makeLoop(decoded);
      (boat.engineSamples??=[])[i]={name:f.name.slice(0,128),rpm,channels};
      refresh();
    }catch(error){status.textContent=error.message;}
    finally{
      slot.disabled=rev.disabled=load.disabled=false;
      remove.disabled=!boat.engineSamples?.[i];
    }
  };
  refresh();
}
