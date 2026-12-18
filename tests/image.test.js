import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeImage,MAX_FILE_BYTES,MAX_IMAGE_PIXELS} from '../src/image.js';

const png=()=>new Blob([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])],{type:'image/png'});
function globals(t,values){
  for(const [key,value] of Object.entries(values)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key];});
  }
}

test('unsupported, mismatched and oversized files are rejected before decoding',async t=>{
  let decodes=0;globals(t,{createImageBitmap:async()=>{decodes++;throw Error('must not decode');}});
  await assert.rejects(decodeImage(new Blob(['<svg/>'],{type:'image/svg+xml'})),/PNG, JPEG or WebP/);
  await assert.rejects(decodeImage(new Blob(['not a png'],{type:'image/png'})),/does not match/);
  await assert.rejects(decodeImage(new Blob([new Uint8Array(MAX_FILE_BYTES+1)],{type:'image/png'})),/10 MB/);
  await assert.rejects(decodeImage(new Blob([],{type:'image/png'})),/10 MB/);
  await assert.rejects(decodeImage(new Blob([new Uint8Array([82,73,70,70,0,0,0,0,70,65,75,69])],{type:'image/webp'})),/does not match/);
  await assert.rejects(decodeImage(png(),{maxEdge:1025}),RangeError);
  assert.equal(decodes,0);
});

test('decoding keeps alpha and bounds working dimensions without enlarging small images',async t=>{
  let closed=0;const dimensions=[{width:4000,height:2000},{width:2,height:1}];
  const pixels=new Uint8ClampedArray([255,128,0,128,0,255,0,0]);
  globals(t,{createImageBitmap:async()=>({...dimensions.shift(),close(){closed++;}}),document:{createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:pixels})})})}});
  const large=await decodeImage(png());assert.equal(large.width,768);assert.equal(large.height,384);assert.equal(large.originalWidth,4000);
  const small=await decodeImage(png());assert.equal(small.width,2);assert.equal(small.height,1);assert.deepEqual(small.rgba,pixels);assert.equal(closed,2);
});

test('decoded pixel budget failure still closes the bitmap',async t=>{
  let closed=0;globals(t,{createImageBitmap:async()=>({width:MAX_IMAGE_PIXELS+1,height:1,close(){closed++;}})});
  await assert.rejects(decodeImage(png()),/40 megapixels/);assert.equal(closed,1);
});

test('all three supported raster signatures reach the decoder',async t=>{
  let closed=0;globals(t,{createImageBitmap:async()=>({width:1,height:1,close(){closed++;}}),document:{createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:new Uint8ClampedArray(4)})})})}});
  const jpeg=new Blob([new Uint8Array([255,216,255,0])],{type:'image/jpeg'});
  const webp=new Blob([new Uint8Array([82,73,70,70,4,0,0,0,87,69,66,80])],{type:'image/webp'});
  for(const file of [png(),jpeg,webp])assert.equal((await decodeImage(file)).width,1);
  assert.equal(closed,3);
});

test('unavailable Canvas reports failure and still releases decoded resources',async t=>{
  let closed=0;globals(t,{createImageBitmap:async()=>({width:1,height:1,close(){closed++;}}),document:{createElement:()=>({getContext:()=>null})}});
  await assert.rejects(decodeImage(png()),/browser cannot read/);assert.equal(closed,1);
});

test('abort during asynchronous decoding releases the abandoned bitmap',async t=>{
  const controller=new AbortController();let finish,start,closed=0;
  const started=new Promise(resolve=>{start=resolve;});
  globals(t,{createImageBitmap:()=>{start();return new Promise(resolve=>{finish=resolve;});}});
  const pending=decodeImage(png(),{signal:controller.signal});await started;
  controller.abort();finish({width:1,height:1,close(){closed++;}});
  await assert.rejects(pending,{name:'AbortError'});assert.equal(closed,1);
});

test('already aborted work never invokes the image decoder',async t=>{
  let decodes=0;globals(t,{createImageBitmap:async()=>{decodes++;}});
  const controller=new AbortController();controller.abort();
  await assert.rejects(decodeImage(png(),{signal:controller.signal}),{name:'AbortError'});assert.equal(decodes,0);
});

test('decode failures do not expose underlying exception text',async t=>{
  globals(t,{createImageBitmap:async()=>{throw Error('sensitive-filename-and-decoder-internals');}});
  await assert.rejects(decodeImage(png()),error=>error.message==='This picture could not be opened. Try another PNG, JPEG or WebP.');
});
