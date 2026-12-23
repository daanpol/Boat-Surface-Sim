import test from 'node:test';
import assert from 'node:assert/strict';
import {actions,command,held,isControl,keysOf,bind,resetKeys,keyName,learn,padName} from '../src/ui/keymap.js';

test('the keys of KEEL 41 still do the same',()=>{
  resetKeys();
  const old={Digit1:'helm',Digit2:'eyePass',Digit3:'helicopter',Space:'pause',KeyC:'camera',KeyG:'flyby',KeyV:'xray',KeyR:'reset',Period:'step',
    KeyB:'bucket',KeyH:'hud',KeyF:'full',KeyT:'hold',Slash:'help',Escape:'escape',KeyN:'neutral'};
  for(const [code,id] of Object.entries(old))assert.equal(command(code),id);
  assert.equal(command('KeyW'),undefined,'a held key fires no command');
  assert.equal(held(new Set(['ArrowUp']),'throttleUp'),1);
  assert.equal(held(new Set(['KeyD']),'throttleUp'),0);
  for(const code of ['KeyW','PageUp','ShiftLeft','KeyI'])assert.ok(isControl(code));
});
test('no two actions listen to one key at the same time',()=>{
  resetKeys();
  const seen=new Map();
  for(const a of actions)for(const code of a.keys)for(const slot of a.when?[a.when]:['helm','dive']){
    const k=slot+code;
    assert.ok(!seen.has(k),a.id+' and '+seen.get(k)+' share '+code);
    seen.set(k,a.id);
  }
});
test('a new key moves over from the action that had it',()=>{
  resetKeys();
  assert.deepEqual(bind('throttleUp','KeyR'),{lost:['reset']});
  assert.equal(held(new Set(['KeyR']),'throttleUp'),1);
  assert.equal(command('KeyR'),undefined);
  assert.deepEqual(keysOf('throttleUp'),['KeyR','ArrowUp']);
  bind('throttleUp','KeyO',1);
  assert.deepEqual(keysOf('throttleUp'),['KeyR','KeyO']);
  resetKeys();
  assert.equal(command('KeyR'),'reset');
});
test('menu keys cannot be given away',()=>{
  resetKeys();
  for(const code of ['Escape','F1','Enter','Tab'])assert.equal(bind('camera',code),null);
  assert.equal(bind('escape','KeyO'),null);
  assert.equal(command('Escape'),'escape');
});
test('helm and under water share J K L',()=>{
  resetKeys();
  assert.deepEqual(bind('lookLeft','KeyI'),{lost:[]});
  assert.ok(keysOf('panFore').includes('KeyI'));
  resetKeys();
});
test('caps show the printed letter and the pad of the maker',()=>{
  assert.equal(keyName('KeyW'),'W');
  learn({code:'KeyW',key:'z'});
  assert.equal(keyName('KeyW'),'Z');
  assert.equal(keyName('Space'),'Space');
  assert.equal(padName(0,'Xbox 360 Controller'),'A');
  assert.equal(padName(0,'DualSense Wireless Controller (Vendor: 054c)'),'✕');
  assert.equal(padName('RT','DualSense'),'R2');
});
