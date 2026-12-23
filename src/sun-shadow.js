import * as T from 'three';
import {matchDepth} from './scene-depth.js';
// Adds sunOpen() to every shader with lights.
import './sun-field.js';

// Sun shadows at three scales, all through three's own light uniforms, so that
// every lit material receives them without a line of its own.
//
//   boat   one map, refitted to the boat every frame. The texel grid follows
//          the hull and its heading, so an edge on the deck does not crawl.
//   helm   a window in the same map at 1.5 mm per texel around the driver,
//          drawn only while the close cockpit is on screen.
//   coast  the cached map of a second, black light: trees, bridges, houses and
//          ridges up to ten kilometres up-sun. It is drawn again when the
//          camera or the sun has moved far enough.
//
// The helm window travels in two fields of the light that the soft filter does
// not need: radius holds its centre, intensity its scale.
const grid=2048,flag=16;
export function packWindow(x,y){
  const q=v=>Math.round(T.MathUtils.clamp(v,0,1)*(grid-1));
  return flag+q(x)+grid*q(y);
}

const filter=/* glsl */`
	// Uniform cubic spline over 4 x 4 texels of one window of the map.
	vec4 shadeWeights( float f ) {
		float g = 1.0 - f, f2 = f * f, f3 = f2 * f;
		return vec4( g * g * g, 3.0 * f3 - 6.0 * f2 + 4.0, - 3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0, f3 ) / 6.0;
	}
	float shadeWindow( sampler2D shadowMap, vec2 uv, ivec2 origin, ivec2 size, float z ) {
		vec2 p = uv * vec2( size ) - 0.5, base = floor( p );
		vec4 wx = shadeWeights( p.x - base.x ), wy = shadeWeights( p.y - base.y );
		ivec2 corner = ivec2( base ) - 1;
		float lit = 0.0;
		for ( int j = 0; j < 4; j ++ ) {
			vec4 row;
			for ( int i = 0; i < 4; i ++ ) {
				ivec2 q = origin + clamp( corner + ivec2( i, j ), ivec2( 0 ), size - 1 );
				float depth = unpackRGBAToDepth( texelFetch( shadowMap, q, 0 ) );
				#ifdef USE_REVERSED_DEPTH_BUFFER
					row[ i ] = step( depth, z );
				#else
					row[ i ] = step( z, depth );
				#endif
			}
			lit += wy[ j ] * dot( wx, row );
		}
		return lit;
	}
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		if ( shadowIntensity <= 0.0 ) return 1.0;
		vec3 at = shadowCoord.xyz / shadowCoord.w;
		at.z += shadowBias;
		vec2 border = min( at.xy, 1.0 - at.xy );
		float inside = min( border.x, border.y );
		if ( inside <= 0.0 || at.z > 1.0 || at.z < 0.0 ) return 1.0;
		ivec2 size = ivec2( shadowMapSize );
		if ( shadowIntensity > 8.0 ) {
			// The helm lies beside the boat in the same texture.
			float place = shadowRadius - ${flag}.0, zoom = shadowIntensity - ${flag}.0;
			vec2 centre = vec2( mod( place, ${grid}.0 ), floor( place / ${grid}.0 ) ) / ${grid-1}.0;
			vec2 scale = vec2( mod( zoom, ${grid}.0 ), floor( zoom / ${grid}.0 ) ) * ${(32/(grid-1)).toFixed(9)};
			vec2 near = ( at.xy - centre ) * scale + 0.5;
			vec2 rim = min( near, 1.0 - near );
			if ( min( rim.x, rim.y ) > 0.002 ) return shadeWindow( shadowMap, near, ivec2( size.x, 0 ), size, at.z );
			return shadeWindow( shadowMap, at.xy, ivec2( 0 ), size, at.z );
		}
		float shade = shadeWindow( shadowMap, at.xy, ivec2( 0 ), size, at.z );
		return mix( 1.0, shade, shadowIntensity * smoothstep( 0.0, 0.02, inside ) );
	}
	`;

// A black light contributes nothing but its shadow map. Skip its shading and
// multiply its map into the sun.
const lights=/* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	float shadedSun = sunOpen( cameraPosition - vViewPosition * mat3( viewMatrix ) );
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#if NUM_DIR_LIGHT_SHADOWS > 1
	#pragma unroll_loop_start
	for ( int i = 1; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		if ( receiveShadow && directionalLights[ i ].color == vec3( 0.0 ) ) {
			directionalLightShadow = directionalLightShadows[ i ];
			shadedSun *= getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] );
		}
	}
	#pragma unroll_loop_end
	#endif
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		if ( directionalLight.color != vec3( 0.0 ) ) {
			getDirectionalLightInfo( directionalLight, directLight );
			#if UNROLLED_LOOP_INDEX == 0
			directLight.color *= shadedSun;
			#endif
			#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
			directionalLightShadow = directionalLightShadows[ i ];
			directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
			#endif
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
	#pragma unroll_loop_end
#endif
`;
function between(source,from,to,text){
  const a=source.indexOf(from),b=source.indexOf(to,a+1);
  if(a<0||b<0)throw Error('three.js shadow shader changed near '+from);
  return source.slice(0,a)+text+source.slice(b);
}
const chunk=T.ShaderChunk;
if(!chunk.shadowmap_pars_fragment.includes('shadeWindow')){
  chunk.shadowmap_pars_fragment=between(chunk.shadowmap_pars_fragment,'float getShadow( sampler2D','vec2 cubeToUV(',filter);
  chunk.lights_fragment_begin=between(chunk.lights_fragment_begin,'#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )','#if ( NUM_RECT_AREA_LIGHTS > 0 )',lights);
}

// The boat's shadow for shaders without three's lights, such as the sea.
export const boatShadeUniforms={boatShadeMap:{value:null},boatShadeMatrix:{value:new T.Matrix4()},boatShade:{value:new T.Vector3()}};
export const boatShadeGLSL=/* glsl */`
uniform sampler2D boatShadeMap;
uniform mat4 boatShadeMatrix;
uniform vec3 boatShade; // bias, strength, texels per window
// Visible share of the sun behind the boat. 1 at once outside its shadow map.
float boatSun(vec3 world){
  if(boatShade.y<=0.)return 1.;
  vec4 c=boatShadeMatrix*vec4(world,1.);
  vec3 at=c.xyz/c.w;
  vec2 border=min(at.xy,1.-at.xy);
  if(min(border.x,border.y)<=0.||at.z>1.||at.z<0.)return 1.;
  // Bilinear 3 x 3 in the left half of the atlas.
  vec2 p=at.xy*boatShade.z-.5,base=floor(p),f=p-base;
  float lit=0.,z=at.z+boatShade.x;
  for(int j=0;j<4;j++)for(int i=0;i<4;i++){
    ivec2 q=clamp(ivec2(base)+ivec2(i,j)-1,ivec2(0),ivec2(boatShade.z)-1);
    float depth=dot(texelFetch(boatShadeMap,q,0),vec4(255./256.,255./65536.,255./16777216.,1./16777216.));
    #ifdef USE_REVERSED_DEPTH_BUFFER
      float open=step(depth,z);
    #else
      float open=step(z,depth);
    #endif
    lit+=open*(i==0?1.-f.x:i==3?f.x:1.)*(j==0?1.-f.y:j==3?f.y:1.);
  }
  return mix(1.,lit/9.,boatShade.y);
}
`;

const corner=new T.Vector3(),centre=new T.Vector3(),xAxis=new T.Vector3(),yAxis=new T.Vector3(),eye=new T.Vector3();
const local=new T.Matrix4(),box=new T.Box3(),part=new T.Box3();

// Bounds of everything that casts in the frame of the boat.
export function casterBounds(root,out=new T.Box3()){
  out.makeEmpty();
  root.updateWorldMatrix(true,true);
  const inverse=new T.Matrix4().copy(root.matrixWorld).invert();
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh||!mesh.castShadow)return;
    const {geometry}=mesh;
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    local.multiplyMatrices(inverse,mesh.matrixWorld);
    part.copy(geometry.boundingBox).applyMatrix4(local);
    if(Number.isFinite(part.min.x+part.max.x+part.min.y+part.max.y+part.min.z+part.max.z))out.union(part);
  });
  if(out.isEmpty())out.set(new T.Vector3(-3,-1,-6),new T.Vector3(3,3,6));
  return out;
}

// Half width and height of the bounds seen along the light, in steps so that
// the texel size stays put while the boat pitches.
export function lightExtent(bounds,matrix,x,y,step=.5){
  let w=0,h=0;
  bounds.getCenter(centre).applyMatrix4(matrix);
  for(let i=0;i<8;i++){
    corner.set(i&1?bounds.max.x:bounds.min.x,i&2?bounds.max.y:bounds.min.y,i&4?bounds.max.z:bounds.min.z)
      .applyMatrix4(matrix).sub(centre);
    w=Math.max(w,Math.abs(corner.dot(x)));h=Math.max(h,Math.abs(corner.dot(y)));
  }
  const fit=v=>Math.ceil((v+.12)/step)*step;
  return [fit(w),fit(h)];
}

export class SunShadows{
  constructor(scene,sun,renderer,{coastSize=4096,reach=1000}={}){
    this.scene=scene;this.sun=sun;this.reach=reach;
    const coast=this.coast=new T.DirectionalLight(0x000000,0);
    coast.name='Coast sun';coast.castShadow=true;
    scene.add(coast,coast.target);
    matchDepth(renderer,sun.shadow.camera,coast.shadow.camera);
    const reversed=renderer?.capabilities?.reversedDepthBuffer===true;
    // A bias moves the receiver towards the light.
    this.toward=reversed?1:-1;
    const near=sun.shadow;
    near.mapSize.set(2048,2048);
    near.map?.dispose();near.map=null;
    near._frameExtents.set(2,1);
    near._viewports=[new T.Vector4(0,0,1,1),new T.Vector4(1,0,1,1)];
    near.updateMatrices=(update=>(light,part=0)=>{
      const cam=near.camera,{w,h}=this;
      if(part===0){
        this._only(this.boat,true);
        // The helmet is hidden from the helm camera, not from the sun.
        this.layers=this.camera?.layers.mask;this.camera?.layers.enable(1);
        Object.assign(cam,{left:-w,right:w,top:h,bottom:-h});cam.updateProjectionMatrix();
        update.call(near,light);
        return;
      }
      // Same direction and depth range, smaller window. The materials keep the
      // matrix of the whole boat and find the window through its centre.
      const {x,y,size}=this.helm,whole=this.whole.copy(near.matrix);
      Object.assign(cam,{left:x-size,right:x+size,top:y+size,bottom:y-size});cam.updateProjectionMatrix();
      update.call(near,light);
      near.matrix.copy(whole);
    })(near.updateMatrices);
    this.whole=new T.Matrix4();this.helm={x:0,y:0,size:1};
    const far=coast.shadow;
    far.autoUpdate=false;far.intensity=0;
    far.mapSize.set(coastSize,coastSize);
    Object.assign(far.camera,{left:-reach,right:reach,top:reach,bottom:-reach,near:1,far:14000});
    far.camera.updateProjectionMatrix();
    far.updateMatrices=(update=>light=>{this._only(this.boat,false);update.call(far,light)})(far.updateMatrices);
    this.texel=2*reach/coastSize;
    far.normalBias=.9*this.texel;far.bias=this.toward*.00004;
    this.bounds=new T.Box3();this.hidden=[];
    this.coastAt=new T.Vector3(Infinity,0,0);this.coastSun=new T.Vector3();
    this.w=this.h=7;
  }
  // The boat is not in the coast map and the coast is not in the boat's.
  _only(boat,wanted){
    this.restore();
    for(const child of this.scene.children){
      if(!child.visible||child.isLight||(child===boat)===wanted)continue;
      this.hidden.push(child);child.visible=false;
    }
  }
  restore(){
    for(const o of this.hidden.splice(0))o.visible=true;
    if(this.layers!==undefined){this.camera.layers.mask=this.layers;this.layers=undefined}
  }
  invalidate(){this.coastAt.x=Infinity}
  // boat: the group that holds hull, gear and crew. helm: eye point in that
  // group while the close cockpit is visible.
  fit({boat,root,direction,helm,camera,frame=0}){
    this.camera=camera;
    const near=this.sun.shadow;
    if(this.boat!==boat||this.root!==root||frame%180===0){
      this.boat=boat;this.root=root;casterBounds(boat,this.bounds);
    }
    // Align the map with the heading unless the sun stands over the bow.
    yAxis.set(0,0,-1).transformDirection(boat.matrixWorld);
    if(Math.abs(yAxis.dot(direction))>.93)yAxis.set(1,0,0).transformDirection(boat.matrixWorld);
    near.camera.up.copy(yAxis);
    xAxis.crossVectors(yAxis,direction).normalize();
    yAxis.crossVectors(direction,xAxis);
    [this.w,this.h]=lightExtent(this.bounds,boat.matrixWorld,xAxis,yAxis);
    const radius=Math.hypot(this.w,this.h);
    this.bounds.getCenter(centre).applyMatrix4(boat.matrixWorld);
    this.sun.target.position.copy(centre);
    this.sun.position.copy(centre).addScaledVector(direction,80);
    this.sun.updateMatrixWorld();this.sun.target.updateMatrixWorld();
    near.camera.near=80-radius-2;near.camera.far=80+radius+45;
    const texel=2*Math.max(this.w,this.h)/2048;
    near.normalBias=T.MathUtils.clamp(1.3*texel,.003,.02);
    near.bias=this.toward*(.6*texel+.0015)/(near.camera.far-near.camera.near);
    if(helm){
      const size=this.helm.size=Math.min(1.55,this.w,this.h);
      eye.fromArray(helm);eye.y-=.45;eye.z-=.35;
      eye.applyMatrix4(boat.matrixWorld).sub(centre);
      // Snap the window to the texels of the boat map.
      const u=Math.round((.5+.5*eye.dot(xAxis)/this.w)*(grid-1))/(grid-1),v=Math.round((.5+.5*eye.dot(yAxis)/this.h)*(grid-1))/(grid-1);
      this.helm.x=(2*u-1)*this.w;this.helm.y=(2*v-1)*this.h;
      near.radius=packWindow(u,v);
      const zoom=v=>Math.round(Math.min(31.9,v)*(grid-1)/32);
      const zx=zoom(this.w/size),zy=zoom(this.h/size);
      near.intensity=flag+zx+grid*zy;
      near._viewportCount=2;
    }else{
      near.radius=1;near.intensity=1;near._viewportCount=1;
    }
  }
  // Values for boatSun(). The map of this frame is drawn inside the main pass,
  // before the sea.
  share(on){
    const near=this.sun.shadow,u=boatShadeUniforms;
    u.boatShade.value.set(near.bias,on?1:0,near.mapSize.x);
    u.boatShadeMap.value=near.map?.texture??null;
    if(!near.map)u.boatShade.value.y=0;
    u.boatShadeMatrix.value=near.matrix;
  }
  // Draw the coast again when the camera or the sun has moved on. Returns
  // true when this frame pays for it.
  fitCoast(camera,direction,casts){
    const {coast}=this,far=coast.shadow;
    if(!casts||direction.y<.01){far.intensity=0;this.invalidate();return false}
    const moved=Math.hypot(camera.position.x-this.coastAt.x,camera.position.z-this.coastAt.z);
    if(moved<.16*this.reach&&this.coastSun.dot(direction)>.99996)return false;
    this.coastAt.copy(camera.position);this.coastSun.copy(direction);
    far.camera.up.set(0,1,0);
    xAxis.set(0,1,0).cross(direction).normalize();
    yAxis.crossVectors(direction,xAxis);
    // Whole texels, so that a refresh does not shift any edge.
    centre.set(camera.position.x,0,camera.position.z);
    const snap=v=>Math.round(v/this.texel)*this.texel;
    const x=snap(centre.dot(xAxis)),y=snap(centre.dot(yAxis)),z=centre.dot(direction);
    centre.set(0,0,0).addScaledVector(xAxis,x).addScaledVector(yAxis,y).addScaledVector(direction,z);
    coast.target.position.copy(centre);
    coast.position.copy(centre).addScaledVector(direction,11000);
    coast.updateMatrixWorld();coast.target.updateMatrixWorld();
    far.intensity=1;far.needsUpdate=true;
    return true;
  }
  dispose(){
    this.restore();
    this.scene.remove(this.coast,this.coast.target);
    this.coast.shadow.dispose();
  }
}
