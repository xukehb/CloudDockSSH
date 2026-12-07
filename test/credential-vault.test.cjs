'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createVault}=require('../credential-vault.cjs');
const {storage}=require('../scripts/vault-fixture.cjs');
const p={id:'p1',host:'local.test',username:'dev',port:22,auth:'password'};
test('encrypted credential bound to the exact profile and endpoint',()=>{
  const v=createVault(storage,'darwin'), secret='test-value-not-a-user-secret';
  const record=v.seal(p,{secret});
  assert.ok(!Buffer.from(record,'base64').includes(secret));
  assert.deepEqual(v.open({...p,label:'new-label'},record),{secret});
  assert.throws(()=>v.open({...p,host:'other.test'},record),/不属于/);
  assert.throws(()=>v.open({...p,id:'other'},record),/不属于/);
  assert.throws(()=>v.open({...p,username:'root'},record),/不属于/);
});
test('private-key path and passphrase round trip without reading or copying the private key',()=>{
  const v=createVault(storage,'darwin'), q={...p,auth:'key'};
  const value={secret:'test-only-key-passphrase',keyPath:'/tmp/nonexistent-fake-key'};
  assert.deepEqual(v.open(q,v.seal(q,value)),value);
  assert.throws(()=>v.seal(q,{secret:'',keyPath:'relative'}),/路径/);
});
test('no plaintext fallback without macOS Keychain',()=>{
  assert.throws(()=>createVault(storage,'linux').seal(p,{secret:'test'}),/不可用/);
  assert.throws(()=>createVault({...storage,isEncryptionAvailable:()=>false},'darwin').seal(p,{secret:'test'}),/不可用/);
});
