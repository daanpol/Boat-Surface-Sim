// Audio thread code without a separate file. A processor is written as a
// self-contained function (or as source text), so the page keeps working from
// a double-clicked file and the bundler needs no extra step.
const loaded=new WeakMap();

export const hasWorklet=ctx=>!!ctx.audioWorklet&&typeof AudioWorkletNode==='function';

// Chrome refuses blob: modules on a file: page, because such a blob has the
// origin "null". A data: module is allowed everywhere. Keep blob: for a page
// whose content policy forbids data:.
async function load(ctx,code){
  try{await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,'+encodeURIComponent(code))}
  catch{
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    try{await ctx.audioWorklet.addModule(url)}finally{URL.revokeObjectURL(url)}
  }
}

// Idempotent per context. The promise rejects where the browser refuses
// audio worklets, callers then use their fallback of ordinary nodes.
export function addWorklet(ctx,source){
  if(!hasWorklet(ctx))return Promise.reject(Error('No audio worklet.'));
  const code=typeof source==='string'?source:'('+source+')()';
  let modules=loaded.get(ctx);
  if(!modules)loaded.set(ctx,modules=new Map());
  if(!modules.has(code))modules.set(code,load(ctx,code));
  return modules.get(code);
}
