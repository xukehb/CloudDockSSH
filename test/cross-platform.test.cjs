'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {storageStatus}=require('../secure-storage.cjs'),{plan}=require('../scripts/build-desktop.cjs');
test('safe storage status is platform-specific and rejects insecure fallback',()=>{
 for(const platform of ['darwin','win32'])assert.equal(storageStatus({isEncryptionAvailable:()=>true},platform).available,true);
 assert.equal(storageStatus({isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'basic_text'},'linux').available,false);
 assert.equal(storageStatus({isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'gnome_libsecret'},'linux').available,true);
 assert.equal(storageStatus({isEncryptionAvailable:()=>false},'win32').available,false);
});
test('desktop packages build natively and never publish implicit credentials',()=>{
 assert.ok(plan(['win'],'win32').includes('--win'));assert.ok(plan(['linux'],'linux').includes('--linux'));
 assert.throws(()=>plan(['linux'],'darwin'),/对应系统/);assert.throws(()=>plan(['win','--publish=always'],'win32'));
 const config=require('../electron-builder.cjs');assert.equal(config.publish,null);assert.equal(config.nsis.deleteAppDataOnUninstall,false);
 assert.ok(config.files.includes('!node_modules/**/*.node'));assert.equal(config.win.target[0].target,'nsis');assert.equal(config.linux.target[0].target,'deb');
});
