'use strict';
const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
async function run(command,args,extra={}){
 return new Promise((resolve,reject)=>{
  let output='';const child=spawn(command,args,{env:{...process.env,...extra},stdio:['ignore','pipe','pipe']});
  const write=chunk=>{process.stdout.write(chunk);output=(output+chunk.toString()).slice(-18000);};child.stdout.on('data',write);child.stderr.on('data',write);
  child.on('error',reject);child.on('exit',code=>{
   if(code!==0){
    const escaped=output.slice(-3000).replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A');
    console.log('::error title=Desktop CI failure::'+escaped);reject(Error('CI command failed: '+command+' (exit '+code+')'));
   }else resolve();
  });
 });
}
async function main(mode){
 const script=name=>path.join(__dirname,name+'.cjs');
 if(mode==='unit')return run(process.execPath,['--test']);
 if(mode==='linux-desktop')return run('dbus-run-session',['--','xvfb-run','-a','bash',path.join(__dirname,'ci-linux.sh')]);
 if(mode==='mac-desktop')return run(process.execPath,[script('run-desktop-tests')]);
 if(mode==='windows-desktop'){
  const dir=path.join(process.env.RUNNER_TEMP||require('node:os').tmpdir(),'clouddock-native-storage-ci');
  try{
   for(const phase of ['write','read'])await run(require('electron'),[script('native-storage-smoke')],{CLOUDDOCK_STORAGE_TEST_DIR:dir,CLOUDDOCK_STORAGE_TEST_MODE:phase});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
  return run(process.execPath,[script('run-desktop-tests')]);
 }
 if(mode==='verify')return run(process.execPath,[script('verify-desktop-package')]);
 if(mode==='build-win'||mode==='build-linux'||mode==='build-mac')return run(process.execPath,[script('build-desktop'),mode.slice(6)]);
 throw Error('Unsupported CI mode.');
}
main(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1;});
