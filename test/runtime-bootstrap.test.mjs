import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {runtimeSupported,launch} from '../bin/articulate.mjs';

const metadata={name:'articulate-local',version:'2.3.0-beta.2',engines:{node:'^22.23.4 || ^24.22.2 || ^26.13.0'}};

test('the installed CLI refuses the friend’s unsupported Node patch before starting its service',()=>{
  assert.equal(runtimeSupported('v24.15.0',metadata.engines.node),false);
  assert.equal(runtimeSupported('v24.22.2',metadata.engines.node),true);
  assert.equal(runtimeSupported('v26.13.1',metadata.engines.node),true);
  assert.equal(runtimeSupported('v23.9.0',metadata.engines.node),false);
  assert.equal(runtimeSupported('v24.22.2','unexpected range'),false);
  const prior=process.exitCode;let started=false;const messages=[];
  try{
    const result=launch({root:'/nonexistent',argv:[],version:'v24.15.0',metadata,spawnChild:()=>{started=true;return new EventEmitter();},write:x=>messages.push(x)});
    assert.equal(result,null);assert.equal(started,false);assert.equal(process.exitCode,1);
    assert.match(messages.join('\n'),/EBADENGINE/);
    assert.match(messages.join('\n'),/24\.15\.0/);
    assert.match(messages.join('\n'),/24\.22\.2/);
    assert.match(messages.join('\n'),/nodejs\.org\/en\/download/);
    assert.match(messages.join('\n'),/articulate-local@2\.3\.0-beta\.2/);
  }finally{process.exitCode=prior;}
});
