import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {meshTile,heightIn} from '../src/world/mesher.js';
import {openPack,decodeHeights} from '../src/world/pack.js';
import {openChart} from '../src/world/chart.js';
import {growWoods,joinPlants} from '../src/world/woods.js';
import {hasAsset,assetBytes,assetJSON} from '../src/assets.js';

const n=257,size=256;
const hills=Float32Array.from({length:n*n},(_,k)=>{
  const x=k%n,z=Math.floor(k/n);
  return 3*Math.sin(x*.031)*Math.cos(z*.023)+.4*Math.sin(x*.2+z*.13)-.6;
});

// Largest vertical distance between the triangles and the samples.
function worst({position,index},h){
  let error=0;
  for(let t=0;t<index.length;t+=3){
    const [a,b,c]=[0,1,2].map(i=>position.subarray(3*index[t+i],3*index[t+i]+3));
    const area=(b[0]-a[0])*(c[2]-a[2])-(c[0]-a[0])*(b[2]-a[2]);
    if(Math.abs(area)<1e-6)continue;
    assert.ok(area<0,'every ground triangle faces up');
    const x0=Math.min(a[0],b[0],c[0]),x1=Math.max(a[0],b[0],c[0]),z0=Math.min(a[2],b[2],c[2]),z1=Math.max(a[2],b[2],c[2]);
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
      const u=((b[0]-x)*(c[2]-z)-(c[0]-x)*(b[2]-z))/area,v=((c[0]-x)*(a[2]-z)-(a[0]-x)*(c[2]-z))/area,w=1-u-v;
      if(u<-1e-6||v<-1e-6||w<-1e-6)continue;
      error=Math.max(error,Math.abs(u*a[1]+v*b[1]+w*c[1]-h[z*n+x]));
    }
  }
  return error;
}

test('A tile stays within its tolerance and spends triangles only where the ground bends',()=>{
  const fine=meshTile(hills,{n,size,error:.05,floor:-99}),coarse=meshTile(hills,{n,size,error:.5,floor:-99});
  // The refinement compares middles only, so a point between can miss by up to
  // twice the tolerance (and more under water, where the tolerance is relaxed).
  assert.ok(worst(fine,hills)<.05*2/.6,'fine '+worst(fine,hills));
  assert.ok(worst(coarse,hills)<.5*2/.6,'coarse '+worst(coarse,hills));
  assert.ok(coarse.index.length*4<fine.index.length);
  const flat=meshTile(new Float32Array(n*n).fill(1),{n,size,error:.05});
  assert.equal(flat.index.length/3,2+2*4,'two triangles and four skirts');
});

test('Ground far below the surface is not drawn, and the waterline is finer than the rest',()=>{
  const slope=Float32Array.from({length:n*n},(_,k)=>(k%n-128)*.1+.02*Math.sin(k*.7));
  const {position,index}=meshTile(slope,{n,size,error:.05,floor:-3,skirt:0});
  let shore=0,inland=0;
  for(let i=0;i<index.length;i+=3){
    const y=[0,1,2].map(k=>position[3*index[i+k]+1]);
    assert.ok(Math.max(...y)>=-3);
    if(Math.max(...y.map(Math.abs))<.5)shore++;
    if(Math.min(...y)>6&&Math.max(...y)<7)inland++;
  }
  assert.ok(shore>2*inland);
});

test('Heights survive the container within half a step',async()=>{
  // The same steps as tools/geo/lib/pack.py, for a small grid.
  const m=9,step=5,want=Array.from({length:m*m},(_,k)=>Math.round(100*(Math.sin(k%m*.7)+Math.floor(k/m)*.31-1)));
  const got=new Int32Array(m*m),k=[];
  const put=(i,p)=>{const r=Math.floor((want[i]-p)/step+.5);k.push(r);got[i]=p+r*step};
  for(let r=0;r<m;r+=8)for(let c=0;c<m;c+=8)put(r*m+c,0);
  for(let s=4;s;s>>=1)for(const [r0,c0] of [[s,s],[0,s],[s,0]])
    for(let r=r0;r<m;r+=2*s)for(let c=c0;c<m;c+=2*s){
      const up=Math.abs(r-s),left=Math.abs(c-s),down=r+s<m?r+s:up,right=c+s<m?c+s:left;
      const sum=r0===c0?got[up*m+left]+got[up*m+right]+got[down*m+left]+got[down*m+right]:
        got[up*m+c]+got[down*m+c]+got[r*m+left]+got[r*m+right];
      put(r*m+c,sum+2>>2);
    }
  const zig=k.map(v=>v<0?-2*v-1:2*v),planes=Uint8Array.from([...zig.map(v=>v&255),...zig.map(v=>v>>8)]);
  const section=gzipSync(planes),head=Buffer.from(JSON.stringify({sections:{a:{at:0,size:section.length}}}).padEnd(56));
  const file=Buffer.concat([Buffer.from('KWP1'),Buffer.from(Uint32Array.of(head.length).buffer),head,section]);
  const back=decodeHeights(await openPack(new Uint8Array(file)).read('a'),{n:m,step});
  back.forEach((v,i)=>assert.ok(Math.abs(v*100-want[i])<=step/2+1e-3));
});

test('The depth table blends its classes and continues beyond its edge',()=>{
  const chart=openChart({grid:{x:0,z:0,cell:10,cols:3,rows:2},depth:'a2cg3'});
  assert.equal(chart.depth(5,5),-1);
  assert.equal(chart.depth(25,5),.75);
  assert.equal(chart.depth(20,5),(-1+.75)/2);
  assert.equal(chart.depth(500,500),2.75);
});

test('The Keys files are complete and agree with their description',async t=>{
  const world=await assetJSON('world/keys/world.json').catch(()=>null);
  if(!world)return t.skip('not built');
  const pack=openPack(await assetBytes('world/keys/height.bin')),{n:count,list}=world.tiles;
  for(const [i,[x,z,edge,,step]] of list.entries()){
    assert.ok(Number.isInteger(Math.log2(edge/64)),'tile sizes are powers of two');
    if(i%9)continue;
    const h=decodeHeights(await pack.read('t'+i),{n:count,step});
    assert.ok(h.every(v=>v>-60&&v<60),`tile ${i} at ${x}, ${z}`);
  }
  // Two tiles share an edge: the same ground must come out on both sides.
  const [a,b]=[0,1].map(i=>list[i]);
  assert.equal(a[0]+a[2],b[0]);
  const [ha,hb]=await Promise.all([0,1].map(async i=>decodeHeights(await pack.read('t'+i),{n:count,step:list[i][4]})));
  for(let j=0;j<count;j+=16)assert.ok(Math.abs(ha[j*count+count-1]-hb[j*count])<=(a[4]+b[4])/200+1e-3);
  assert.ok(heightIn(ha,count,.9,.9)>0,'Pigeon Key is dry');
});

test('Every open gate has a mark on each side, a bridge has them on its approach in deep water',async()=>{
  const {markPlaces}=await import('../src/world/buoys.js');
  const {adventures}=await import('../src/courses.js');
  const course=adventures.find(c=>c.id==='keys'),{gates,chart}=course,places=markPlaces(gates);
  gates.forEach((g,i)=>{
    const pair=places.filter(p=>p.index===i);
    if(g.clear===g.half)assert.equal(pair.length,2,'gate '+i);
    for(const p of pair){
      assert.ok(chart.depth(p.x,p.z)>1.2,`mark ${i} stands on a shoal`);
      const across=(p.x-g.x)*-g.dz+(p.z-g.z)*g.dx;
      assert.equal(Math.sign(across),p.side);
      assert.ok(Math.abs(across)<=g.half+1e-6);
    }
  });
  // All turns of this lap go to port, so the inner marks lie there.
  assert.ok(places.every(p=>p.kind!=='inner'||p.side===-1));
  const t5=places.find(p=>p.index===14&&p.side===-1);
  assert.ok(Math.hypot(t5.x-244,t5.z-96)<6,'the last inner mark is the official turn mark 5');
});

test('A wood grows inside its cells, as dense and tall as the raster says, the same every time',()=>{
  const facts={x:100,z:-50,cell:8,cols:40,rows:30,kinds:[{name:'a',spacing:3},{name:'b',spacing:2}]},n=1200;
  const planes=new Uint8Array(3*n);
  for(let i=0;i<n;i++)if(i%40>=20){planes[i]=2;planes[n+i]=24;planes[2*n+i]=128}
  const wood=growWoods(facts,planes,(x,z)=>x-z),again=growWoods(facts,planes,(x,z)=>x-z);
  assert.deepEqual(wood.data,again.data);
  const count=wood.kind.length,expected=600*64*(128/255)/(4*.866);
  assert.ok(Math.abs(count/expected-1)<.03,count+' of '+expected);
  let tall=0;
  for(let i=0;i<count;i++){
    const [x,y,z,h]=wood.data.subarray(6*i,6*i+4);
    assert.ok(x>=260&&x<420&&z>=-50&&z<190);
    assert.ok(Math.abs(y-(x-z))<1e-3);
    assert.equal(wood.kind[i],1);
    tall+=h/count;
  }
  assert.ok(Math.abs(tall-6)<.1);
  const both=joinPlants({species:['c','b'],data:new Float32Array(6),kind:Uint8Array.of(1)},wood);
  assert.deepEqual(both.species,['c','b','a']);
  assert.equal(both.kind[0],both.kind[1],'the same plant keeps one number');
});
