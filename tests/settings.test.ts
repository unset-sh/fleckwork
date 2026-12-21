import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {adjustPhoto, initial, sliders} from '../src/lib/settings.ts';

test('defaults fit the control ranges',()=>{
  for(const [key,,min,max] of sliders) assert(initial[key]>=min && initial[key]<=max);
});

test('photo adjustments preserve the source and alpha and do not wrap at row edges',()=>{
  const src = new Uint8ClampedArray([20,60,80,255, 80,80,80,255, 250,0,0,0, 80,80,80,255]);
  const copy = src.slice();
  assert.deepEqual(adjustPhoto(src,2,initial),src);
  const mono = adjustPhoto(src,2,{...initial,saturation:0});
  assert.equal(mono[0],mono[1]);
  assert.equal(mono[1],mono[2]);
  const sharp = adjustPhoto(src,2,{...initial,edges:100});
  assert.equal(sharp[12],80);
  assert.equal(sharp[11],0);
  assert(sharp[0]<src[0]);
  assert(adjustPhoto(src,2,{...initial,brightness:10})[0]>src[0]);
  assert(adjustPhoto(src,2,{...initial,contrast:150})[0]<src[0]);
  assert.deepEqual(src,copy);
});
