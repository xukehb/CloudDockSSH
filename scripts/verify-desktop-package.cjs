'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const asar=require('@electron/asar');
const folder=process.platform==='win32'?'win-unpacked':'linux-unpacked';
const archive=path.join('dist/release',folder,'resources/app.asar');
const entries=asar.listPackage(archive).map(x=>x.replace(/\\/g,'/'));
for(const name of ['main.cjs','preload.cjs','ai.cjs','ai-main.cjs','secure-storage.cjs','side-resize.js','index.html','style.css'])assert.ok(asar.extractFile(archive,name).equals(fs.readFileSync(name)),name+' differs from source');
for(const name of entries){assert.ok(!name.endsWith('.node'),'native host addon: '+name);assert.ok(!/^\/(test|scripts|dist|\.git)\//.test(name),'unexpected build/test file: '+name);assert.ok(!/nailong|profiles\.json|ai-settings\.json|\.env$/.test(name),'private/unrelated file: '+name);}
const pkg=JSON.parse(asar.extractFile(archive,'package.json'));assert.equal(pkg.version,require('../package.json').version);
console.log('Packaged sources, credential policies and clean payload verified for '+process.platform);
