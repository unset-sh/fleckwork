import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {automatic,textRowHeight,textRows,fitDestination,columnCapacity,centred,fit,gridDimensions,samplingSize} from '../src/lib/size.ts';

const source={width:460,height:460};
const cell={width:4,height:6};
test('automatic grid preserves the entire image including partial cells',()=>{
  const grid=gridDimensions(automatic(),source,cell);
  assert.deepEqual(grid.working,source);
  assert.deepEqual(grid.counts,{width:115,height:77});
});
test('locked grid accounts for character proportions and working limits',()=>{
  const choice={...automatic(),width:80,height:77};
  assert.deepEqual(gridDimensions(choice,source,cell).counts,{width:80,height:53});
  const large=gridDimensions({...choice,width:300},source,cell);
  assert(large.working.width<=1024 && large.working.height<=1024);
});
test('independent dimensions preserve both requested counts and PNG dimensions',()=>{
  const choice={...automatic(),linked:false,width:80,height:30};
  assert.deepEqual(gridDimensions(choice,source,cell).counts,{width:80,height:30});
  assert.deepEqual(fit({...choice,width:640,height:360},source,{width:4096,height:4096}),{width:640,height:360});
});

test('fixed character size follows the requested dimensions at a uniform scale',()=>{
  const counts=(width:number,height:number)=>gridDimensions(automatic(),samplingSize({width,height},2,'pixel'),cell).counts;
  assert.deepEqual(counts(1200,630),{width:150,height:53});
  assert.deepEqual(counts(630,1200),{width:79,height:100});
  assert.deepEqual(counts(460,460),{width:58,height:39});
  assert.deepEqual(samplingSize({width:4096,height:2048},2,'pixel'),{width:1024,height:512});
  assert.deepEqual(samplingSize({width:1,height:5},2,'pixel'),{width:1,height:3});
});
test('resizing centres the crop and keeps the same scale on both axes',()=>{
  assert.deepEqual(centred(source,{width:1200,height:630}),{x:0,y:-285,width:1200,height:1200});
  assert.deepEqual(centred(source,{width:630,height:1200}),{x:-285,y:0,width:1200,height:1200});
  assert.deepEqual(centred(source,{width:1200,height:630},false),{x:285,y:0,width:630,height:630});
});

test('fixed visual density keeps horizontal pitch and changes rows with aspect ratio',()=>{
  const counts=(width:number,height:number)=>gridDimensions(automatic(),samplingSize({width,height},2),cell).counts;
  assert.deepEqual(counts(460,460),{width:58,height:39});
  assert.deepEqual(counts(1200,630),{width:58,height:21});
  assert.deepEqual(counts(630,1200),{width:58,height:74});
  assert.deepEqual(counts(2400,1260),counts(1200,630));
  assert.deepEqual(counts(128,128),counts(2048,2048));
  assert.deepEqual(samplingSize({width:1,height:4096},2),{width:1,height:1024});
});

test('Fit keeps every source edge inside landscape, portrait and square frames',()=>{
  for(const target of [{width:1200,height:630},{width:630,height:1200},{width:460,height:460}]){
    const box=centred(source,target,false);
    assert.equal(box.width,Math.min(target.width,target.height));
    assert.equal(box.height,box.width);
    assert.equal(box.x*2+box.width,target.width);
    assert.equal(box.y*2+box.height,target.height);
  }
});

test('destination fitting scales from the requested grid and never enlarges it',()=>{
  const cell={width:5,height:12};
  const base=gridDimensions({...automatic(),linked:false,width:108,height:45},source,cell);
  const small=fitDestination(base,cell,80);
  assert.deepEqual(small.counts,{width:80,height:33});
  assert.deepEqual(small.working,{width:400,height:396});
  assert.equal(columnCapacity(840,8.187934),102);
  assert.deepEqual(fitDestination(base,cell,102).counts,{width:102,height:43});
  assert.equal(fitDestination(base,cell,108),base);
  assert.equal(fitDestination(base,cell,Infinity),base);
  assert.equal(columnCapacity(8,8.187934),0);
  assert.deepEqual(fitDestination(base,cell,0).counts,{width:1,height:1});
});

test('plain text compensates for the measured row height without accumulating rounding',()=>{
  assert.equal(textRows(80,source,8.43,16,85),42);
  assert.equal(textRows(80,source,8.43,19,85),35);
  assert.equal(textRows(80,{width:2,height:1},8.43,16,85),21);
  assert.equal(textRows(80,{width:1,height:8},8.43,16,85),85);
  assert.equal(textRows(1,{width:8,height:1},8.43,19,85),1);
});

test('80-column paste targets preserve the frame at different line heights',()=>{
  const github=textRowHeight('github',13.6,16,1);
  const terminal=textRowHeight('terminal',14,16,1);
  assert.equal(textRows(80,source,8.188,github,85),33);
  assert.equal(textRows(80,source,8.43,terminal,85),42);
  assert.equal(textRowHeight('terminal',14,16,1.2),19);
  assert.equal(textRowHeight('browser',15,16,1.4),21);
});
