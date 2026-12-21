import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {adaptInk,colourGrid,depths,initialInk,parseHex,sampleInk} from '../src/lib/ink.ts';
import {inkANSI,inkHTML,inkSVG} from '../src/lib/inkExport.ts';
import type {BrailleImage,RGB} from '../src/lib/types.ts';

test('ink follows glyph coverage, alpha and clipped final cells',()=>{
  const grid:BrailleImage={width:3,height:1,columns:2,rows:1,cellWidth:2,cellHeight:1,text:'ab',
    cells:[0,1].map(column=>({row:0,column,glyph:'a',rgb:[0,0,0],dotCount:1}))};
  const pixels=new Uint8ClampedArray([255,0,0,255,0,0,255,255,0,255,0,255]);
  const read=(left:number)=>sampleInk(grid,'ab',pixels,()=>Float32Array.of(left,1));
  assert.deepEqual(read(0)[0].rgb,[0,0,255]);
  assert.deepEqual(read(1)[1].rgb,[0,255,0]);
  pixels[7]=0;
  assert.deepEqual(read(1)[0].rgb,[255,0,0]);
  assert.throws(()=>sampleInk(grid,'a',pixels,()=>new Float32Array()));
});

test('light and dark ink, colour strength and shadow recovery',()=>{
  const white=parseHex('#ffffff'),black=parseHex('#000000');
  const red:RGB=[180,30,50];
  assert.equal(new Set(adaptInk(red,white,{...initialInk,strength:0})).size,1);
  assert(adaptInk(white,white,initialInk)[0]<180);
  for(const paper of [black,parseHex('#0d141f'),parseHex('#224488')]){
    const ramp=[0,48,96,144,192,255].map(y=>adaptInk([y,y,y],paper,initialInk)[0]);
    assert(ramp.every((v,i)=>!i || v>ramp[i-1]));
  }
  const shadow:RGB=[50,50,50];
  assert(adaptInk(shadow,white,initialInk)[0]>adaptInk(shadow,white,{...initialInk,shadows:0})[0]);
});

test('exports preserve rows, escape markup and respect palette limits',()=>{
  const samples=Array.from('<& >',mark=>({mark,rgb:parseHex('#1668ba')}));
  for(const depth of depths){
    const grid=colourGrid(samples,2,'#112233',initialInk,depth,'Menlo',1.5);
    const svg=inkSVG(grid);
    assert(svg.includes('viewBox="0 0 20 30"'));
    assert(!svg.includes('<image'));
    for(const output of [inkHTML(grid),svg]){
      assert(output.includes('&lt;') && output.includes('&amp;') && output.includes('&gt;'));
    }
    assert.equal(inkANSI(grid).replace(/\x1b\[[0-9;]+m/g,''),'<&\r\n >\r\n');
    if(depth!=='Truecolor')assert(grid.cells.every(c=>c.index>=0 && c.index<Number(depth) && c.index!==grid.background.index));
  }
});

test('only adjoining shades overlap and rows never join across a line break',()=>{
  const gridFor=(text:string)=>colourGrid(Array.from(text,mark=>({mark,rgb:parseHex('#abcdef')})),
    3,'#121212',initialInk,'Truecolor','monospace',2.4);
  const isolated=gridFor(' ╱██│ ');
  assert(!inkSVG(isolated).includes('translate('));
  assert(!inkHTML(isolated).includes('translate('));

  const grid=gridFor(' █╱ ▓│ ▒ ');
  const svg=inkSVG(grid),html=inkHTML(grid);
  assert.equal(svg.match(/translate\(/g)?.length,3);
  assert.equal(html.match(/inline-block/g)?.length,3);
  assert(svg.includes('scale(1 1.06)'));
  assert(svg.includes('scale(1 1.08)'));
  assert(svg.includes('scale(1 1.0225)'));
  assert.equal(svg.match(/<text [^>]*transform=[^>]*>[╱│]/g),null);
  assert.equal(html.replace(/<[^>]+>/g,''),' █╱\n ▓│\n ▒ ');
  assert.equal(inkANSI(grid).replace(/\x1b\[[0-9;]+m/g,''),' █╱\r\n ▓│\r\n ▒ \r\n');
});

test('ANSI joins only stacked shades, restores paper for details and resets each row',()=>{
  const samples=Array.from('█▒│█▒ ',mark=>({mark,rgb:parseHex('#76bafe')}));
  const grid=colourGrid(samples,3,'#0d141f',initialInk,'Truecolor','monospace',2.4);
  const output=inkANSI(grid);
  const paper='\x1b[48;2;13;20;31m';
  assert(output.startsWith('\x1b[48;2;'+grid.cells[0].rgb.join(';')+'m'));
  assert(output.includes('▒'+paper));
  assert.equal(output.split(paper).length,3);
  assert.equal(output.split('\x1b[0m\r\n').length,3);
  assert.equal(output.replace(/\x1b\[[0-9;]+m/g,''),'█▒│\r\n█▒ \r\n');
  const indexed=colourGrid(samples,3,'#0d141f',initialInk,'16','monospace',2.4);
  assert(!inkANSI(indexed).includes(';2;'));
});
