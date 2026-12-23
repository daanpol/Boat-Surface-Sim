import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,BufferAttribute,Group,Mesh,MeshPhysicalMaterial,OrthographicCamera,PerspectiveCamera,PlaneGeometry} from 'three';
import {levelFor,nearHelm,pixelsPerMetre} from '../src/hifi/lod.js';
import {countTriangles,describe,instantiate,mergeLevels} from '../src/hifi/parts.js';
import {orientPane} from '../src/hifi/glass.js';
import {finishOf,surfaces} from '../src/hifi/surfaces.js';
import {layerIndex} from '../src/hifi/detail-maps.js';
import {MaterialKit} from '../src/hifi/material-kit.js';
import {stockDrives,stockModel} from '../src/hifi/drives.js';
import {designs,makeDesign} from '../src/fleet.js';

test('Finishes follow from the material name, labels and Blender suffixes do not matter',()=>{
  assert.equal(finishOf('paint_metallic_deck.003').look.layer,'flake');
  assert.deepEqual(finishOf('leather_vinyl_blue').variant,['vinyl']);
  assert.equal(finishOf('light_green').look.colour,'green');
  assert.equal(finishOf('Something').id,'plastic');assert.equal(finishOf('constructor').known,false);
  for(const [id,{values,variants}] of Object.entries(surfaces))for(const look of [values,...Object.values(variants)])
    if(look.layer)assert.ok(layerIndex(look.layer)>=0,id);
});

test('A level is as coarse as a pixel allows and does not flicker at the border',()=>{
  assert.equal(levelFor(2000),0);assert.equal(levelFor(100),1);assert.equal(levelFor(10),2);
  let changes=0,level=0;
  for(let i=0;i<400;i++){const next=levelFor(212+18*Math.sin(i*.7),level);if(next!==level)changes++;level=next}
  assert.ok(changes<=1,'changes '+changes);
  const camera=new PerspectiveCamera(90,1);
  assert.ok(Math.abs(pixelsPerMetre(1000,camera,5)-100)<1e-6);
  const flat=new OrthographicCamera(-1,1,1,-1);
  assert.ok(Math.abs(pixelsPerMetre(1000,flat,99)-500)<1e-6);
  assert.equal(nearHelm(3,false),false);assert.equal(nearHelm(3,true),true);assert.equal(nearHelm(1,false),true);
});

const steel=Object.assign(new MeshPhysicalMaterial(),{name:'alloy_cast'}),paint=Object.assign(new MeshPhysicalMaterial(),{name:'paint'});
const part=(name,material,geometry=new BoxGeometry())=>{const m=new Mesh(geometry,material);m.userData.name=name;return m};
function model(){
  const root=new Group(),hull=new BoxGeometry(2,2,2,4,4,4),far=hull.clone();
  far.attributes=hull.attributes;far.setIndex(Array.from(hull.index.array.slice(0,36)));
  root.add(part('hull',paint,hull),part('hull_LOD1',paint,far),part('deckware',paint),part('cleat',steel));
  root.children[3].position.set(5,0,0);
  const wheel=part('Steering',steel);wheel.position.set(0,1,2);
  const grip=new Group();grip.userData.name='grip_L';wheel.add(grip);
  root.add(wheel);
  return root;
}
test('Parts of one material melt into one mesh, levels share vertices, pivots stay',()=>{
  const tree=describe(model());
  assert.deepEqual(tree.meshes.map(m=>m.name).sort(),['alloy_cast','paint']);
  const body=tree.meshes.find(m=>m.name==='paint');
  // 192 + 12 triangles near, 12 + 12 in the first level.
  assert.deepEqual(body.levels.map(l=>l.count/3),[204,24,24]);
  assert.equal(body.levels[1].start,612);
  assert.equal(body.geometry.attributes.position.count,150+24,'the level reuses the vertices of the hull');
  const cleat=tree.meshes.find(m=>m.name==='alloy_cast').geometry;
  assert.ok(cleat.boundingBox.min.x>4,'a placed part is baked into the batch');
  assert.equal(countTriangles(tree),204+12+12);
  const nodes=new Map(),root=instantiate(tree,()=>new MeshPhysicalMaterial(),nodes);
  assert.equal(nodes.get('Steering')[0].position.z,2);
  assert.equal(nodes.get('grip_L')[0].parent,nodes.get('Steering')[0]);
  assert.equal(root.children.filter(c=>c.isMesh).length,2);
});
test('Shared buffers are freed with the last boat',()=>{
  const tree=describe(model()),geometry=tree.meshes[0].geometry,make=()=>new MeshPhysicalMaterial();
  let freed=0;geometry.addEventListener('dispose',()=>freed++);
  const a=instantiate(tree,make),b=instantiate(tree,make);
  const drop=root=>new Set(root.children.filter(c=>c.isMesh).map(m=>m.geometry)).forEach(g=>g.dispose());
  drop(a);assert.equal(freed,0);
  drop(b);assert.equal(freed,1);
  instantiate(tree,make);drop(instantiate(tree,make));assert.equal(freed,1);
});
test('Missing streams are filled with neutral values and packed UVs are restored',()=>{
  const plain=new BoxGeometry(),tinted=new BoxGeometry();
  tinted.setAttribute('color',new BufferAttribute(new Uint8Array(24*4).fill(51),4,true));
  const {geometry}=mergeLevels([{geometries:[tinted,null,null],uv0:[10,0,2,1]},{geometries:[plain,null,null]}]);
  assert.equal(geometry.attributes.color.getW(0),.2);assert.equal(geometry.attributes.color.getW(30),1);
  assert.equal(geometry.attributes.uv.getX(0),10+2*tinted.attributes.uv.getX(0));
});
test('V of a pane rises with its height, whatever the exporter did',()=>{
  const pane=new PlaneGeometry(1,1),flipped=new PlaneGeometry(1,1);
  for(let i=0;i<4;i++)flipped.attributes.uv.setY(i,1-flipped.attributes.uv.getY(i));
  for(const g of [pane,flipped]){orientPane(g);assert.ok(g.attributes.uv.getY(0)>g.attributes.uv.getY(3))}
});

test('A kit shares materials by name, gives every lamp and screen its own, and hides the proxy',()=>{
  const kit=new MaterialKit('cat'),geometry=new BoxGeometry(),node={name:'hull',userData:{}};
  const make=(name,n=node)=>kit.make({name,material:paint,geometry},n);
  assert.equal(make('paint_metallic'),make('paint_metallic'));
  assert.equal(make('proxy').visible,false);
  assert.notEqual(make('light_red',{name:'lamp_oil',userData:{}}),make('light_red',{name:'lamp_fuel',userData:{}}));
  assert.deepEqual(kit.lamps.map(l=>l.signal),['oil','fuel']);
  make('screen',{name:'screen_evc_S',userData:{page:'evc',px:[320,240]}});
  assert.equal(kit.screens[0].side,1);assert.equal(kit.screens[0].page,'evc');
  const glass=make('glass_smoke');
  assert.ok(glass.transparent&&!glass.depthWrite&&glass.opacity>=.5);
  assert.ok(make('plastic_label_clear').polygonOffset);
});

test('Every stock drive of the fleet has a model name, and an edited one falls back',()=>{
  for(const [id] of designs){
    const {boat,items}=makeDesign(id),[stock]=stockDrives[id];
    for(const item of items)assert.ok(item.type===stock.type&&item.hp===stock.hp,id);
    assert.equal(stockModel({...items[0],hp:items[0].hp+1},boat),null);
  }
});
