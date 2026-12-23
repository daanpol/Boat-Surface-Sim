import test from 'node:test';
import assert from 'node:assert/strict';
import {Flow} from '../src/ui/flow.js';
import {PadReader,keyWord,wrapped} from '../src/ui/nav.js';

test('back leads the way one came',()=>{
  const seen=[],f=new Flow((to,from,params,way)=>seen.push([from,to,way]));
  f.start('title');f.open('events');f.open('boats',{pick:true});
  assert.deepEqual([f.screen,f.under],['boats','events']);
  f.back();f.back();
  assert.equal(f.screen,'title');
  assert.equal(f.back(),false,'nothing lies behind the title');
  assert.deepEqual(seen.at(-1),['events','title','out']);
});
test('a race replaces the menus, pause lies on top of it',()=>{
  const f=new Flow();
  f.start('title');f.open('events');f.start('loading');f.start('race');
  assert.equal(f.back(),false);
  f.open('pause');f.open('settings');
  assert.ok(f.has('race'));assert.equal(f.trait.menu,true);
  f.open('pause');
  assert.deepEqual(f.stack.map(s=>s.id),['race','pause'],'no screen twice');
  f.back();assert.equal(!!f.trait.menu,false);
  assert.throws(()=>f.open('garage'));
});
const pad=(down=[],axes=[0,0,0,0])=>({buttons:Array.from({length:17},(_,i)=>({value:+down.includes(i)})),axes});
test('the pad speaks once per press and repeats directions',()=>{
  const r=new PadReader();
  assert.deepEqual(r.read(pad([0]),0),[],'the button that opened the menu is not taken');
  r.read(pad(),.1);
  assert.deepEqual(r.read(pad([0]),.2),['ok']);
  assert.deepEqual(r.read(pad([0]),2),[]);
  r.read(pad(),2.1);
  let n=0;
  for(let t=3;t<4;t+=1/60)n+=r.read(pad([13]),t).length;
  assert.ok(n>=7&&n<=8,'first at once, then after .38 s about ten a second: '+n);
});
test('the stick is a direction pad with a clear edge',()=>{
  const r=new PadReader();r.read(pad(),0);
  assert.deepEqual(r.read(pad([],[.55,.1]),.1),[]);
  assert.deepEqual(r.read(pad([],[.7,.5]),.2),['right']);
  assert.deepEqual(r.read(pad([],[.5,.1]),.3),[],'still held');
  r.read(pad([],[.3,.1]),.4);
  assert.deepEqual(r.read(pad([],[.7,.1]),.5),['right']);
  assert.deepEqual(r.read(pad([],[.1,-.9]),.6),['up']);
});
test('keys and letter caps become the same words',()=>{
  const prompts=[{act:'back',label:'Back'},{act:'x',key:'KeyC',label:'Conditions'}];
  assert.equal(keyWord({code:'KeyC'},prompts),'x');
  assert.equal(keyWord({code:'KeyC'}),null);
  assert.equal(keyWord({code:'Escape'},prompts),'back');
  assert.equal(keyWord({code:'KeyC',ctrlKey:true},prompts),null);
  assert.equal(wrapped(0,-1,5),4);assert.equal(wrapped(4,1,5),0);
});
