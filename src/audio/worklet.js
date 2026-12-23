// Audio thread code without a separate file. A processor is written as a
// self-contained function (or as source text), so the page keeps working from
// a double-clicked file and the bundler needs no extra step.
const loaded=new WeakMap();

export const hasWorklet=ctx=>!!ctx.audioWorklet&&typeof AudioWorkletNode==='function';

// Idempotent per context. The promise rejects where the browser refuses
// audio worklets, callers then use their fallback of ordinary nodes.
export function addWorklet(ctx,source){
  if(!hasWorklet(ctx))return Promise.reject(Error('No audio worklet.'));
  const code=typeof source==='string'?source:'('+source+')()';
  let modules=loaded.get(ctx);
  if(!modules)loaded.set(ctx,modules=new Map());
  if(!modules.has(code)){
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    modules.set(code,ctx.audioWorklet.addModule(url).finally(()=>URL.revokeObjectURL(url)));
  }
  return modules.get(code);
}
