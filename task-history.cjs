'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
function createHistory(dir){
 const file=path.join(dir,'ai-tasks.json');let tasks=[],error='';
 try{tasks=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(tasks)||tasks.some(t=>!t||typeof t.id!=='string'||!Array.isArray(t.events)))throw Error('invalid history');
 for(const t of tasks)if(t.status==='running'){t.status='interrupted';t.endedAt=new Date().toISOString();}}
 catch(e){if(e.code!=='ENOENT'){tasks=[];error='任务记录损坏，原文件已保留，请先备份修复 ai-tasks.json。';}}
 const save=()=>{if(error)throw Error(error);fs.mkdirSync(dir,{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(tmp,JSON.stringify(tasks),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}finally{fs.rmSync(tmp,{force:true});}};
 return {
  list(){if(error)throw Error(error);return structuredClone(tasks);},
  start(meta){const t={...meta,id:randomUUID(),startedAt:new Date().toISOString(),status:'running',events:[]};tasks.push(t);save();return t.id;},
  event(id,event){const t=tasks.find(t=>t.id===id);if(!t)return;t.events.push({...event,at:new Date().toISOString()});save();},
  end(id,status){const t=tasks.find(t=>t.id===id);if(!t)return;t.status=status;t.endedAt=new Date().toISOString();save();},
  clear(){tasks=[];save();}
 };
}
module.exports={createHistory};
