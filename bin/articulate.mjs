#!/usr/bin/env node
// Check the package runtime before loading the bundled service or local data.
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const DOCS='https://ashplayer-1415.github.io/articulate/docs/#prerequisites';
const NODE_DOWNLOAD='https://nodejs.org/en/download';
const parts=value=>{const match=/^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value));return match?match.slice(1).map(Number):null;};
const order=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2];

// Unknown range syntax fails closed; the package uses explicit caret ranges.
export function runtimeSupported(version,range){
  const actual=parts(version);
  if(!actual||typeof range!=='string'||!actual.every(Number.isSafeInteger))return false;
  const branches=range.split('||').map(value=>value.trim());
  if(!branches.length||branches.some(value=>!/^\^\d+\.\d+\.\d+$/.test(value)))return false;
  return branches.some(value=>{const floor=parts(value.slice(1));return order(actual,floor)>=0&&order(actual,[floor[0]+1,0,0])<0;});
}

export function runtimeMessage(version,range,packageVersion){
  return ['articulate. · Update Node.js before continuing','',
    'This terminal uses Node.js '+version+'. The installed package requires '+range+'.',
    'npm may say the package installed even when it reports EBADENGINE.',
    '', '1. Install a supported Node.js LTS patch: '+NODE_DOWNLOAD,
    '2. Open a new terminal; check node --version and npm --version.',
    '3. Under that runtime run npm i -g articulate-local@'+(packageVersion??'pilot')+' again.',
    '4. In your project folder run articulate.',
    '', 'Changing project folders alone does not update Node.js.',
    'Setup help: '+DOCS].join('\n');
}

export function launch({root,argv=process.argv.slice(2),version=process.version,metadata,spawnChild=spawn,write=console.error}={}){
  const range=metadata?.engines?.node;
  const ready=runtimeSupported(version,range);
  if(argv[0]==='doctor'){
    const report={ready,node:version,requiredNode:range??null,package:metadata?.name??null,version:metadata?.version??null,help:DOCS,profileRead:false,networkRequests:false};
    if(argv.includes('--json'))console.log(JSON.stringify(report,null,2));
    else console.log(ready?'articulate. · Runtime ready\nNode.js '+version+' satisfies '+range+'.\nNext: run articulate from your project folder.':runtimeMessage(version,range,metadata?.version));
    if(!ready)process.exitCode=1;
    return null;
  }
  if(!ready){write(runtimeMessage(version,range??'a supported Node.js LTS version',metadata?.version));process.exitCode=1;return null;}
  const bundle=[path.join(root,'server/index.mjs'),path.join(root,'dist/local/server/index.mjs')].find(existsSync);
  const source=path.join(root,'apps/activity/src/index.mjs');
  if(!bundle&&!existsSync(source)){write('Articulate build is missing. Reinstall from the published package.\nSetup help: '+DOCS);process.exitCode=1;return null;}
  const args=['--disable-warning=ExperimentalWarning',...(bundle?[bundle,'activity',...argv]:['--experimental-strip-types',source,...argv])];
  const child=spawnChild(process.execPath,args,{stdio:'inherit'});
  child.once('error',error=>{write('Articulate could not start: '+error.message+'\nSetup help: '+DOCS);process.exitCode=1;});
  child.once('exit',(code,signal)=>{if(signal)process.kill(process.pid,signal);else process.exitCode=code??1;});
  return child;
}

let direct=false;
try{direct=!!process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url);}catch{}
if(direct){
  const root=fileURLToPath(new URL('../',import.meta.url));
  try{launch({root,metadata:JSON.parse(readFileSync(path.join(root,'package.json'),'utf8'))});}
  catch{console.error('Articulate installation metadata could not be read. Reinstall under a supported Node.js LTS version.\nSetup help: '+DOCS);process.exitCode=1;}
}
