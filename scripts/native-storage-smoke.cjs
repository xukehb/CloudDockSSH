'use strict';
// Executed twice by CI against one isolated directory: encrypt, then decrypt in
// another process. Uses actual DPAPI / Secret Service, never user credentials.
const {app,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=process.env.CLOUDDOCK_STORAGE_TEST_DIR;if(!dir)throw Error('Missing isolated test directory.');
fs.mkdirSync(dir,{recursive:true});app.setName('CloudDock Storage CI');app.setPath('userData',dir);
const timeout=setTimeout(()=>app.exit(1),20000);
app.whenReady().then(()=>{
 try{
  const {storageStatus,requireStorage}=require('../secure-storage.cjs'),{createVault}=require('../credential-vault.cjs');
  const p={id:'ci',host:'fixture.invalid',port:22,username:'fixture',auth:'password'},v=createVault(safeStorage);
  const file=path.join(dir,'native-vault.json'),status=storageStatus(safeStorage);
  if(process.env.CLOUDDOCK_EXPECT_STORAGE_BLOCKED==='1'){
   assert.equal(status.available,false);assert.throws(()=>v.seal(p,{secret:'fixture'}),/不可用/);console.log('Native storage fallback correctly refused.');
  }else if(process.env.CLOUDDOCK_STORAGE_TEST_MODE==='write'){
   requireStorage(safeStorage);const cipher=v.seal(p,{secret:'fixture-password-never-a-real-secret'});
   const ai=safeStorage.encryptString('fixture-api-key').toString('base64');
   fs.writeFileSync(file,JSON.stringify({cipher,ai}),{mode:0o600});assert.ok(!fs.readFileSync(file,'utf8').includes('fixture-password'));console.log('Native storage encrypted using '+status.provider+' '+status.backend);
  }else{
   requireStorage(safeStorage);const data=JSON.parse(fs.readFileSync(file));assert.equal(v.open(p,data.cipher).secret,'fixture-password-never-a-real-secret');
   assert.equal(safeStorage.decryptString(Buffer.from(data.ai,'base64')),'fixture-api-key');console.log('Native storage reload/decryption passed.');
  }
  clearTimeout(timeout);app.quit();
 }catch(e){console.error(e.message);clearTimeout(timeout);app.exit(1);}
});
