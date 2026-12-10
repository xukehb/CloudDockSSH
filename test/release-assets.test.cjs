'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{validateAssets}=require('../scripts/release-assets.cjs');
test('release requires complete, version-matched six-platform payload',()=>{
 const files=['macos-arm64.zip','macos-x64.zip','windows-x64-setup.exe','windows-x64.zip','ubuntu-amd64.deb','ubuntu-x86_64.AppImage'].map(n=>'CloudDock-SSH-0.6.0-'+n);
 assert.equal(validateAssets(files,'0.6.0').length,6);assert.throws(()=>validateAssets(files.slice(1),'0.6.0'));assert.throws(()=>validateAssets(files,'0.5.0'));assert.throws(()=>validateAssets([...files,'extra.zip'],'0.6.0'));
});
