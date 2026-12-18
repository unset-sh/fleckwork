import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderBraille} from '../src/renderer.js';

const reference=JSON.parse(await readFile(new URL('./fixtures/selected-density-reference.json',import.meta.url),'utf8'));
const masksFor=size=>reference.masks[size].map(mask=>Float32Array.from(mask,Number));
const base=()=>({width:reference.width,height:reference.height,rgba:Uint8Array.from(Buffer.from(reference.rgba,'base64')),masks:masksFor(4)});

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
  const glyphs=options=>renderBraille({...base(),...options}).text;
  const expected=glyphs({colorStrength:100,theme:'dark'});
  for(const theme of ['dark','light'])for(const colorStrength of [0,50,100])assert.equal(glyphs({theme,colorStrength}),expected);
  assert(renderBraille({...base(),colorStrength:0}).cells.every(cell=>cell.rgb.every(value=>value===cell.rgb[0])));
});

test('transparent source colours and exact black produce no dots',()=>{
  for(const pixel of [[255,10,99,0],[0,0,0,255]]){
    const result=renderBraille({...base(),rgba:Uint8Array.from(Array(19*17).fill(pixel).flat())});
    assert(result.cells.every(cell=>cell.glyph==='⠀'&&cell.dotCount===0&&cell.rgb.every(value=>value===0)));
  }
});

test('source alpha is applied once: white at alpha128 equals opaque gray128',()=>{
  const render=pixel=>renderBraille({...base(),rgba:Uint8Array.from(Array(19*17).fill(pixel).flat())});
  assert.deepEqual(render([255,255,255,128]),render([128,128,128,255]));
});

test('opaque white fills every dot of complete cells',()=>{
  const result=renderBraille({...base(),width:8,height:12,rgba:Uint8Array.from(Array(8*12).fill([255,255,255,255]).flat())});
  assert.equal(result.text,'⣿⣿\n⣿⣿');
  assert(result.cells.every(cell=>cell.dotCount===8&&cell.rgb.every(value=>value===250)));
});

test('invalid input is rejected before conversion',()=>{
  const invalid=[{width:0},{height:-1},{width:1025},{height:1025},{width:1.5},{rgba:new Uint8Array(4)},{rgba:new Float32Array(19*17*4)},{characterSize:3},{characterSize:13},{characterSize:4.5},{shadeLevels:3},{shadeLevels:257},{colorStrength:NaN},{colorStrength:-1},{colorStrength:101},{theme:'sepia'},{masks:[]},{masks:Array.from({length:256},()=>new Float32Array(24))}];
  for(const options of invalid)assert.throws(()=>renderBraille({...base(),...options}),RangeError);
  const broken=masksFor(4);broken[255][0]=NaN;
  assert.throws(()=>renderBraille({...base(),masks:broken}),RangeError);
});
