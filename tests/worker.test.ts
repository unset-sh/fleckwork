import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {isRenderResponse} from '../src/lib/types.ts';
import {globals} from './helpers/globals.ts';
import {reference,base} from './helpers/reference.ts';

test.serial('module worker ignores invalid envelopes, correlates output and sends generic failures',async()=>{
  const messages:unknown[]=[];
  let receive:(event:{data:unknown})=>void=()=>{throw new Error('Worker did not register a message listener.');};
  globals({self:{addEventListener(type:string,listener:(event:{data:unknown})=>void){assert.equal(type,'message');receive=listener;},postMessage(message:unknown){messages.push(message);}}});
  // A runtime URL keeps the worker-only environment separate from the Bun/DOM checker.
  const workerURL=new URL('../src/workers/render.worker.ts',import.meta.url);
  await import(workerURL.href);
  for(const data of [null,{}, {type:'other',id:1},{type:'render',id:-1},{type:'render',id:NaN},{type:'render',id:Number.MAX_SAFE_INTEGER+1}])receive({data});
  assert.equal(messages.length,0);
  receive({data:{id:7,type:'render',input:base()}});
  const first=messages[0];assert(isRenderResponse(first));assert(first.type==='result');
  assert.equal(first.id,7);assert.deepEqual(first.result,reference.cases[0].expected);
  receive({data:{id:8,type:'render',input:{width:'sensitive-image-name'}}});
  assert.deepEqual(messages[1],{id:8,type:'error',message:'The picture could not be rendered. Try another image or change the character size.'});
});
