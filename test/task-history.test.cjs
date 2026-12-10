'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHistory}=require('../task-history.cjs');
test('local task history preserves original sensitive strings and survives reload without replay',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-history-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const h=createHistory(dir),id=h.start({target:'root@fixture.invalid:22',prompt:'original secret=abc123',model:'fixture'});
 h.event(id,{role:'action',text:'echo secret=abc123'});h.event(id,{role:'result',text:'token=visible-fixture'});h.end(id,'completed');
 const records=createHistory(dir).list();assert.equal(records[0].status,'completed');assert.equal(records[0].events[1].text,'token=visible-fixture');
 assert.ok(fs.readFileSync(path.join(dir,'ai-tasks.json'),'utf8').includes('secret=abc123'));
 h.start({prompt:'interrupted',target:'fixture'});assert.equal(createHistory(dir).list()[1].status,'interrupted');
 h.clear();assert.deepEqual(createHistory(dir).list(),[]);
});
test('corrupt history cannot be silently overwritten',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clouddock-history-corrupt-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'ai-tasks.json'),'broken');const h=createHistory(dir);assert.throws(()=>h.list(),/损坏/);assert.throws(()=>h.start({}),/损坏/);assert.equal(fs.readFileSync(path.join(dir,'ai-tasks.json'),'utf8'),'broken');
});
