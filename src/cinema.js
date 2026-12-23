import * as T from 'three';
import {Film} from './film.js';
import {TemporalAA} from './temporal-aa.js';
import {SpatialAA} from './spatial-aa.js';
import {RayShadows} from './ray-shadows.js';
import {prepareReflections} from './ray-reflections.js';
import {FidelityFX} from './fidelity.js';
import {renderScale,multisampleCounts} from './graphics.js';
import {AirVolume} from './air-volume.js';
import {matchOffsets} from './scene-depth.js';
import {mainView} from './surface-tag.js';
import {Daylight} from './daylight.js';
import {SunShadows,boatShadeUniforms} from './sun-shadow.js';
import {SunField,sunFieldUniforms} from './sun-field.js';
import {SolidLight} from './solid-light.js';
import {Lens} from './lens.js';
import {skyMaterial} from './sky-dome.js';
import {resolvePass,developPass,presentPass} from './picture.js';
import {colourTarget,copyTarget,chooseFormat} from './targets.js';
export {candidateFormats,colourTarget,chooseFormat} from './targets.js';

// Build two transforms from this frame's homogeneous clip space to the
// preceding exposure. Combining matrices on the CPU avoids subtracting
// large world coordinates in a fragment shader far from the origin.
export class Exposure {
  constructor(){
    this.priorVP=new T.Matrix4();this.priorHull=new T.Matrix4();
    this.world=new T.Matrix4();this.boat=new T.Matrix4();this.vertical=new T.Vector4();this.worldW=new T.Vector4();
    this.clipToWorld=new T.Matrix4();this.pose=new T.Matrix4();
    this.min=new T.Vector3(-1e4,-1e4,-1e4);this.max=new T.Vector3(1e4,1e4,1e4);
    // View-projections without the subpixel shift, for passes that draw their
    // own motion.
    this.cleanVP=new T.Matrix4();this.priorCleanVP=new T.Matrix4();this.hull=new T.Matrix4();
    this.lastRotation=new T.Quaternion();
    const U=value=>({value});
    // The inputs of motionGLSL. pose is this frame's clip space to the boat.
    this.uniforms={worldMotion:U(this.world),boatMotion:U(this.boat),clipToBoat:U(this.pose),
      verticalMotion:U(this.vertical),worldW:U(this.worldW),boatMin:U(this.min),boatMax:U(this.max),
      crewOn:U(false),crewMotion:U(null)};
    this.reset();
  }
  reset(){this.valid=false;this.ready=false;this.shot=null;this.scale=0}
  // Untagged parts outside these bounds stand still in the world.
  bound(box,pad=.6){this.min.copy(box.min).addScalar(-pad);this.max.copy(box.max).addScalar(pad)}
  continuous(camera,{time,delta,mode,shot,cover,submerged,paused,inspect}){
    const step=time-this.time;
    return this.ready && !paused && !inspect && this.mode===mode && this.cover===cover &&
      this.submerged===submerged && this.shot===shot && step>=0 && step<.26 && delta>0 && delta<.25 &&
      Math.abs(camera.quaternion.dot(this.lastRotation))>.95;
  }
  measure(camera,hull,state,projection=camera.projectionMatrix){
    this.priorCleanVP.copy(this.cleanVP);this.priorHull.copy(this.hull);
    this.cleanVP.multiplyMatrices(projection,camera.matrixWorldInverse);this.hull.copy(hull);
    const {time,delta,mode,shot,cover,submerged,paused,inspect,blur}=state;
    const valid=this.continuous(camera,state),step=time-this.time;
    this.scale=0;
    this.valid=valid;
    if(valid){
      this.clipToWorld.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
      this.world.multiplyMatrices(this.priorVP,this.clipToWorld);
      this.pose.copy(hull).invert().multiply(this.clipToWorld);
      this.boat.multiplyMatrices(this.priorVP,this.priorHull).multiply(this.pose);
      // The previous clip position needs a homogeneous world-space offset.
      this.vertical.set(0,-step,0,0).applyMatrix4(this.priorVP);
      const e=this.clipToWorld.elements;
      this.worldW.set(e[3],e[7],e[11],e[15]);
      this.scale=Math.min(2.,T.MathUtils.clamp(blur,0,2)*.01/delta);
    }
    this.priorVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.lastRotation.copy(camera.quaternion);
    this.time=time;this.mode=mode;this.shot=shot;this.cover=cover;this.submerged=submerged;
    this.ready=!paused&&!inspect;
    return this.scale;
  }
}

const curves={off:0,agx:1,neutral:2};
const spot=new T.Vector3();
export class Cinema {
  constructor(renderer){
    this.format=chooseFormat(renderer);
    matchOffsets(renderer);
    this.formatLabel=this.format.label;
    const gl=renderer.getContext();
    this.samples=multisampleCounts(gl,this.format.type===T.HalfFloatType?gl.RGBA16F:gl.RGBA8);
    this.output=new T.Vector2();
    this.spatial=new SpatialAA();
    this.taa=new TemporalAA();
    this.rayShadows=new RayShadows();
    this.solid=new SolidLight(this.rayShadows);
    this.fidelity=new FidelityFX();
    this.lens=new Lens();
    this.target=colourTarget(1,1,this.format,true);
    this.target.texture.name='Linear scene';
    // The scene without water, for refraction and for occlusion.
    this.opaque=colourTarget(1,1,this.format,true);
    this.opaque.texture.name='Opaque scene';
    // The finished picture in linear light.
    this.picture=colourTarget(1,1,this.format);
    this.picture.depthBuffer=false;
    this.picture.texture.name='Linear picture';
    this.clearColour=new T.Color();
    this.size=new T.Vector2();
    const m=this.motion=new Exposure();
    const U=value=>({value});
    this.film=new Film();
    const inspectView=U(false),surface=U(this.target.texture);
    this.uniforms={...m.uniforms,linearFrame:U(this.target.texture),surface,sceneDepth:U(this.target.depthTexture),
      dropsEnabled:U(false),sprayDrops:U(null),
      sprayEnabled:U(false),sprayVolume:U(null),spraySize:U(new T.Vector2()),
      airEnabled:U(false),airVolume:U(null),airSize:U(new T.Vector2()),nearOverRange:U(0),
      invProject:U(new T.Matrix4()),eyeToWorld:U(new T.Matrix4()),
      edgeFilter:U(true),jitterDelta:U(new T.Vector2()),pixels:U(this.size),shutterScale:U(0),inspectView};
    this.finish={...this.film.uniforms,picture:U(this.picture.texture),surface,glare:U(null),exposureMap:U(null),
      sunSpot:U(new T.Vector3()),sunTint:U(new T.Vector3()),glareShare:U(.035),sharpen:U(0),aspect:U(1),
      inspectView,encodedPass:U(false),lensOn:U(true),displayCurve:U(3)};
    const tri=new T.BufferGeometry();
    tri.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    const mesh=material=>Object.assign(new T.Mesh(tri,material),{frustumCulled:false});
    this.compose=mesh(resolvePass(this.uniforms));
    this.screen=mesh(developPass(this.finish));
    this.copy=mesh(presentPass({imageMap:U(null)}));
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.frame=-1;
  }
  reset(){this.motion.reset();this.taa.reset();this.lens.reset()}
  supported(mode){return !mode.startsWith('msaa')||this.samples.includes(+mode.slice(4))}

  // Take over the light of a sea and the moment before its surface draws. The
  // sea draws after everything solid: copy what is already there, so the
  // refracted hull costs no second pass over the scene.
  attach(sea,renderer){
    if(this.sea===sea)return;
    this.daylight?.dispose();this.shadows?.dispose();this.air?.dispose();this.field?.dispose();
    this.sea=sea;sea.sceneCopy=true;
    this.daylight=new Daylight(sea,renderer);
    this.air=new AirVolume(this.format,sea.uniforms);
    this.field=new SunField(sea);
    // The sea hazes its reflections with the same air.
    for(const u of [sea.uniforms,sea.water.material.uniforms])Object.assign(u,this.air.medium,sunFieldUniforms,boatShadeUniforms);
    Object.assign(this.uniforms,this.air.medium);
    this.shadows=new SunShadows(sea.scene,sea.light,renderer);
    sea.sky.material.dispose();sea.sky.material=skyMaterial(sea.uniforms);
    sea.reflectionCam?.layers.enable(1);
    sea.water.renderOrder=5;
    sea.water.onBeforeRender=(renderer,scene,camera)=>{
      if(mainView.value)this.solidsDone(renderer,camera);
    };
  }
  solidsDone(renderer,camera){
    const {sea}=this,u=sea.uniforms,scene=renderer.getRenderTarget();
    if(sea.conditions.xray||!scene)return;
    copyTarget(renderer,scene,this.opaque);
    renderer.setRenderTarget(scene);
    u.underMap.value=this.opaque.texture;
    u.underDepth.value=this.opaque.depthTexture;
    u.cameraRange.value.set(camera.near,camera.far);
    u.underOn.value=true;
    this.solid.render(renderer,camera,this.opaque,scene,this.solidState);
  }

  begin(renderer,camera,state,sea){
    if(sea){
      this.attach(sea,renderer);
      prepareReflections(sea,state.hullRoot,this.rayShadows);
    }
    renderer.getDrawingBufferSize(this.output);
    const requested=state.antiAliasing??'edge';
    const mode=this.supported(requested)?requested:'fxaa';
    const n=mode.startsWith('msaa')?+mode.slice(4):0;
    const scale=state.inspect?1:renderScale(state.upscaler);
    const w=Math.max(1,Math.round(this.output.x*scale)),h=Math.max(1,Math.round(this.output.y*scale));
    const key=[mode,scale,state.rayShadows,sea?.conditions.waterReflections,state.inspect,w,h].join('/');
    if(this.lastKey!==key){
      const exposed=this.lens.cut;
      this.reset();
      // Another size or filter is no reason to meter again.
      if(this.lastKey)this.lens.cut=exposed;
      if(this.mode==='taa'&&mode!=='taa')this.taa.dispose();
      if(mode!=='fxaa'&&mode!=='smaa')this.spatial.dispose();
      if(this.scaled&&scale===1)this.fidelity.dispose();
      if(this.target.samples!==n){
        this.target.dispose();
        this.target=colourTarget(w,h,this.format,true);
        this.target.texture.name='Linear scene';
        this.target.samples=n;
      }else this.target.setSize(w,h);
      this.picture.setSize(w,h);
      this.lastKey=key;
    }
    this.size.set(w,h);this.mode=mode;this.scaled=scale<1;
    // The driver's own head and helmet hang on layer 1.
    if(state.mode===3)camera.layers.disable(1);else camera.layers.enable(1);
    this.temporal=mode==='taa'&&!state.paused&&!state.inspect;
    this.taa.begin(camera,w,h,this.temporal);
  }
  end(camera){this.taa.end(camera);this.field?.off()}

  // WebGL may discard the default framebuffer after presentation. Repeat
  // only the final full-screen pass from its retained textures, on demand.
  // This avoids advancing time, jitter, exposure or camera on an F1 press.
  capture(renderer,canvas){
    if(!this.lastKey||renderer.getContext().isContextLost())throw Error('No frame');
    const scene=renderer.domElement;
    renderer.render(this.finish.encodedPass.value?this.copy:this.screen,this.camera);
    canvas.width=scene.width;canvas.height=scene.height;
    canvas.getContext('2d',{alpha:false}).drawImage(scene,0,0);
  }

  // Trees, bridges and houses of the current place, looked up now and then.
  _castsCoast(group){
    if(this.frame%90)return this.coastCasts;
    const find=o=>o.visible&&((o.isMesh&&o.castShadow)||o.children.some(find));
    return this.coastCasts=this.sea.scene.children.some(o=>o!==group&&!o.isLight&&find(o));
  }
  // Everything that must be known before the first lit draw.
  _light(renderer,camera,group,state,submerged){
    const {sea}=this,direction=sea.uniforms.keyDir.value,rig=state.hullRoot?.helmRig,env=state.filmSettings??{};
    this.daylight.render(renderer,state.paused);
    this.air.prepare(sea,this.daylight);
    this.field.render(renderer,camera,group.position,{cut:!this.motion.ready,paused:state.paused});
    this.shadows.fit({boat:group,root:state.hullRoot,direction,camera,frame:this.frame,
      helm:(rig?.near??state.mode===3)&&Array.isArray(rig?.eye)?rig.eye:null});
    this.shadows.fitCoast(camera,direction,this._castsCoast(group));
    this.shadows.share(!state.inspect&&direction.y>.03);
    this.motion.bound(this.shadows.bounds);
    const rays=this.rayShadows.prepare(sea,camera,state.hullRoot,state.inspect||submerged?'off':(state.rayShadows??'off'));
    this.solidState={ambient:state.inspect?0:(env.ao??1),rays,turn:this.temporal?this.frame%64:0,planes:this.rayShadows.uniforms.planes.value};
  }
  // The sun in the picture, for the flare.
  _sunSpot(camera,sea,strength){
    const s=this.finish.sunSpot.value,sun=sea.uniforms.sun.value;
    spot.copy(sun).transformDirection(camera.matrixWorldInverse);
    s.z=0;
    if(spot.z>-.02||sun.y<-.02)return;
    const p=camera.projectionMatrix.elements;
    s.x=.5+.5*((p[0]*spot.x+p[8]*spot.z)/-spot.z);s.y=.5+.5*((p[5]*spot.y+p[9]*spot.z)/-spot.z);
    s.z=Math.abs(s.x-.5)<.56&&Math.abs(s.y-.5)<.56?1:0;
    const beam=sea.uniforms.solarBeam.value;
    this.finish.sunTint.value.copy(beam).multiplyScalar(strength/Math.max(.05,beam.y));
  }
  render(renderer,sea,camera,group,state){
    this.frame++;
    const submerged=sea.uniforms.eyeDepth.value>0;
    const motionState={...state,submerged};
    this._light(renderer,camera,group,state,submerged);
    const shutter=this.motion.continuous(camera,motionState)?
      .01*T.MathUtils.clamp(state.blur,0,2)*(sea.conditions.foamBlur??1):0;
    sea.uniforms.foamShutter.value=shutter;
    const previous=renderer.getRenderTarget(),alpha=renderer.getClearAlpha();
    renderer.getClearColor(this.clearColour);
    try{
      // The mirror pass of this frame has already walked the scene graph.
      sea.scene.matrixWorldAutoUpdate=!sea.uniforms.mirrorOn.value;
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0,0);
      this.spray?.defer();
      mainView.value=true;
      sea.render(camera,renderer);
    }finally{
      mainView.value=false;
      sea.scene.matrixWorldAutoUpdate=true;
      this.shadows.restore();
      this.spray?.restore();
      renderer.setRenderTarget(previous);
      renderer.setClearColor(this.clearColour,alpha);
    }
    const u=this.uniforms,f=this.finish;
    u.surface.value=this.target.texture;
    u.sceneDepth.value=submerged?sea.column.target.depthTexture:this.target.depthTexture;
    u.airEnabled.value=!state.inspect&&!submerged;
    if(u.airEnabled.value){
      u.invProject.value.copy(camera.projectionMatrixInverse);u.eyeToWorld.value.copy(camera.matrixWorld);
      this.air.render(renderer,camera,u.sceneDepth.value,this.size,sea);
      u.airVolume.value=this.air.target.texture;
      u.airSize.value.set(this.air.target.width,this.air.target.height);
      u.nearOverRange.value=camera.near/(camera.far-camera.near);
    }
    u.dropsEnabled.value=u.airEnabled.value&&!!this.spray?.hasDrops;
    if(u.dropsEnabled.value){
      this.spray.renderDrops(renderer,camera,u.sceneDepth.value,this.size,this.air.uniforms,
        this.motion.priorVP,shutter,state.delta,this.temporal?this.taa.jitterDelta:null);
      u.sprayDrops.value=this.spray.drops.texture;
    }
    u.sprayEnabled.value=u.airEnabled.value&&!!this.spray?.active;
    if(u.sprayEnabled.value){
      this.spray.render(renderer,camera,u.sceneDepth.value,this.size,sea.hardware);
      u.sprayVolume.value=this.spray.target.texture;
      u.spraySize.value.set(this.spray.target.width,this.spray.target.height);
    }
    u.shutterScale.value=this.motion.measure(camera,group.matrixWorld,motionState,this.temporal?this.taa.projection:camera.projectionMatrix);
    const crew=state.crew?.drawMotion?.(renderer,camera,this.motion,this.size)??null;
    u.crewMotion.value=crew;u.crewOn.value=!!crew&&this.motion.valid;
    const mode=this.mode;
    if(this.temporal)u.jitterDelta.value.copy(this.taa.jitterDelta);
    else u.jitterDelta.value.set(0,0);
    u.edgeFilter.value=mode==='edge'||(mode==='taa'&&!this.temporal);
    let frame=this.target.texture;
    if(this.temporal)frame=this.taa.resolve(renderer,frame,u.sceneDepth.value,this.motion,motionState);
    u.linearFrame.value=frame;
    u.inspectView.value=state.inspect;
    renderer.setRenderTarget(this.picture);
    renderer.render(this.compose,this.camera);
    renderer.setRenderTarget(previous);

    const env=state.filmSettings??{},base=2**T.MathUtils.clamp(state.exposure??0,-3,3);
    f.lensOn.value=!state.inspect;
    if(!state.inspect){
      this.lens.render(renderer,this.picture.texture,this.target.texture,this.size,{base,auto:env.autoExposure??true,
        inside:state.mode===3,dt:state.delta,paused:state.paused});
      f.glare.value=this.lens.glare;
      f.exposureMap.value=this.lens.exposure;
      f.glareShare.value=.035*(env.bloom??1);
      this._sunSpot(camera,sea,env.bloom??1);
    }
    f.aspect.value=this.size.x/this.size.y;
    f.sharpen.value=this.temporal&&!this.scaled?.55:0;
    f.displayCurve.value=curves[state.toneMap]??3;
    this.film.prepare(renderer,this.picture.texture,this.size,state,this.lens.exposure);
    const spatial=mode==='fxaa'||mode==='smaa';
    f.encodedPass.value=spatial||this.scaled;
    if(!f.encodedPass.value){
      if(this.display){this.display.dispose();this.display=null}
      renderer.render(this.screen,this.camera);
      return;
    }
    // Spatial AA and FSR work on display values. Perform the sRGB transfer
    // once, then present the processed texture directly to the canvas.
    this.display??=new T.WebGLRenderTarget(1,1,{depthBuffer:false,colorSpace:T.NoColorSpace});
    this.display.setSize(this.size.x,this.size.y);
    try{
      renderer.setRenderTarget(this.display);
      renderer.render(this.screen,this.camera);
    }finally{renderer.setRenderTarget(previous)}
    let result=this.display.texture;
    if(spatial)result=this.spatial.resolve(renderer,result,mode,this.size.x,this.size.y);
    if(this.scaled)result=this.fidelity.resolve(renderer,result,this.output.x,this.output.y,state.fsrSharpness);
    this.copy.material.uniforms.imageMap.value=result;
    renderer.render(this.copy,this.camera);
  }
  dispose(){
    this.spray?.dispose();this.air?.dispose();this.target.dispose();this.opaque.dispose();this.picture.dispose();
    this.taa.dispose();this.spatial.dispose();this.fidelity.dispose();this.rayShadows.dispose();this.film.dispose();
    this.solid.dispose();this.lens.dispose();this.daylight?.dispose();this.shadows?.dispose();this.field?.dispose();
    this.display?.dispose();
    for(const mesh of [this.compose,this.screen,this.copy])mesh.material.dispose();
    this.screen.geometry.dispose();
  }
}
