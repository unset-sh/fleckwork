import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('module worker ignores invalid envelopes, correlates output and sends generic failures',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'self'),messages=[];let receive;
  Object.defineProperty(globalThis,'self',{configurable:true,value:{addEventListener(type,listener){assert.equal(type,'message');receive=listener;},postMessage(message){messages.push(message);}}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'self',previous);else delete globalThis.self;});
  await import('../src/worker.js');
  for(const data of [null,{}, {type:'other',id:1},{type:'render',id:-1},{type:'render',id:NaN},{type:'render',id:Number.MAX_SAFE_INTEGER+1}])receive({data});
  assert.equal(messages.length,0);
  const fixture=JSON.parse(await readFile(new URL('./fixtures/selected-density-reference.json',import.meta.url),'utf8'));
  const input={width:fixture.width,height:fixture.height,rgba:Uint8Array.from(Buffer.from(fixture.rgba,'base64')),masks:fixture.masks[4].map(mask=>Float32Array.from(mask,Number))};
  receive({data:{id:7,type:'render',input}});
  assert.equal(messages[0].type,'result');assert.equal(messages[0].id,7);assert.deepEqual(messages[0].result,fixture.cases[0].expected);
  receive({data:{id:8,type:'render',input:{width:'sensitive-image-name'}}});
  assert.deepEqual(messages[1],{id:8,type:'error',message:'The picture could not be rendered. Try another image or change the character size.'});
});
