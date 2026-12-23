// Which level of detail a pass draws. A level is good enough when its largest
// error covers less than a pixel of the picture that is being drawn, so the
// small mirror and shadow pictures take coarser levels by themselves.
import {Box3,Matrix4,Vector3} from 'three';

// Largest distance to the full mesh in metres, level by level. The packer
// aims at 35 and 8 percent of the triangles.
export const levelErrors=[0,.004,.02];
const limit=.85,slack=.2;

// pixels: size of one metre at the boat in this picture. previous keeps a
// boat that rides on the border from switching to and fro.
export function levelFor(pixels,previous=0,errors=levelErrors){
  let level=0;
  while(level<errors.length-1&&errors[level+1]*pixels<limit*(level+1>previous?1-slack:1+slack))level++;
  return level;
}
export function pixelsPerMetre(height,camera,distance){
  const f=camera.projectionMatrix.elements[5];
  return camera.isOrthographicCamera?.5*height*f:.5*height*f/Math.max(.25,distance);
}
// The close cockpit needs four times the triangles of the far one. Swap with
// a margin, so that a slow pull back does not flicker.
export const nearHelm=(distance,was)=>distance<(was?3.4:2.8);

const eye=new Vector3(),inverse=new Matrix4();
export class Levels{
  constructor(root,box){
    this.root=root;this.box=box??new Box3();this.last=new WeakMap();
    this.call=-1;this.camera=null;this.level=0;this.forced=null;
  }
  // Same answer for every mesh of one render call.
  pick(renderer,camera){
    if(this.forced!==null)return this.forced;
    const call=renderer.info.render.frame;
    if(call===this.call&&camera===this.camera)return this.level;
    this.call=call;this.camera=camera;
    const target=renderer.getRenderTarget(),height=target?target.height:renderer.domElement.height;
    eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(this.root.matrixWorld).invert());
    this.level=levelFor(pixelsPerMetre(height,camera,this.box.distanceToPoint(eye)),this.last.get(camera)??0);
    this.last.set(camera,this.level);
    return this.level;
  }
  // Draw ranges change per pass, right before the draw call.
  attach(root){
    const levels=this;
    const show=function(renderer,scene,camera,geometry){
      const {start,count}=this.levels[levels.pick(renderer,camera)];
      geometry.setDrawRange(start,count);
    };
    // A shadow forgives twice the error of a picture.
    const shade=function(renderer,object,camera,shadowCamera,geometry){
      const {height}=renderer.getRenderTarget();
      const {start,count}=this.levels[levelFor(.45*pixelsPerMetre(height,shadowCamera,60))];
      geometry.setDrawRange(start,count);
    };
    root.traverse(mesh=>{
      if(!mesh.levels||mesh.levels[2]===mesh.levels[0])return;
      mesh.onBeforeRender=show;mesh.onBeforeShadow=shade;
    });
  }
}
