'use strict';
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const key=randomBytes(32);
const storage={
  isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>process.platform==='linux'?'gnome_libsecret':undefined,
  encryptString(s){
    const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv);
    const data=Buffer.concat([cipher.update(s,'utf8'),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),data]);
  },
  decryptString(raw){
    const d=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));
    d.setAuthTag(raw.subarray(12,28));
    return Buffer.concat([d.update(raw.subarray(28)),d.final()]).toString('utf8');
  }
};
module.exports={storage};
