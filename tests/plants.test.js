import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {inflateSync} from 'node:zlib';
import {readPlant,Sink,atlasOf,expand,hasNear} from '../src/world/plant-mesh.js';
import {chooseVariants,surroundings,arrange,reach,LEVELS} from '../src/world/plant-layout.js';

const head=JSON.parse(await fs.readFile('assets/plants/plants.json','utf8'));
const maps=JSON.parse(await fs.readFile('assets/plants/maps.json','utf8'));
const raw=new Uint8Array(inflateSync(await fs.readFile('assets/plants/plants.bin')));
const atlas=atlasOf(head,maps.leaf),barks=head.barks.map(n=>maps.bark[n]);

function build(name,variant,level){
  const plant=readPlant(raw,head.species[name].variants[variant]),leaf=new Sink(64,64),bark=new Sink(64,64);
  expand(plant,level,leaf,bark,atlas,barks);
  return {plant,leaf:leaf.trim(),bark:bark.trim()};
}
const triangles=m=>(m.leaf.indices+m.bark.indices)/3;

test('every plant of the kit unpacks to sound triangles at every level',()=>{
  for(const [name,info] of Object.entries(head.species))info.variants.forEach((entry,v)=>{
    const near=hasNear(readPlant(raw,entry));
    for(let level=near?0:1;level<LEVELS;level++){
      const m=build(name,v,level),where=name+' '+v+' level '+level;
      assert.ok(triangles(m)>0,where+' is empty');
      for(const part of [m.leaf,m.bark]){
        assert.ok(part.index.every(i=>i<part.vertices),where+' points outside its vertices');
        assert.ok(part.position.every(Number.isFinite),where+' has a broken position');
      }
      let top=0,wide=0;
      for(const part of [m.leaf,m.bark])for(let i=0;i<part.vertices;i++){
        top=Math.max(top,part.position[3*i+1]);wide=Math.max(wide,Math.hypot(part.position[3*i],part.position[3*i+2]));
      }
      assert.ok(top<entry.height*1.3+.4&&top>entry.height*.65-.1,`${where} is ${top} m high, the kit says ${entry.height}`);
      assert.ok(wide<entry.radius*1.45+.6,`${where} is ${wide} m wide, the kit says ${entry.radius}`);
    }
  });
});

test('the levels stay inside their triangle budgets',()=>{
  for(const [name,info] of Object.entries(head.species))info.variants.forEach((entry,v)=>{
    if(hasNear(readPlant(raw,entry)))assert.ok(triangles(build(name,v,0))<=16000,name+' near '+triangles(build(name,v,0)));
    assert.ok(triangles(build(name,v,1))<=5200,name+' middle '+triangles(build(name,v,1)));
    assert.ok(triangles(build(name,v,2))<=1800,name+' far '+triangles(build(name,v,2)));
  });
});

test('the whole kit fits in its share of the page',async()=>{
  let bytes=0;
  for(const f of await fs.readdir('assets/plants'))bytes+=(await fs.stat('assets/plants/'+f)).size;
  assert.ok(bytes<6*2**20,bytes+' bytes');
});

test('leaves on top of a crown see the sun, those inside do not',()=>{
  const {leaf}=build('oak',0,1),sun=[];
  for(let i=0;i<leaf.vertices;i++)sun.push(leaf.open[4*i]/127+leaf.open[4*i+2]/100);
  sun.sort((a,b)=>a-b);
  const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,q=sun.length>>2;
  assert.ok(mean(sun.slice(-q))>.6,'brightest quarter '+mean(sun.slice(-q)));
  assert.ok(mean(sun.slice(0,q))<.25,'darkest quarter '+mean(sun.slice(0,q)));
});

test('a hollow end shows its inside: the lid of a stump faces up',()=>{
  const {bark}=build('cypress_stump',1,1),entry=head.species.cypress_stump.variants[1];
  let up=0;
  for(let i=0;i<bark.vertices;i++)if(bark.position[3*i+1]>.97*entry.height)up=Math.max(up,bark.normal[4*i+1]/127);
  assert.ok(up>.9,'steepest normal on top '+up);
});

test('the kit tells how thick a stem is at the waterline',()=>{
  for(const name of ['bald_cypress','cypress_stump','cypress_snag','live_oak'])for(const e of head.species[name].variants)
    assert.ok(e.trunk>.2&&e.trunk<1.6,name+' '+e.trunk);
});

test('a log is chosen and scaled by its length',()=>{
  const kit=kitOf(['cypress_log']),p=chooseVariants(kit,{species:['cypress_log'],kind:Uint8Array.of(0),data:Float32Array.of(0,-1,0,8.6,0,.5)});
  assert.ok(Math.abs(p.scale[0]*kit.variants[p.variant[0]].size-8.6)<1e-3);
  assert.ok(p.height[0]<2,'lies flat, not '+p.height[0]);
});

test('trees that stand in water reach below it',()=>{
  for(const name of ['red_mangrove','bald_cypress']){
    const {bark}=build(name,0,2);
    let low=0;
    for(let i=0;i<bark.vertices;i++)low=Math.min(low,bark.position[3*i+1]);
    assert.ok(low<-1.5,name+' ends at '+low);
  }
});

// A stand-in for the loaded kit: the layout needs sizes only.
function kitOf(names){
  const kit={species:new Map(),variants:[]};
  for(const name of names){
    const info=head.species[name],variants=info.variants.map(e=>{
      const v={id:kit.variants.length,name,height:e.height,size:e.length??e.height,crown:e.radius,base:e.height*info.base,near:hasNear(readPlant(raw,e))};
      kit.variants.push(v);return v;
    });
    kit.species.set(name,{...info,variants});
  }
  return kit;
}
function wood(n,side,species=['oak','bigleaf_maple','bank_shrub']){
  const data=new Float32Array(6*n),kind=new Uint8Array(n);
  let s=7;const rand=()=>(s=Math.imul(s,1664525)+1013904223>>>0)/2**32;
  for(let i=0;i<n;i++){
    kind[i]=i%species.length;
    data.set([rand()*side-side/2,0,rand()*side-side/2,kind[i]===2?3:12+8*rand(),rand()*6.28,rand()],6*i);
  }
  return {species,data,kind};
}

test('plants keep their place and get the height that was asked for',()=>{
  const list=wood(500,300),kit=kitOf(list.species),p=chooseVariants(kit,list);
  for(let i=0;i<p.count;i++){
    assert.equal(p.x[i],list.data[6*i]);
    assert.ok(Math.abs(p.height[i]-list.data[6*i+3])<.02*list.data[6*i+3]);
    assert.equal(kit.variants[p.variant[i]].name,list.species[list.kind[i]]);
  }
  assert.throws(()=>chooseVariants(kitOf(['oak']),list),/not in the loaded kit/);
});

test('plants in deep water are lifted to the waterline, dry ones are not',()=>{
  const kit=kitOf(['red_mangrove','oak']);
  const p=chooseVariants(kit,{species:['red_mangrove','oak'],kind:Uint8Array.of(0,1),data:Float32Array.of(0,-.9,0,5,0,.5, 9,-.2,0,12,0,.5)});
  assert.equal(p.y[0],0);
  assert.ok(p.y[1]<0);
});

const side=(v,x,z)=>((v%256)/255)+((Math.floor(v/256)%256)/127.5-1)*x+(Math.floor(v/65536)/127.5-1)*z;
test('a tree at the edge of a wood gets its light from the open side',()=>{
  const n=400,data=new Float32Array(6*n),kind=new Uint8Array(n);
  for(let i=0;i<n;i++)data.set([(i%20)*6,0,Math.floor(i/20)*6,14,0,.5],6*i);
  const p=surroundings(chooseVariants(kitOf(['oak']),{species:['oak'],data,kind}));
  const edge=p.stand[10*20],middle=p.stand[10*20+10];          // x = 0 and x = 60
  assert.ok(side(edge,-1,0)>.65,'towards the water '+side(edge,-1,0));
  assert.ok(side(edge,1,0)<.35,'towards the wood '+side(edge,1,0));
  assert.ok(side(middle,1,0)<.3&&side(middle,-1,0)<.3);
  assert.ok(p.canopy[10*20+10]>9);
});

test('shrubs under palms keep their light, under oaks they do not',()=>{
  const under=name=>{
    const kit=kitOf([name,'tropic_shrub']),data=[],kind=[];
    for(let a=0;a<6;a++){data.push(5*Math.cos(a),0,5*Math.sin(a),13,0,.5);kind.push(0)}
    data.push(0,0,0,2.4,0,.5);kind.push(1);
    const p=surroundings(chooseVariants(kit,{species:[name,'tropic_shrub'],data:Float32Array.from(data),kind:Uint8Array.from(kind)}));
    return side(p.stand[6],1,0);
  };
  assert.ok(under('coconut_palm')>.6,'palms '+under('coconut_palm'));
  assert.ok(under('oak')<.45,'oaks '+under('oak'));
});

test('a lone tree is open all round',()=>{
  const p=surroundings(chooseVariants(kitOf(['oak']),{species:['oak'],data:Float32Array.of(0,0,0,14,0,.5),kind:Uint8Array.of(0)}));
  assert.ok(side(p.stand[0],1,0)>.98);
  assert.equal(p.canopy[0],0);
});

const all=()=>true;
test('every plant is drawn at every distance, and only by the levels that meet there',()=>{
  const list=wood(6000,1400),kit=kitOf(list.species),f=arrange(surroundings(chooseVariants(kit,list)));
  assert.equal(f.count,6000);
  const eye={x:-120,y:6,z:40},near=v=>kit.variants[v].near,ids=new Uint32Array(1<<16);
  f.select(eye,1,near,all,all);
  const seen=new Map();
  let used=0;
  for(let b=0;b<f.buckets;b++){
    const from=used,level=b%LEVELS;
    used=f.fill(b,ids,used,eye,1,near((b-level)/LEVELS));
    for(let i=from;i<used;i++)seen.set(ids[i],(seen.get(ids[i])??[]).concat(level));
  }
  const far=new Uint8Array(f.count);
  for(let i=0;i<f.far.n;i++)far.fill(1,f.far.first[i],f.far.first[i]+f.far.count[i]);
  for(let i=0;i<f.count;i++){
    const o=8*i,d=Math.hypot(f.packed[o]-eye.x,f.packed[o+1]-eye.y,f.packed[o+2]-eye.z),r=reach(f.height[i]),levels=seen.get(i)??[];
    if(d<.87*r[2])assert.ok(levels.length>0,'nothing drawn at '+d);
    if(d>.9*r[2])assert.ok(far[i],'no picture at '+d);
    if(d>r[2]+.01)assert.equal(levels.length,0,'model drawn at '+d);
    assert.ok(levels.length<=2);
  }
});

test('nothing outside the view is selected and blocks are joined',()=>{
  const list=wood(20000,3000),kit=kitOf(list.species),f=arrange(surroundings(chooseVariants(kit,list)));
  const eye={x:0,y:5,z:0};
  f.select(eye,1,()=>false,x=>x>200,()=>false);
  for(let i=0;i<f.far.n;i++)assert.ok(f.packed[8*f.far.first[i]]>0);
  f.select(eye,1,()=>false,all,()=>false);
  assert.ok(f.far.n<f.blocks.length/2,f.far.n+' ranges for '+f.blocks.length+' blocks');
  let drawn=0;for(let i=0;i<f.far.n;i++)drawn+=f.far.count[i];
  assert.ok(drawn<=f.count);
});

// Other work on the PC stretches every time, so compare with a smaller coast of
// the same density. An accidental search over all pairs would take 16 times as long.
test('preparing a coast takes time in proportion to its plants',()=>{
  const time=(n,side)=>{
    const list=wood(n,side),kit=kitOf(list.species);
    let best=Infinity;
    for(let k=0;k<3;k++){const t=performance.now();arrange(surroundings(chooseVariants(kit,list)));best=Math.min(best,performance.now()-t)}
    return best;
  };
  time(5000,950);
  const small=time(25000,2121),large=time(100000,4243);
  assert.ok(large<9*small,small.toFixed(0)+' ms for 25,000, '+large.toFixed(0)+' ms for 100,000');
});

test('the plants of a frame on a coast with 200,000 are found quickly',()=>{
  const list=wood(200000,6000),kit=kitOf(list.species),f=arrange(surroundings(chooseVariants(kit,list))),ids=new Uint32Array(1<<16);
  const eye={x:0,y:5,z:0},near=v=>kit.variants[v].near;
  let best=Infinity;
  for(let k=0;k<40;k++){
    const a=performance.now();
    eye.x+=3;
    f.select(eye,1,near,all,all);
    let used=0;
    for(let b=0;b<f.buckets;b++)used=f.fill(b,ids,used,eye,1,false);
    best=Math.min(best,performance.now()-a);
  }
  assert.ok(best<3,best+' ms');
});
