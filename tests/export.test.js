import test from 'node:test';
import assert from 'node:assert/strict';
import {exportSVG,exportText,exportPNG,drawBraille} from '../src/export.js';

const result=()=>({width:8,height:12,columns:2,rows:2,cellWidth:4,cellHeight:6,cells:[{row:0,column:0,glyph:'⠁',rgb:[10,20,30],dotCount:1},{row:0,column:1,glyph:'⠀',rgb:[0,0,0],dotCount:0},{row:1,column:0,glyph:'⣿',rgb:[240,120,10],dotCount:8},{row:1,column:1,glyph:'⡀',rgb:[30,40,50],dotCount:1}],text:'untrusted cached text is not the export source'});

test('text export preserves the complete character grid including blank cells',async()=>{
  const blob=exportText(result());
  assert.equal(blob.type,'text/plain;charset=utf-8');
  assert.equal(await blob.text(),'⠁⠀\n⣿⡀');
});

test('SVG retains colours and transparent background, escaping font names as data',async()=>{
  const font='Example"/><script>alert(1)</script>&\'Font';
  const blob=exportSVG(result(),{fontFamily:font,measureGlyphWidth:()=>3});const svg=await blob.text();
  assert.equal(blob.type,'image/svg+xml;charset=utf-8');
  assert(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="12" viewBox="0 0 8 12">'));
  assert(svg.includes('rgb(240,120,10)'));
  assert(svg.includes('Example&quot;/&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;&apos;Font'));
  assert(!svg.includes('<script>'));
  assert(!svg.includes('<rect'));
  assert.equal((svg.match(/<text /g)||[]).length,3);
});

test('SVG background and export scale are explicit',async()=>{
  const svg=await exportSVG(result(),{background:'light',scale:2,measureGlyphWidth:()=>3}).text();
  assert(svg.includes('width="16" height="24" viewBox="0 0 8 12"'));
  assert(svg.includes('<rect width="8" height="12" fill="#f7f7f5"/>'));
});

test('SVG matches Canvas maxWidth by centering and compressing wide glyphs without stretching narrow ones',async()=>{
  const widths={'⠁':4.84,'⣿':3,'⡀':4.16};
  const svg=await exportSVG(result(),{measureGlyphWidth:glyph=>widths[glyph]}).text();
  const transforms=[...svg.matchAll(/transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+) 1\)"/g)].map(match=>match.slice(1).map(Number));
  assert.equal(transforms.length,3);
  assert(transforms.every(([x,y])=>x===2&&y===3));
  assert(Math.abs(transforms[0][2]-4.16/4.84)<1e-12);
  assert.equal(transforms[1][2],1);
  assert.equal(transforms[2][2],1);
  assert.equal((svg.match(/<text x="0" y="0"/g)||[]).length,3);
});

test('SVG measures each unique visible glyph once and never measures blank cells',async()=>{
  const image=result();image.cells[3].glyph='⠁';const measured=[];
  await exportSVG(image,{measureGlyphWidth:glyph=>{measured.push(glyph);return 4.84;}}).text();
  assert.deepEqual(measured,['⠁','⣿']);
});

test('SVG rejects unavailable and invalid font measurements rather than inventing widths',()=>{
  for(const advance of [0,-1,NaN,Infinity,undefined,'4.84'])assert.throws(()=>exportSVG(result(),{measureGlyphWidth:()=>advance}),/invalid glyph metrics/);
  for(const measureGlyphWidth of [null,3,{}])assert.throws(()=>exportSVG(result(),{measureGlyphWidth}),TypeError);
  assert.throws(()=>exportSVG(result()),/needs browser font metrics/);
});

test('export refuses malformed geometry, non-Braille markup and unsafe bounds',()=>{
  for(const change of [{width:1025},{columns:99},{cellWidth:0},{cells:[]}])assert.throws(()=>exportSVG({...result(),...change}),RangeError);
  for(const glyph of ['<script>','A','⠁⠂']){
    const image=result();image.cells[0].glyph=glyph;assert.throws(()=>exportText(image),RangeError);
  }
  for(const change of [{rgb:[NaN,0,0]},{rgb:[-1,0,0]},{rgb:[256,0,0]},{rgb:[0.5,0,0]},{row:1}]){
    const image=result();Object.assign(image.cells[0],change);assert.throws(()=>exportSVG(image),RangeError);
  }
  for(const options of [{scale:0},{scale:5},{scale:NaN},{background:'url(https://example.invalid)'},{fontFamily:''},{fontFamily:'a'.repeat(513)}])assert.throws(()=>exportSVG(result(),options),RangeError);
});

test('Canvas integration clears transparency and draws actual glyph text',()=>{
  const calls=[],ctx=new Proxy({}, {get(target,key){return key in target?target[key]:(...args)=>calls.push([key,...args]);},set(target,key,value){target[key]=value;return true;}});
  const canvas={getContext:()=>ctx};drawBraille(canvas,result(),{scale:2});
  assert.equal(canvas.width,16);assert.equal(canvas.height,24);
  assert(calls.some(call=>call[0]==='clearRect'));
  assert(!calls.some(call=>call[0]==='fillRect'));
  assert.deepEqual(calls.filter(call=>call[0]==='fillText').map(call=>call[1]),['⠁','⣿','⡀']);
});

test('failed PNG encoding reports a recoverable error',async t=>{
  const ctx=new Proxy({}, {get:()=>()=>{},set:()=>true});
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>ctx,toBlob:callback=>callback(null)})}});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'document',previous);else delete globalThis.document;});
  await assert.rejects(exportPNG(result()),/PNG export failed/);
});
