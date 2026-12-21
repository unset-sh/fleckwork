import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {renderBraille} from '../src/lib/renderer.ts';
import type {RenderInput} from '../src/lib/types.ts';
import {reference,masksFor,base} from './helpers/reference.ts';

for(const fixture of reference.cases){
  test(`accepted rendering: ${JSON.stringify(fixture.options)}`,()=>{
    assert.deepEqual(renderBraille({...base(),...fixture.options,masks:masksFor(fixture.options.characterSize)}),fixture.expected);
  });
}

test('repeated conversions do not mutate pixels or masks and produce identical results',()=>{
  const input=base(),pixels=input.rgba.slice(),masks=input.masks.map(mask=>mask.slice());
  const first=renderBraille(input);
  assert.deepEqual(renderBraille(input),first);
  assert.deepEqual(input.rgba,pixels);
  assert.deepEqual(input.masks,masks);
});

test('ink colour and theme cannot change character geometry',()=>{
  const glyphs=(options:Pick<RenderInput,'colorStrength'|'theme'>)=>renderBraille({...base(),...options}).text;
  const expected=glyphs({colorStrength:100,theme:'dark'});
  for(const theme of ['dark','light'] as const)for(const colorStrength of [0,50,100])assert.equal(glyphs({theme,colorStrength}),expected);
  assert(renderBraille({...base(),colorStrength:0}).cells.every(cell=>cell.rgb.every(value=>value===cell.rgb[0])));
});

test('transparent source colours and exact black produce no dots',()=>{
  for(const pixel of [[255,10,99,0],[0,0,0,255]]){
    const result=renderBraille({...base(),rgba:Uint8Array.from(Array(19*17).fill(pixel).flat())});
    assert(result.cells.every(cell=>cell.glyph==='⠀'&&cell.dotCount===0&&cell.rgb.every(value=>value===0)));
  }
});

test('source alpha is applied once: white at alpha128 equals opaque gray128',()=>{
  const render=(pixel:number[])=>renderBraille({...base(),rgba:Uint8Array.from(Array(19*17).fill(pixel).flat())});
  assert.deepEqual(render([255,255,255,128]),render([128,128,128,255]));
});

test('opaque white fills every dot of complete cells',()=>{
  const result=renderBraille({...base(),width:8,height:12,rgba:Uint8Array.from(Array(8*12).fill([255,255,255,255]).flat())});
  assert.equal(result.text,'⣿⣿\n⣿⣿');
  assert(result.cells.every(cell=>cell.dotCount===8&&cell.rgb.every(value=>value===250)));
});

test('invalid input is rejected before conversion',()=>{
  const invalid:Record<string,unknown>[]=[{width:0},{height:-1},{width:1025},{height:1025},{width:1.5},{rgba:new Uint8Array(4)},{rgba:new Float32Array(19*17*4)},{characterSize:3},{characterSize:13},{characterSize:4.5},{shadeLevels:3},{shadeLevels:257},{colorStrength:NaN},{colorStrength:-1},{colorStrength:101},{theme:'sepia'},{masks:[]},{masks:Array.from({length:256},()=>new Float32Array(24))}];
  for(const options of invalid)assert.throws(()=>Reflect.apply(renderBraille,undefined,[{...base(),...options}]),RangeError);
  const broken=masksFor(4);broken[255][0]=NaN;
  assert.throws(()=>renderBraille({...base(),masks:broken}),RangeError);
});

test('dithering scales diffusion without changing classic defaults',()=>{
  const input=base();
  assert.deepEqual(renderBraille(input),renderBraille({...input,dither:100}));
  assert.notEqual(renderBraille(input).text,renderBraille({...input,dither:0}).text);
  for(const dither of [-1,101,NaN]) assert.throws(()=>renderBraille({...input,dither}),RangeError);
});

test('spacing changes the grid independently of the calibrated character size',()=>{
  const input=base();
  const render=(gapX:number,gapY:number)=>renderBraille({
    ...input,characterSize:4,gapX,gapY,
    masks:Array.from({length:256},()=>new Float32Array((4+gapX)*(6+gapY)).fill(0.5)),
  });
  for(const [x,y] of [[-1,-1],[1,1],[1,3],[6,0]]){
    const result=render(x,y);
    assert.equal(result.columns,Math.ceil(input.width/(4+x)));
    assert.equal(result.rows,Math.ceil(input.height/(6+y)));
    assert.equal(result.glyphWidth,4);
  }
  for(const gap of [-2,7,1.5,NaN])assert.throws(()=>renderBraille({...input,gapX:gap}),RangeError);
});
