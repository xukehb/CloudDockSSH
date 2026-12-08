'use strict';
const fs=require('node:fs');
module.exports=function cleanupFixture(dir){
 try{fs.rmSync(dir,{recursive:true,force:true});}
 catch(e){
  // Chromium may still hold its disposable profile files during will-quit on
  // Windows. Do not throw into Electron's native fatal-error dialog. The test
  // parent removes these fresh directories again after the process has exited.
  if(process.platform!=='win32'||!['EPERM','EACCES','EBUSY','ENOTEMPTY'].includes(e.code))throw e;
 }
};
