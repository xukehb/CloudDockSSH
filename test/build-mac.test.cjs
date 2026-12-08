'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {plan}=require('../scripts/build-mac.cjs');
test('mac build forwards user flags and signs actual architecture/output instead of default directory',()=>{
 const p=plan(['--arch=arm64','--out=dist/audit-build'],'x64');assert.equal(p.apps[0],path.resolve('dist/audit-build/CloudDock SSH-darwin-arm64/CloudDock SSH.app'));
 assert.equal(p.args.filter(x=>x==='--out'||x.startsWith('--out=')).length,1);
 assert.deepEqual(p.args.slice(-2),['--arch=arm64','--out=dist/audit-build']);
 assert.equal(plan(['--arch','x64','--out','dist/custom'],'arm64').apps[0],path.resolve('dist/custom/CloudDock SSH-darwin-x64/CloudDock SSH.app'));
 assert.equal(plan(['--arch=all']).apps.length,2);assert.throws(()=>plan(['--platform=linux']));assert.throws(()=>plan(['--arch=ia32']));
});
