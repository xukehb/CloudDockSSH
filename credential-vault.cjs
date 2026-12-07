'use strict';

const {isAbsolute}=require('node:path');
const scope=p=>JSON.stringify([p.id,p.host,p.port,p.username,p.auth]);

function createVault(storage, platform=process.platform){
  function requireVault(){
    // Never use an insecure fallback or a plaintext credential file.
    if(platform!=='darwin'||!storage.isEncryptionAvailable())
      throw Error('macOS 钥匙串不可用。没有保存认证信息。');
  }
  function validate(p,value){
    if(!value||typeof value.secret!=='string'||value.secret.length>8192)throw Error('认证记录不完整。');
    if(p.auth==='key'&&(typeof value.keyPath!=='string'||value.keyPath.length>4096||!isAbsolute(value.keyPath)))
      throw Error('本机私钥路径无效。');
    return p.auth==='key'?{secret:value.secret,keyPath:value.keyPath}:{secret:value.secret};
  }
  return {
    seal(p,value){
      requireVault();
      return storage.encryptString(JSON.stringify({version:1,scope:scope(p),value:validate(p,value)})).toString('base64');
    },
    open(p,encrypted){
      requireVault();
      if(typeof encrypted!=='string'||!encrypted||encrypted.length>65536)throw Error('没有可用的认证记录。');
      const record=JSON.parse(storage.decryptString(Buffer.from(encrypted,'base64')));
      if(record?.version!==1||record.scope!==scope(p))throw Error('保存的凭据不属于此连接，请重新登录。');
      return validate(p,record.value);
    },
    scope
  };
}
module.exports={createVault};
