import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {characterGrid,exportSVG,exportText,exportPNG,drawAvatar,drawBraille} from '../src/lib/export.ts';
import type {BrailleImage} from '../src/lib/types.ts';
import {globals} from './helpers/globals.ts';

const result=():BrailleImage=>({width:8,height:12,columns:2,rows:2,cellWidth:4,cellHeight:6,cells:[{row:0,column:0,glyph:'⠁',rgb:[10,20,30],dotCount:1},{row:0,column:1,glyph:'⠀',rgb:[0,0,0],dotCount:0},{row:1,column:0,glyph:'⣿',rgb:[240,120,10],dotCount:8},{row:1,column:1,glyph:'⡀',rgb:[30,40,50],dotCount:1}],text:'untrusted cached text is not the export source'});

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
  const widths:Record<string,number>={'⠁':4.84,'⣿':3,'⡀':4.16};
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
  const image=result();image.cells[3].glyph='⠁';const measured:string[]=[];
  await exportSVG(image,{measureGlyphWidth:glyph=>{measured.push(glyph);return 4.84;}}).text();
  assert.deepEqual(measured,['⠁','⣿']);
});

test.serial('SVG rejects unavailable and invalid font measurements rather than inventing widths',()=>{
  for(const advance of [0,-1,NaN,Infinity,undefined,'4.84'])assert.throws(()=>Reflect.apply(exportSVG,undefined,[result(),{measureGlyphWidth:()=>advance}]),/invalid glyph metrics/);
  for(const measureGlyphWidth of [null,3,{}])assert.throws(()=>Reflect.apply(exportSVG,undefined,[result(),{measureGlyphWidth}]),TypeError);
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
  for(const options of [{scale:0},{scale:5},{scale:NaN},{background:'url(https://example.invalid)'},{fontFamily:''},{fontFamily:'a'.repeat(513)}])assert.throws(()=>Reflect.apply(exportSVG,undefined,[result(),options]),RangeError);
});

test('Canvas integration clears transparency and draws actual glyph text',()=>{
  const calls:unknown[][]=[],target:Record<PropertyKey,unknown>={};
  const ctx=new Proxy(target,{get(target,key){return key in target?target[key]:(...args:unknown[])=>calls.push([key,...args]);},set(target,key,value:unknown){target[key]=value;return true;}});
  const canvas={width:0,height:0,getContext:()=>ctx};
  // Pass a deliberately partial native boundary double without asserting it is a real Canvas.
  Reflect.apply(drawBraille,undefined,[canvas,result(),{scale:2}]);
  assert.equal(canvas.width,16);assert.equal(canvas.height,24);
  assert(calls.some(call=>call[0]==='clearRect'));
  assert(!calls.some(call=>call[0]==='fillRect'));
  assert.deepEqual(calls.filter(call=>call[0]==='fillText').map(call=>call[1]),['⠁','⣿','⡀']);
});

test.serial('failed PNG encoding reports a recoverable error',async()=>{
  const ctx=new Proxy({}, {get:()=>()=>{},set:()=>true});
  globals({document:{createElement:()=>({getContext:()=>ctx,toBlob:(callback:(value:Blob|null)=>void)=>callback(null)})}});
  await assert.rejects(exportPNG(result()),/PNG export failed/);
});

test.serial('avatar fills an opaque square and draws only the supersampled glyph layer',()=>{
  const ink = {getContext:()=>new Proxy({}, {get:()=>()=>{},set:()=>true})};
  globals({document:{createElement:()=>ink}});
  const layers:unknown[][]=[];
  const ctx={
    globalAlpha:1,
    fillRect(...args:number[]){ layers.push(['base',this.globalAlpha,...args]); },
    drawImage(...args:unknown[]){ layers.push([this.globalAlpha,...args]); },
  };
  const canvas={width:0,height:0,getContext:()=>ctx};
  Reflect.apply(drawAvatar,undefined,[canvas,result()]);
  assert.equal(canvas.width,460);
  assert.equal(canvas.height,460);
  assert.deepEqual(layers,[
    ['base',1,0,0,460,460],
    [1,ink,0,8,32,32,0,0,460,460],
  ]);
});

test('SVG applies spacing and weight to editable glyphs without embedding the photo',async()=>{
  const svg=await exportSVG({...result(),glyphWidth:4,cellWidth:5,cellHeight:7},{weight:150,measureGlyphWidth:()=>3}).text();
  assert(svg.includes('translate(2.5 3.5) scale(1 1)'));
  assert(svg.includes('stroke-width="0.25"'));
  assert(!svg.includes('<image'));
});

test.serial('banded rendering includes the partial last row at full resolution',()=>{
  const input=result();
  input.height=49;input.rows=9;
  input.cells=Array.from({length:18},(_,i)=>({...input.cells[0],row:Math.floor(i/2),column:i%2}));
  const calls:unknown[][]=[];
  const ctx=new Proxy({}, {get:(_,key)=>(...args:unknown[])=>calls.push([key,...args]),set:()=>true});
  const band={getContext:()=>ctx};
  globals({document:{createElement:()=>band}});
  Reflect.apply(drawBraille,undefined,[{getContext:()=>ctx},input,{scale:4,weight:120}]);
  assert.equal(calls.filter(([op])=>op==='strokeText').length,18);
  assert.deepEqual(calls.filter(([op])=>op==='drawImage'),[
    ['drawImage',band,0,0,8,48],['drawImage',band,0,48,8,1],
  ]);
});

test('custom SVG dimensions preserve the character grid and match the chosen aspect ratio',async()=>{
  const opts={cover:true,dimensions:{width:640,height:360},measureGlyphWidth:()=>3};
  const svg=await exportSVG(result(),opts).text();
  assert(svg.includes('width="640" height="360" viewBox="0 0 8 12" preserveAspectRatio="xMidYMid slice"'));
  assert.throws(()=>exportSVG(result(),{...opts,dimensions:{width:4097,height:360}}),RangeError);
});

test('heavier Braille weights retain editable SVG glyphs and respect the upper limit',async()=>{
  const options={weight:240,measureGlyphWidth:()=>3};
  const svg=await exportSVG(result(),options).text();
  assert(svg.includes('stroke-width="0.7"'));
  assert(svg.includes('⣿'));
  assert.throws(()=>exportSVG(result(),{...options,weight:261}),RangeError);
});

test('high contrast text preserves quadrant placement and blank columns',async()=>{
  const art=result();
  const render=(bits:number[])=>{
    art.cells.forEach((cell,i)=>cell.glyph=String.fromCharCode(0x2800+bits[i]));
    return characterGrid(art,[],true);
  };
  assert.equal(render([3,24,68,160]),'▘▝\n▖▗');
  assert.equal(render([27,228,71,184]),'▀▄\n▌▐');
  assert.equal(render([0,255,1,128])," █\n'.");
  assert.equal(await exportText(art,[],true).text(),characterGrid(art,[],true));
  assert.equal(characterGrid(art), '⠀⣿\n⠁⢀');
  const ramp=Array.from(' .:-=*#%@');
  assert.equal(characterGrid(art,ramp,true),characterGrid(art,ramp));
});

test('every Braille mask maps to one text cell and only a blank maps to space',()=>{
  const art=result();
  for(let bits=0;bits<256;bits++){
    art.cells[0].glyph=String.fromCharCode(0x2800+bits);
    const text=characterGrid(art,[],true);
    assert.equal(text.length,5);
    assert.equal(text[0]===' ',bits===0);
  }
});
