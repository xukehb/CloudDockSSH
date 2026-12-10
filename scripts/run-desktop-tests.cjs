'use strict';
const {spawn}=require('node:child_process');const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const electron=require('electron');
const names=['ui-smoke','pagination-smoke','connection-smoke','splitter-smoke','side-resize-smoke','dropdowns-smoke','ai-recovery-smoke','ai-target-smoke','ai-smoke','ai-live-history-smoke','multiwindow-smoke','sftp-ui-smoke','sftp-integration-smoke','window-close-smoke'];
function run(name){return new Promise((resolve,reject)=>{
 const before=new Set(fs.readdirSync(os.tmpdir()));
 console.log('=== '+name+' ===');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 // Wait for the Electron parent exit, not inherited helper-pipe EOF (which can
 // stay open on Windows after a successful test has already terminated).
 const child=spawn(electron,[path.join(__dirname,name+'.cjs')],{env,stdio:['ignore','pipe','pipe']});
 const timer=setTimeout(()=>{child.kill();reject(Error(name+' exceeded 90 seconds'));},90000);
 child.stdout.on('data',x=>process.stdout.write(x));child.stderr.on('data',x=>process.stderr.write(x));
 child.on('error',e=>{clearTimeout(timer);reject(e);});
 child.on('exit',code=>{clearTimeout(timer);child.stdout.destroy();child.stderr.destroy();
 for(const entry of fs.readdirSync(os.tmpdir()))if(entry.startsWith('clouddock-')&&!before.has(entry)&&fs.lstatSync(path.join(os.tmpdir(),entry)).isDirectory()){try{fs.rmSync(path.join(os.tmpdir(),entry),{recursive:true,force:true});}catch{}}
 if(code===0)resolve();else reject(Error(name+' exited '+code));});
});}
(async()=>{for(const name of names)await run(name);})().catch(e=>{console.error(e.message);process.exitCode=1;});
