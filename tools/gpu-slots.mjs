// Machine-wide slots for work on the graphics card. Several captures, renders
// and bakes can be requested at once. Each waits for a free slot, so they never
// fight for memory or spoil each other's timings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root=process.env.KEEL_LOCKS||(fs.existsSync('C:/Claude Scratch/BoatSim')?'C:/Claude Scratch/BoatSim/locks':path.join(os.tmpdir(),'keel-locks'));
const alive=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code==='EPERM'}};

export async function gpuSlot({slots=+(process.env.KEEL_GPU_SLOTS||3),exclusive=false}={}){
  fs.mkdirSync(root,{recursive:true});
  const mine=[],need=exclusive?slots:1;
  const release=()=>{for(const dir of mine.splice(0))fs.rmSync(dir,{recursive:true,force:true})};
  process.on('exit',release);
  for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{release();process.exit(1)});
  for(let told=false;mine.length<need;){
    for(let i=0;i<slots&&mine.length<need;i++){
      const dir=path.join(root,'gpu-'+i);
      if(mine.includes(dir))continue;
      try{
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir,'pid'),String(process.pid));
        mine.push(dir);
      }catch{
        // Free a slot whose owner died, but give a new owner time to sign it.
        try{
          const pid=+fs.readFileSync(path.join(dir,'pid'),'utf8');
          if(!alive(pid))fs.rmSync(dir,{recursive:true,force:true});
        }catch{
          try{if(Date.now()-fs.statSync(dir).mtimeMs>15000)fs.rmSync(dir,{recursive:true,force:true})}catch{}
        }
      }
    }
    if(mine.length<need){
      if(!told){console.error('Waiting for a GPU slot…');told=true}
      await new Promise(r=>setTimeout(r,700+Math.random()*900));
    }
  }
  return release;
}
