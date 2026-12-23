import * as T from 'three';
import {BowSpray} from '../spray.js';
import {DriveSpray} from '../drive-spray.js';
import {loadAtlas} from './atlas.js';
import {Parcels,parcelQuads,budgets} from './parcels.js';
import {SeaMap} from './sea-map.js';
import {PlumeLight} from './shading.js';
import {SprayPicture} from './layers.js';

const {clamp,smoothstep}=T.MathUtils;
// Size of the soft layer and of the opacity map, as a share of the picture.
const detail={performance:{soft:.5,eye:.10},high:{soft:.75,eye:.14},ultra:{soft:1,eye:.2}};
const chase=[1,2];

// All spray of one boat and of the wave tops around it. Physics steps only
// queue emitters. Once per picture the parcels move, throw their shadow and
// are drawn into one premultiplied layer that the resolve pass lays over the
// finished scene.
export class SprayField{
  constructor(scene,renderer,sea,cine){
    this.renderer=renderer;this.sea=sea;this.cine=cine;
    this.seaMap=new SeaMap();
    this.parcels=new Parcels({...this.seaMap.uniforms,...sea.interior.uniforms});
    const has=name=>renderer.extensions.has(name);
    this.light=new PlumeLight(this.parcels.state,has('EXT_float_blend')&&has('OES_texture_float_linear'));
    this.picture=new SprayPicture(this.parcels.state,this.light,sea.interior.uniforms);
    this.bow=new BowSpray(this.parcels.list);
    this.drive=new DriveSpray(this.parcels.list);
    this.eye=new T.PerspectiveCamera();
    this.eye.matrixAutoUpdate=this.eye.matrixWorldAutoUpdate=false;
    this.hull=new T.Vector3(3,1.5,10);this.pose=new T.Quaternion();
    this.box={ahead:8,astern:20,side:8,top:3};
    this.path=Array.from({length:120},()=>new T.Vector2());this.walked=0;
    this.place=new T.Vector4(0,0,0,1);this.course=new T.Vector4(0,-1,0,10);this.wind=new T.Vector2();
    this.heading=new T.Vector2(0,-1);this.point=new T.Vector3();this.forward=new T.Vector3();
    this.active=false;this.mode='high';
    this.drops=this.picture.layer;this.target=this.picture.soft;
    scene.add(this.picture.mirrorMesh);
    this._fit();
    loadAtlas().then(maps=>this.picture.setAtlas(...maps)).catch(error=>console.error(error));
    this.reset();
  }

  _fit(){
    this.quads?.dispose();
    this.quads=parcelQuads(this.parcels.count);
    this.light.setGeometry(this.quads);
    this.picture.setGeometry(this.quads,this.parcels);
  }

  reset(){
    this.bow.reset();this.drive.reset();this.parcels.reset();
    Object.assign(this.box,{ahead:8,astern:20,side:8,top:3});
    this.clock=0;this.quiet=Infinity;this.walked=0;this.crestRest=0;
    // Nothing of the last trial may steer this one: neither its waves nor the
    // place its camera looked from.
    this.seaDrawn=false;this.lastEye=null;
  }

  // One physics step. Emitters only, nothing is drawn.
  step(dt,body,sea,boat,drives,env){
    if(!(dt>0))return;
    this.clock+=dt;
    this.bow.step(dt,body,sea,boat);
    this.drive.step(dt,body,sea,drives);
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q),flat=Math.hypot(f.x,f.z)||1;
    const speed=Math.hypot(body.v.x,body.v.z);
    this.heading.set(f.x/flat,f.z/flat);
    const stern=this.point.set(0,0,.48*boat.length).sub(body.cg).applyQuaternion(body.q).add(body.pos);
    this.place.set(stern.x,0,stern.z,.5*boat.beam);
    this.course.set(this.heading.x,this.heading.y,speed,boat.length);
    this.hull.set(boat.beam,boat.height??.4*boat.beam,boat.length);
    this.pose.copy(body.q);
    const angle=(env.windDirection??env.direction??0)*Math.PI/180,wind=env.wind??0;
    this.wind.set(Math.sin(angle)*wind,-Math.cos(angle)*wind);
    this._measure(dt,this.parcels.list,speed,boat);
    if(this.parcels.full)this.advance();
    this.parcels.commit({dt,clock:this.clock%512,wind:this.wind,place:this.place,course:this.course,
      ...this._crests(dt,env,sea)});
  }

  // Follow the size of the plume, quickly up and slowly down, so that the
  // shadow map always holds it without wasting its texels.
  _measure(dt,list,speed,boat){
    const {box}=this,grow=1-Math.exp(-dt*6),shrink=1-Math.exp(-dt*.5);
    const follow=(key,value)=>{box[key]+=(value-box[key])*(value>box[key]?grow:shrink)};
    follow('astern',clamp(.6*boat.length+speed*(.35+.8*list.airtime),12,115));
    follow('top',clamp(1.2+.85*list.crown,2.5,24));
    follow('side',clamp(.5*boat.beam+2+.20*speed+this._swerve(),4,26));
    box.ahead=.55*boat.length+1;
    // Seconds since the last water left a source. The longest mist lives 31.
    this.quiet=list.count?0:this.quiet+dt;
  }

  // In a turn the plume lies beside the axis of the boat. How far, over the
  // last two seconds of its path.
  _swerve(){
    const {path,place,heading}=this;
    path[this.walked++%path.length].set(place.x,place.z);
    let far=0;
    for(let i=Math.max(0,this.walked-path.length);i<this.walked;i+=6){
      const p=path[i%path.length];
      far=Math.max(far,Math.abs((p.x-place.x)*-heading.y+(p.y-place.z)*heading.x));
    }
    return .8*far;
  }

  _crests(dt,env,sea){
    const eye=this.lastEye,gain=env.crestSprayGain??1,wave=sea.state?.wave??0;
    const gust=smoothstep(env.wind??0,6,23);
    if(!eye||!(gain>0)||gust<.02||wave<.04)return {};
    this.quiet=0;
    const rate=this.parcels.list.density*21000*gust;
    this.crestRest+=rate*dt;
    const crestCount=Math.floor(this.crestRest);
    this.crestRest-=crestCount;
    this.seek??=new T.Vector4();
    this.seek.set(eye.x,eye.z,86,gust);
    return {crest:this.seek,crestCount,crestScale:wave};
  }

  // Move the parcels to the present. The sea of the last picture is a frame
  // old at most, a few centimetres of height.
  advance(){
    const {renderer,sea,place,heading}=this;
    if(!this.parcels.queue.length&&!this.parcels.blank)return;
    const automatic=renderer.autoClear;
    renderer.autoClear=false;
    this.seaMap.update(renderer,sea,place.x-32*heading.x,place.z-32*heading.y,this.seaDrawn);
    place.y=0;
    this.parcels.flush(renderer);
    renderer.autoClear=automatic;
  }

  // Radiance of a white board in the sun and under the open sky.
  _lightUp(sea){
    const u=this.picture.uniforms,s=sea.uniforms,{sun,sky,body}=sea.daylight;
    u.sunDir.value.copy(s.keyDir.value);
    u.sunWhite.value.copy(sun).multiplyScalar(1/Math.PI);
    u.skyWhite.value.copy(sky).multiplyScalar(1/Math.PI);
    u.seaBody.value.copy(body);
  }

  // Before the sea is drawn, because its mirror also shows the spray.
  update(camera,env){
    const {sea,renderer,picture,light}=this;
    this.lastEye??=new T.Vector3();
    this.lastEye.copy(camera.position);
    const gains=[env.sprayGain??1,env.driveSprayGain??1,env.crestSprayGain??1].map(x=>clamp(x,0,2));
    // The balance of the light is set up while the first picture is drawn.
    this.visible=!env.xray&&this.quiet<32&&gains.some(x=>x>0)&&!!sea.daylight;
    this.advance();
    picture.mirrorMesh.visible=this.visible;
    this.hasDrops=this.visible;
    if(!this.visible)return;
    light.uniforms.familyGain.value.fromArray(gains);
    this._lightUp(sea);
    const automatic=renderer.autoClear,target=renderer.getRenderTarget(),alpha=renderer.getClearAlpha();
    this.clear??=new T.Color();renderer.getClearColor(this.clear);
    renderer.autoClear=false;
    light.aim(sea.uniforms.keyDir.value,this.point.set(this.place.x,0,this.place.z),this.heading,this.box);
    // The boat itself keeps the sun from the spray in its lee.
    const own=light.uniforms,{x:b,y:h,z:l}=this.hull;
    own.worldToHull.value.copy(sea.interior.uniforms.worldToDry.value);
    own.hullLow.value.set(-.48*b,.10*h,-.48*l);own.hullHigh.value.set(.48*b,.66*h,.48*l);
    own.sunInHull.value.copy(sea.uniforms.keyDir.value).applyQuaternion(this.pose.conjugate());this.pose.conjugate();
    light.castShadow(renderer,camera);
    renderer.setRenderTarget(target);renderer.setClearColor(this.clear,alpha);renderer.autoClear=automatic;
    sea.reflectionCam?.layers.enable(2);
    picture.mirrorFrame.set(1,sea.target?.height??800);
    this.modeOfView=null;
  }

  // Quality of the particle system. Off keeps the drops and leaves out what
  // makes the plume a volume.
  prepare(mode){
    this.seaDrawn=true;
    this.mode=mode;
    const quality=budgets[mode]?mode:'performance';
    if(quality!==this.parcels.quality){this.parcels.setQuality(quality);this._fit()}
    if(this.sea.uniforms.eyeDepth.value>0)this.hasDrops=false;
  }
  defer(){}
  restore(){}

  // Distances from the lens to the plume bound the layers of the opacity map.
  _range(camera){
    const {box,heading,place}=this,p=this.point.copy(camera.position),dx=p.x-place.x,dz=p.z-place.z;
    const along=dx*heading.x+dz*heading.y,across=-dx*heading.y+dz*heading.x,length=this.course.w;
    const gap=(x,lo,hi)=>Math.max(lo-x,0,x-hi),far=(x,lo,hi)=>Math.max(x-lo,hi-x);
    const near=Math.hypot(gap(along,-box.astern,box.ahead+.5*length),gap(across,-box.side,box.side),gap(p.y,-1,box.top));
    const end=Math.hypot(far(along,-box.astern,box.ahead+.5*length),far(across,-box.side,box.side),far(p.y,-1,box.top));
    return {near:clamp(near,.6,400),far:clamp(end,4,500),behind:-along,across:Math.abs(across),height:p.y};
  }

  renderDrops(renderer,camera,depth,size,air,priorVP,shutter,delta){
    const {eye,cine,light,picture}=this,{taa}=cine,level=detail[this.parcels.quality];
    // The layer is laid over the filtered scene, so it must not follow the
    // sub-pixel shifts of the temporal filter.
    const steady=taa.owner===camera;
    eye.projectionMatrix.copy(steady?taa.projection:camera.projectionMatrix);
    eye.projectionMatrixInverse.copy(steady?taa.inverse:camera.projectionMatrixInverse);
    eye.matrixWorld.copy(camera.matrixWorld);eye.matrixWorldInverse.copy(camera.matrixWorldInverse);
    eye._reversedDepth=camera._reversedDepth;
    const r=this._range(camera);
    // A camera astern looks along the plume. Thin what hangs between lens and
    // transom to separate drops so that the boat stays in sight.
    const inside=smoothstep(r.behind,.5,4)*(1-smoothstep(r.across,.6*this.box.side,1.2*this.box.side))
      *(1-smoothstep(r.height,this.box.top,this.box.top+5));
    light.uniforms.thinning.value.set(.18*r.behind,.95*r.behind,inside);
    const target=renderer.getRenderTarget(),automatic=renderer.autoClear,alpha=renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.autoClear=false;
    light.look(renderer,eye,size,r.near,r.far,level.eye);
    picture.uniforms.shadowPower.value=.72*this.sunShare();
    picture.render(renderer,eye,{depth,size,scale:level.soft,priorView:priorVP,shutter,delta,
      air:this.airVector(air),twinkle:Math.floor(this.clock*30)});
    renderer.autoClear=automatic;renderer.setClearColor(this.clear,alpha);renderer.setRenderTarget(target);
  }
  render(){}

  sunShare(){
    const {sunWhite:s,skyWhite:k}=this.picture.uniforms;
    return s.value.y/Math.max(1e-6,s.value.y+k.value.y);
  }
  airVector(air){
    return (this.air??=new T.Vector3()).set(air.mistExt.value,air.aerosolExt.value,air.heightScale.value);
  }

  dispose(){
    this.parcels.dispose();this.seaMap.dispose();this.light.dispose();this.picture.dispose();this.quads.dispose();
  }
}
