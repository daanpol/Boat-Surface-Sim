import {createCloudRenderer} from '../vendor/cloud-lab/index.mjs';
import {cloudState} from './cloud-state.js';
const canvas=document.createElement('canvas');
canvas.width=3072;canvas.height=672;
window.bake=async(type,seed)=>{
  const engine=await createCloudRenderer(canvas);
  try{
    engine.still(cloudState(type,seed),null,0,3);
    return canvas.toDataURL('image/png');
  }finally{engine.dispose()}
};
