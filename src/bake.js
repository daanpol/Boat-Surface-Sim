import {createCloudRenderer} from '../vendor/cloud-lab/index.mjs';
import {cloudCamera,cloudState} from './cloud-state.js';
const canvas=document.createElement('canvas');
canvas.width=1536;canvas.height=384;
window.bake=async(type,seed)=>{
 const engine=await createCloudRenderer(canvas);
 engine.draw(cloudState(type,15.5,4,seed),cloudCamera(type),0,{quality:1});
 const data=canvas.toDataURL('image/png');engine.dispose();return data;
};
