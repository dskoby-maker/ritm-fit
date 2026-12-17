const fs=require('node:fs');
const core=fs.readFileSync('dist/core.js','utf8');
if (!core.includes('function plusDate')) throw Error('Shared code boundary not found');
const script=fs.readFileSync('google/bridge.gs','utf8')+core.split('function plusDate')[0];
fs.writeFileSync('dist/Code.gs.txt',script);

