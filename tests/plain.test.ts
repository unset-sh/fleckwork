import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {taperShading,engravingShade,softenContours,universalText,refineText,smoothText,continuousText,matchText,styles} from '../src/lib/plain.ts';
import {renderBraille} from '../src/lib/renderer.ts';
import {base,masksFor} from './helpers/reference.ts';

test('text samples leave the calibrated image and Braille grid intact',()=>{
  const input=base();
  const {samples,...art}=renderBraille({...input,includeSamples:true});
  assert.deepEqual(art,renderBraille(input));
  assert.equal(samples?.length,art.columns*art.rows*8);
  assert(samples?.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
});

test('oversampling preserves partial edge cells and bounds working dimensions',()=>{
  const width=19,height=13;
  const rgba=new Uint8ClampedArray(width*height*4);
  const input={width,height,rgba,inkMode:'auto' as const,masks:masksFor(4),includeSamples:true};
  const detailPixels=new Uint8ClampedArray(rgba.length*4);
  const output=renderBraille({...input,detailPixels});
  assert.equal(output.samples?.length,5*3*8);
  assert(output.samples?.every(v=>v===0));
  for(const n of [0,2,25])assert.throws(()=>renderBraille({...input,detailPixels:new Uint8ClampedArray(rgba.length*n)}),RangeError);
});

test('equal-density characters are selected by shape, including the last column',()=>{
  const art=renderBraille(base());
  const left=new Float32Array([.5,-.5,.5,-.5,.5,-.5,.5,-.5]);
  const glyphs=[{char:'L',density:.5,shape:left},{char:'R',density:.5,shape:left.map(v=>-v)}];
  // Left and right strokes separated by padding. Samples are in global dot rows.
  const samples=Float32Array.from({length:48},(_,i)=>Number(i%6===0||i%6===5));
  for(const style of styles){
    const text=matchText({...art,columns:3,rows:2,samples},glyphs,style);
    assert.equal(text,'L R\nL R');
  }
});

test('hybrid reserves directional marks for edges and respects font coverage',()=>{
  const art=renderBraille(base());
  const flat=new Float32Array(8);
  const left=Float32Array.of(.5,-.5,.5,-.5,.5,-.5,.5,-.5);
  const palette=[
    {char:' ',density:0,shape:flat},{char:'█',density:1,shape:flat},
    {char:'▌',density:.5,shape:left},{char:'▐',density:.5,shape:left.map(v=>-v)},
    {char:'▒',density:.5,shape:flat},{char:'⠁',density:.1,shape:flat},
  ];
  const samples=Float32Array.from({length:48},(_,i)=>[1,0,0,1,0,0,.24,.24,.58,.58,1,1][i%12]);
  const grid={...art,columns:6,rows:1,samples};
  for(const style of styles){
    const text=matchText(grid,palette,style,true);
    assert.equal(text,'▌▐ ⠁▒█');
    const fallback=matchText(grid,palette.slice(0,-1),style,true);
    assert.equal(fallback.length,6);
    assert(!fallback.includes('⠁'));
  }
});

test('plain shading only changes stacked fill interiors with supported strokes',()=>{
  const chars=['█','▓','▒','░','║','│'];
  const glyphs=chars.map((char,i)=>({char,shape:new Float32Array(8),density:1-i*.16}));
  const line='╱  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓  ▓▓ ╲';
  const input=[line,line,line].join('\n');
  assert.equal(continuousText(line,glyphs),line);
  assert.equal(continuousText(input,glyphs.slice(0,4)),input);
  const output=continuousText(input,glyphs);
  assert(output.includes('║'));
  assert.equal(output.length,input.length);
  for(const row of output.split('\n')){
    assert(row.startsWith('╱  ▓') && row.endsWith('▓  ▓▓ ╲'));
  }
  assert.notEqual(output.split('\n')[0],output.split('\n')[1]);
});

test('smooth joins only adjoining shades and preserves detail and grid width',()=>{
  const source='█ ▓▒░╱\n▓│█▒░╲\n█ ▀─. ';
  const joined=smoothText(source);
  assert.equal(joined,'█\u0332 ▓\u0332▒░╱\n▓\u033f\u0332│█\u033f▒\u0305░\u0305╲\n█\u033f ▀─. ');
  assert.equal(joined.replace(/[\u0305\u0332\u033f]/g,''),source);
  assert.equal(smoothText('█▓▒░\n..|╱'),'█▓▒░\n..|╱');
  assert.equal(smoothText(' #@\n #@'),' #@\n #@');
});

test('compact Smooth joins facing block edges without drawing vertical strokes',()=>{
  assert.equal(smoothText('▄▀╱\n▀▄╲',true),'▄\u0332▀╱\n▀\u033f▄╲');
  assert.equal(smoothText('▄▀╱\n▀▄╲'),'▄▀╱\n▀▄╲');
});

test('compact detail preserves flat tones, respects polarity and ignores clear pixels',()=>{
  const art=renderBraille(base());
  const samples=new Float32Array(80*8*8).fill(.5);
  const image={...art,columns:80,rows:8,width:320,height:64,cellWidth:4,cellHeight:8,samples};
  const pixels=new Uint8ClampedArray(320*64*4).fill(128);
  for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
  assert.deepEqual(refineText(image,pixels,true).samples,samples);
  for(let y=0;y<64;y++)pixels.fill(255,(320*y+20)*4,(320*y+22)*4);
  const index=10+160*10;
  assert((refineText(image,pixels,true).samples?.[index]??0)>.5);
  assert((refineText(image,pixels,false).samples?.[index]??1)<.5);
  assert.equal(samples[index],.5);
  for(let i=3;i<pixels.length;i+=4)pixels[i]=0;
  assert.deepEqual(refineText(image,pixels,true).samples,samples);
});

test('compact Smooth suppresses stray ink but retains a faint continuous stroke',()=>{
  const samples=new Float32Array(80*8*8);
  const image={...renderBraille(base()),columns:80,rows:8,width:320,height:64,cellWidth:4,cellHeight:8,samples};
  const pixels=new Uint8ClampedArray(320*64*4).fill(220);
  for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
  const index=16*160+40;
  samples[index]=.16;
  const mark=(y:number)=>pixels.fill(211,4*(320*y+80),4*(320*y+80)+3);
  mark(32);
  assert((refineText(image,pixels,false).samples?.[index]??1)<.04);
  for(let y=0;y<64;y++)mark(y);
  assert((refineText(image,pixels,false).samples?.[index]??0)>.4);
  samples.fill(1);
  assert((refineText(image,pixels,true).samples?.[index]??1)<.55);
  assert.equal(refineText(image,pixels,true).samples?.[index+6],1);
});

test('compact Smooth joins partial edges only against a fill and keeps outlines intact',()=>{
  const source='█▌▌▀╱ ░\n▐█▐▄╲█▓';
  const joined=smoothText(source,true);
  assert.equal(joined,'█\u0332▌\u0332▌▀╱ ░\u0332\n▐\u033f█\u033f▐▄╲█▓\u033f');
  assert.equal(joined.replace(/[\u0305\u0332\u033f]/g,''),source);
  assert.equal(smoothText('▌▐\n██'),'▌▐\n██');
});

test('GitHub joins extend dense fills while preserving contours and base characters',()=>{
  const source='█▓▒▒▒░░╱ ▀\n▓█▒▒▒░░╲ ▄';
  const joined=smoothText(source,true,true);
  assert.equal(joined.replace(/\p{M}/gu,''),source);
  assert.equal(smoothText('█\n▓',true,true),'█\u0333\u0333\n▓\u033f\u033f');
  assert.equal(smoothText('▀╱▌\n▄╲▐',true,true),'▀╱▌\n▄╲▐');
  assert.equal(smoothText('█\n▓',true),'█\u0332\n▓\u033f');
  const segmenter=new Intl.Segmenter('en',{granularity:'grapheme'});
  for(const row of joined.split('\n'))assert.equal([...segmenter.segment(row)].length,10);
});

test('Universal follows visible contours independently of the input ink polarity',()=>{
  const image={...renderBraille(base()),columns:8,rows:4,width:32,height:32,cellWidth:4,cellHeight:8};
  const pixels=new Uint8ClampedArray(32*32*4).fill(255);
  const blank=new Float32Array(16*16);
  for(let y=0;y<32;y++)pixels.fill(0,(32*y+30)*4,(32*y+32)*4);
  assert.deepEqual(universalText(image,pixels).samples,blank);
  for(let y=0;y<32;y++)for(let x=12;x<16;x++)pixels.fill(0,(32*y+x)*4,(32*y+x)*4+3);
  const ink=universalText({...image,samples:blank},pixels).samples;
  assert(ink[8*16+6]>.75);
  assert.equal(ink[8*16+15],0);
  assert.deepEqual(universalText({...image,samples:blank.slice().fill(1)},pixels).samples,ink);
  pixels.fill(0);
  assert.deepEqual(universalText(image,pixels).samples,blank);
});

test('Universal recovers subtle shadow transitions without filling a flat background',()=>{
  const image={...renderBraille(base()),columns:24,rows:12,width:96,height:96,cellWidth:4,cellHeight:8};
  const pixels=new Uint8ClampedArray(96*96*4).fill(255);
  for(let y=0;y<96;y++)for(let x=0;x<96;x++){
    const i=4*(y*96+x);
    pixels.fill(x>=44 && x<52 ? 21 : 28,i,i+3);
  }
  const ink=universalText(image,pixels).samples;
  assert(ink[24*48+24]>.25);
  assert.equal(ink[24*48+3],0);
  assert(ink.every(value=>value>=0 && value<=1));
});

test('Universal suppresses isolated grain while keeping a continuous fine stroke',()=>{
  const image={...renderBraille(base()),columns:16,rows:8,width:64,height:64,cellWidth:4,cellHeight:8};
  const pixels=new Uint8ClampedArray(64*64*4).fill(255);
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const i=4*(y*64+x);
    const isolated=x>=16 && x<18 && y>=32 && y<34;
    const line=x>=46 && x<48;
    pixels.fill(isolated || line ? 178 : 218,i,i+3);
  }
  const samples=universalText(image,pixels).samples;
  const speck=samples[16*32+8],stroke=samples[16*32+23];
  assert(stroke>.5 && speck<stroke/4,JSON.stringify({speck,stroke}));
});

test('Universal recovers a faint crease in shadow without boosting isolated specks',()=>{
  const image={...renderBraille(base()),columns:24,rows:12,width:96,height:96,cellWidth:4,cellHeight:8};
  const pixels=new Uint8ClampedArray(96*96*4).fill(255);
  for(let y=0;y<96;y++)for(let x=0;x<96;x++){
    const i=4*(y*96+x);
    const line=x>=52 && x<56 && y>=22 && y<74;
    const spot=x>=20 && x<22 && y>=48 && y<50;
    pixels.fill(line || spot ? 54 : 64,i,i+3);
  }
  const ink=universalText(image,pixels).samples;
  const stroke=ink[24*48+26],speck=ink[24*48+10];
  assert(stroke>.25 && speck<.05,JSON.stringify({stroke,speck}));
});

test('Universal tapers an isolated heavy stroke while preserving parallel and short strokes',()=>{
  const columns=17,rows=3,stride=columns*2;
  const samples=new Float32Array(columns*rows*8);
  const image={...renderBraille(base()),columns,rows,samples};
  const glyphs=[.1,.2,.3,.4,.5,.6,.7].map((density,i)=>({
    char:String(i),density,shape:new Float32Array(8)
  }));
  const centre=(mode:true|'universal')=>matchText(image,glyphs,'Balanced',mode).split('\n')[1][8];
  samples.fill(.82,5*stride,7*stride);
  const original=samples.slice();
  assert(Number(centre('universal'))<Number(centre(true)));
  assert.deepEqual(samples,original);
  samples.fill(.82,9*stride,11*stride);
  assert.equal(centre('universal'),centre(true));
  samples.fill(0);
  for(const row of [5,6])samples.fill(.82,row*stride+14,row*stride+20);
  assert.equal(centre('universal'),centre(true));
});

test('Engraving follows diagonal bands and respects the calibrated character set',()=>{
  const image={...renderBraille(base()),columns:24,rows:12,width:96,height:96,cellWidth:4,cellHeight:8};
  const pixels=new Uint8ClampedArray(96*96*4).fill(255);
  const glyph=(char:string)=>({char,density:.2,shape:new Float32Array(8)});
  for(const sign of [-1,1]){
    for(let y=0;y<96;y++)for(let x=0;x<96;x++){
      const i=4*(y*96+x);
      pixels.fill((x+sign*y+96)%12<6?25:200,i,i+3);
    }
    const drawing=universalText(image,pixels,true);
    assert('hatches' in drawing);
    const crosses=drawing.hatches.filter(mark=>mark==='╳').length;
    assert(crosses>0 && crosses<=drawing.hatches.length/3);
    assert(drawing.samples.every(value=>value>=0 && value<=1));
    const expected=sign===1?'╱':'╲';
    const fallback=sign===1?'/':'\\';
    for(const [stroke,cross] of [[expected,'╳'],[fallback,'X']]){
      const text=matchText(drawing,[glyph(' '),glyph(stroke),glyph(cross)],'Balanced','universal');
      assert.equal(Array.from(text).filter(mark=>mark===cross).length,crosses);
      assert(!/[█▓▒]/.test(text));
    }
    for(const char of [expected,fallback]){
      const text=matchText(drawing,[glyph(' '),glyph(char)],'Balanced','universal');
      const rows=text.split('\n');
      assert.equal(rows.length,12);
      assert(rows.every(row=>row.length===24));
      assert.equal(rows[5][12],char);
    }
  }
  pixels.fill(0);
  const clear=universalText(image,pixels,true);
  assert(clear.samples.every(value=>value===0));
  assert('hatches' in clear && !clear.hatches.some(Boolean));
});

test('Engraving leaves flat light and dark paper open',()=>{
  const image={...renderBraille(base()),columns:16,rows:8,width:64,height:64,cellWidth:4,cellHeight:8};
  for(const level of [0,64,128,240,255]){
    const pixels=new Uint8ClampedArray(64*64*4).fill(level);
    for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
    const drawing=universalText(image,pixels,true);
    assert(drawing.samples.every(value=>value===0));
    assert('hatches' in drawing && !drawing.hatches.some(Boolean));
  }
});

test('engraved contours taper only adjacent blocks with calibrated alternatives',()=>{
  const palette=new Set('▀▄▃▂▝▘═');
  const line=' ▀ ▀▀ ▀▀▀▀ ▀▀▀▀▀ ▄▄ ▃▃▃ / ';
  assert.equal(softenContours(line,palette),' ▀ ▝▘ ▝▀▀▘ ═════ ▃▃ ▂▂▂ / ');
  assert.equal(softenContours(line,new Set('▝')),line);
});

test('engraving stipple fills open paper without replacing strokes or requiring Unicode',()=>{
  const glyph=(char:string,density:number)=>({char,density,shape:new Float32Array(8)});
  const samples=new Float32Array(32);
  for(let i=6;i<32;i+=8)samples.fill(1,i,i+2);
  const image={...renderBraille(base()),columns:4,rows:1,samples,hatches:['·',':','░','░']};
  const ascii=[glyph(' ',0),glyph('.',.1),glyph(':',.2),glyph('/',1)];
  assert.equal(matchText(image,ascii,'Balanced','universal'),'.::/');
  assert.equal(matchText(image,[...ascii,glyph('·',.1),glyph('░',.25)],'Balanced','universal'),'·:░/');
  assert.equal(matchText(image,[glyph(' ',0),glyph('/',1)],'Balanced','universal'),'   /');
});

test('engraving smooths supported planes without thickening ridges or crossing row ends',()=>{
  const relief=new Float32Array(9).fill(.5);
  assert.equal(engravingShade(relief,4,3,1),'░');
  assert.equal(engravingShade(relief,4,3,.2),'');
  relief.fill(0);
  relief.fill(.6,3,6);
  assert.equal(engravingShade(relief,4,3,1),'·');
  relief.fill(0);
  relief[3]=.4;
  relief[2]=1;
  assert.equal(engravingShade(relief,3,3,1),'');
});

test('engraving tapers shading without adding dots or changing feature strokes',()=>{
  assert.equal(taperShading('░ ░░ ░░░ ░░░░░░░ ▀│▄'), '░ /░ /░\\ //░░░\\\\ ▀│▄');
  assert.equal(taperShading('░░░',' ░ '),'\\░/');
  assert.equal(taperShading('░░','','░ '),'░\\');
});

test('engraving shortens clustered diagonals but preserves isolated outlines and shading',()=>{
  assert.equal(taperShading('╱ ╲│╱ ╱╱ ╲╲ ░╲ ╱░ ╱╲'), '╱ ╲│╱ // \\\\ ░\\ /░ /\\');
});

test('engraving gives soft gradients weight without favouring blocks or full diagonals',()=>{
  const glyph=(char:string,density:number)=>({char,density,shape:new Float32Array(8)});
  const glyphs=[glyph(' ',0),glyph('·',.2),glyph('░',.34),glyph('╱',.34),glyph('╭',.36)];
  const samples=new Float32Array([.04,.4,.04,.4,.04,.4,.04,.4]);
  const image={...renderBraille(base()),columns:1,rows:1,samples,hatches:['']};
  assert.equal(matchText(image,glyphs,'Balanced','universal'),'╭');
  samples.fill(0);
  assert.equal(matchText(image,glyphs,'Balanced','universal'),' ');
});

test('mixed engraving highlights soften only along the same half of a row',()=>{
  const line='◣◢▄◣ ◤◥▀ ◢◤ ▄▀';
  assert.equal(softenContours(line,new Set('▖▗▘▝▃═')),'▖◢▃◣ ▘◥═ ◢◤ ▄▀');
  assert.equal(softenContours(line,new Set(' ')),line);
});
