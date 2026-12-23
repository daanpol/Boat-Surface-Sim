import * as T from 'three';

// Height of the visible sea around the boat, seen from above. It is drawn
// through the vertex shader of the water itself, so spray meets exactly the
// surface on the screen, whatever method moves the waves.
const cells=184,span=184,size=384;

// Attribute layout of the water mesh: x, filter pitch, z. A pitch below the
// spacing keeps the height of short chop, only its phase between vertices goes.
function grid(){
  const n=cells+1,position=new Float32Array(3*n*n),index=new Uint32Array(6*cells*cells);
  for(let z=0,i=0;z<n;z++)for(let x=0;x<n;x++){
    position[i++]=(x/cells-.5)*span;position[i++]=.3;position[i++]=(z/cells-.5)*span;
  }
  for(let z=0,k=0;z<cells;z++)for(let x=0;x<cells;x++){
    const v=z*n+x;
    index[k++]=v;index[k++]=v+n;index[k++]=v+1;index[k++]=v+1;index[k++]=v+n;index[k++]=v+n+1;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(position,3));
  g.setIndex(new T.BufferAttribute(index,1));
  return g;
}

export class SeaMap{
  constructor(){
    const target=this.target=new T.WebGLRenderTarget(size,size,{type:T.HalfFloatType,format:T.RGBAFormat,
      minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,generateMipmaps:false});
    target.texture.name='Sea height for spray';
    this.uniforms={seaMap:{value:target.texture},seaRect:{value:new T.Vector3(0,0,1/span)}};
    this.camera=new T.OrthographicCamera(-span/2,span/2,span/2,-span/2,1,400);
    this.camera.up.set(0,0,-1);
  }

  _mesh(water){
    const {vertexShader,uniforms}=water.material;
    if(this.mesh&&this.source===vertexShader)return this.mesh;
    this.source=vertexShader;
    this.mesh?.material.dispose();
    const geometry=this.mesh?.geometry??grid();
    const material=new T.ShaderMaterial({name:'Sea height for spray',vertexShader,uniforms,
      fragmentShader:'varying vec3 world;void main(){gl_FragColor=vec4(world.y,0.,0.,1.);}',
      side:T.DoubleSide,depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending});
    this.mesh=new T.Mesh(geometry,material);
    this.mesh.frustumCulled=false;
    return this.mesh;
  }

  // x, z is the middle of the plume, astern of the boat. known: the water has
  // been drawn since the trial began. Before that its maps still hold the waves
  // of the last trial, and spray falls on the mean level.
  update(renderer,sea,x,z,known=true){
    const mesh=this._mesh(sea.water),step=span/size;
    x=Math.round(x/step)*step;z=Math.round(z/step)*step;
    this.uniforms.seaRect.value.set(x,z,1/span);
    mesh.position.set(x,0,z);
    this.camera.position.set(x,200,z);this.camera.lookAt(x,0,z);
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    if(known)renderer.render(mesh,this.camera);
    else{
      const colour=renderer.getClearColor(this.colour??=new T.Color()),alpha=renderer.getClearAlpha();
      renderer.setClearColor(0,0);renderer.clear(true,false,false);renderer.setClearColor(colour,alpha);
    }
    renderer.setRenderTarget(previous);
  }

  dispose(){
    this.target.dispose();
    this.mesh?.geometry.dispose();this.mesh?.material.dispose();
  }
}
