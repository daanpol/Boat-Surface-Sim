// Puts the packages of a place into one store: material names become layers,
// signs get a place in one picture, thin lines are collected for the wire pass.
import * as T from 'three';
import {decodeKit} from './kit-file.js';
import {layerOf} from './surfaces.js';
import {flags,special} from './codes.js';

const linear=hex=>new T.Color(hex);
const SIGNS=2048;

// ---- printed signs ----------------------------------------------------------------

// Everything that carries text: channel marks, names on transoms, banners. One canvas.
export class Signs{
  constructor(){this.items=[];this.known=new Map();this.x=this.y=this.row=0}
  // Returns the rectangle [u0,v0,u1,v1]. look: {text, colour, back, font, w, h} in pixels, or {draw(pen,w,h)}.
  rect(key,look={}){
    if(this.known.has(key))return this.known.get(key);
    const w=Math.min(SIGNS,look.w??256),h=look.h??64;
    if(this.x+w>SIGNS){this.x=0;this.y+=this.row;this.row=0}
    if(this.y+h>SIGNS){console.warn('Structures: no room for the sign '+key);return [0,0,.001,.001]}
    const item={...look,key,x:this.x,y:this.y,w,h};
    this.x+=w;this.row=Math.max(this.row,h);
    this.items.push(item);
    // One pixel of margin on each side.
    const r=[(item.x+1)/SIGNS,1-(item.y+h-1)/SIGNS,(item.x+w-1)/SIGNS,1-(item.y+1)/SIGNS];
    this.known.set(key,r);
    return r;
  }
  texture(){
    if(typeof document==='undefined')return null;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=SIGNS;
    const pen=canvas.getContext('2d');
    pen.fillStyle='#fff';pen.fillRect(0,0,SIGNS,SIGNS);
    for(const {x,y,w,h,text='',colour='#111',back='#fff',font='800 {h}px Inter, Arial, sans-serif',draw} of this.items){
      pen.save();
      pen.beginPath();pen.rect(x,y,w,h);pen.clip();pen.translate(x,y);
      if(back===null)pen.clearRect(0,0,w,h);else{pen.fillStyle=back;pen.fillRect(0,0,w,h)}
      if(draw)draw(pen,w,h);
      else if(text){
        pen.fillStyle=colour;pen.textAlign='center';pen.textBaseline='middle';
        let size=h*.74;
        pen.font=font.replace('{h}',size.toFixed(0));
        const width=pen.measureText(text).width;
        if(width>w*.92){size*=w*.92/width;pen.font=font.replace('{h}',size.toFixed(0))}
        pen.fillText(text,w/2,h*.53);
      }
      pen.restore();
    }
    const t=new T.CanvasTexture(canvas);
    t.name='Signs';t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;
    return t;
  }
}

// ---- packages ------------------------------------------------------------------------

function surfaceOf({name,color,roughness,metalness}){
  const words=name.split('_'),surface=words[0];
  const layer=special[surface]??layerOf[surface];
  if(layer===undefined)throw Error('Unknown surface '+name);
  let bits=0;
  for(const word of words.slice(1))bits|=flags[word]??0;
  let glow=color;
  // Lamps are pale by day and take their colour at night.
  if(surface==='light')glow=color;
  return {name,layer,color:glow,rough:Math.round(roughness*255),metal:Math.round(metalness*255),bits,
    key:surface==='decal'?words.slice(1).join('_'):null};
}

// Append a decoded package. Parts keep their names.
export function addPackage(store,kit,signs){
  const materials=kit.materials.map(surfaceOf),base=store.vertices,n=kit.vertexCount;
  store.room(n,kit.index.length);
  store.position.set(kit.position,3*base);store.normal.set(kit.normal,2*base);store.uv.set(kit.uv,2*base);
  const used=new Uint8Array(materials.length);
  for(const part of kit.parts){
    used.fill(0);
    const afloat=!!part.extras.float;
    for(const {first,vertices} of part.levels)for(let i=first;i<first+vertices;i++){
      const m=materials[kit.material[i]],o=4*(base+i);
      used[kit.material[i]]=1;
      for(let k=0;k<3;k++){
        const c=kit.colour[4*i+k]/255;
        store.tone[o+k]=Math.min(255,Math.round(255*Math.sqrt(c*c*m.color[k])));
      }
      store.tone[o+3]=kit.colour[4*i+3];
      store.kind[o]=m.layer;store.kind[o+1]=m.rough;store.kind[o+2]=m.bits|(afloat?flags.dry:0);store.kind[o+3]=m.metal;
      if(m.key!==null){
        const [u0,v0,u1,v1]=signs.rect(m.key,part.extras.decals?.[m.key]??{text:m.key.replaceAll('_',' ').toUpperCase()});
        store.uv[2*(base+i)]=u0+(u1-u0)*kit.uv[2*i];store.uv[2*(base+i)+1]=v0+(v1-v0)*kit.uv[2*i+1];
      }
    }
    // Bars, mesh and loose letters need the cut-out pass.
    const holes=materials.some((m,i)=>used[i]&&(m.layer===layerOf.grid||m.key!==null&&part.extras.decals?.[m.key]?.back===null));
    const added=store.part(part.name,part.levels.map(l=>({start:store.indices+l.start,count:l.count})),
      {centre:part.origin,radius:part.radius,extras:part.extras,holes});
    added.tints=Array.isArray(part.extras.tints)?part.extras.tints.map(h=>linear(h).toArray()):null;
    // People: one list per slot, packed as whole numbers for the shader.
    if(part.extras.tints&&!added.tints)added.slots=[1,2,3,4].map(s=>(part.extras.tints[s]??['#ffffff']).map(packPaint));
  }
  for(let i=0;i<kit.index.length;i++)store.index[store.indices+i]=kit.index[i]+base;
  store.vertices+=n;store.indices+=kit.index.length;
}

// The same part in other colours, for example a repaired span with fresh asphalt.
// paints: {material name: '#rrggbb'}. Costs memory on the card, nothing in the file.
export function addVariant(store,kit,from,name,paints){
  const source=kit.parts.find(p=>p.name===from),old=store.byName.get(from);
  if(!source||!old)return null;
  const {first}=source.levels[0],shift=store.vertices-first;
  const all=source.levels.reduce((n,l)=>Math.max(n,l.first+l.vertices),0)-first;
  const materials=kit.materials.map(surfaceOf),fresh=kit.materials.map(m=>paints[m.name]?linear(paints[m.name]).toArray():null);
  store.room(all,source.levels.reduce((n,l)=>n+l.count,0));
  for(let i=first;i<first+all;i++){
    const j=i+shift,m=materials[kit.material[i]],c=fresh[kit.material[i]]??m.color;
    store.position.set(kit.position.subarray(3*i,3*i+3),3*j);store.normal.set(kit.normal.subarray(2*i,2*i+2),2*j);store.uv.set(kit.uv.subarray(2*i,2*i+2),2*j);
    for(let k=0;k<3;k++){const t=kit.colour[4*i+k]/255;store.tone[4*j+k]=Math.min(255,Math.round(255*Math.sqrt(t*t*c[k])))}
    store.tone[4*j+3]=kit.colour[4*i+3];
    store.kind.set([m.layer,m.rough,m.bits,m.metal],4*j);
  }
  const levels=source.levels.map(l=>{
    const start=store.indices;
    for(let i=0;i<l.count;i++)store.index[store.indices++]=kit.index[l.start+i]+shift;
    return {start,count:l.count};
  });
  store.vertices+=all;
  const part=store.part(name,levels,{centre:old.centre,radius:old.radius,extras:old.extras,holes:old.holes});
  part.tints=old.tints;part.slots=old.slots;
  return part;
}

// Square root coded linear colour in one float.
export function packPaint(hex){
  const c=linear(hex),q=v=>Math.round(255*Math.sqrt(Math.min(1,v)));
  return q(c.r)*65536+q(c.g)*256+q(c.b);
}

export async function readPackage(bytes){return decodeKit(bytes)}
