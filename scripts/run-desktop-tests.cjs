'use strict';
const {spawnSync}=require('node:child_process');const path=require('node:path');
const electron=require('electron');
const names=['ui-smoke','pagination-smoke','connection-smoke','splitter-smoke','side-resize-smoke','dropdowns-smoke','ai-recovery-smoke','ai-target-smoke','ai-smoke','multiwindow-smoke','sftp-ui-smoke','sftp-integration-smoke','window-close-smoke'];
for(const name of names){
 console.log('=== '+name+' ===');
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const result=spawnSync(electron,[path.join(__dirname,name+'.cjs')],{stdio:'inherit',env,timeout:60000});
 if(result.error)throw result.error;if(result.status!==0)process.exit(result.status||1);
}
