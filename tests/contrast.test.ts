import {colourCells,defaults} from '../src/lib/studio.ts';
import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {renderBraille} from '../src/lib/renderer.ts';
import {masksFor} from './helpers/reference.ts';
import {characterGrid,exportText} from '../src/lib/export.ts';

const width=24,height=12;
function sample(foreground:number[],background:number[]){
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++)rgba.set((i%width>=8 && i%width<16)?foreground:background,i*4);
  return {rgba,width,height,masks:masksFor(4),inkMode:'auto' as const};
}
const black=[0,0,0,255],white=[255,255,255,255];

test('automatic contrast preserves a narrow subject in either polarity',()=>{
  for(const input of [sample(black,white),sample(white,black)]){
    const result=renderBraille(input);
    assert(result.cells.filter(c=>c.column===2||c.column===3).every(c=>c.dotCount>=6));
    assert(result.cells.filter(c=>c.column===0||c.column===5).every(c=>c.dotCount===0));
    assert.equal(result.text,renderBraille({...input,theme:'light'}).text);
  }
});

test('red and white with identical peak channels remain distinct when copied',async()=>{
  const input=sample([255,0,0,255],white);
  const art=renderBraille(input);
  assert(art.cells[2].dotCount>art.cells[0].dotCount);
  assert.equal(art.text,characterGrid(art));
  assert.equal(await exportText(art).text(),art.text);
});

test('solid cutouts remain visible and transparent padding stays empty at minimum density',()=>{
  for(const ink of [black,white]){
    const input=sample(ink,[175,200,75,0]);
    const art=renderBraille(input);
    assert(art.cells[2].dotCount===8);
    const dense=renderBraille({...input,tuning:{minimum:100,maximum:100,density:100,adaptive:0,algorithm:'None'}});
    assert(dense.cells.every(cell=>cell.column===2||cell.column===3||!cell.dotCount));
  }
});

test('black and white switches ink without changing the copied grid',()=>{
  const input=sample(black,white);
  const art=renderBraille(input);
  const text=characterGrid(art);
  for(const light of [false,true]){
    colourCells(art,input.rgba,defaults,5,light);
    assert(art.cells.every(cell=>cell.rgb.every(v=>v===(light?255:0))));
    assert.equal(characterGrid(art),text);
  }
});

function faintStroke(inverted:boolean,angle:number|null){
  const width=96,height=96;
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const line=angle!==null && x===Math.round(30+y*angle);
    const grey=200+Math.floor(x/4)-(line?8:0);
    const v=inverted?255-grey:grey;
    rgba.set([v,v,v,255],4*(y*width+x));
  }
  return renderBraille({width,height,rgba,inkMode:'auto',masks:masksFor(4)});
}

test('faint vertical and diagonal strokes survive in the Unicode grid',()=>{
  for(const inverted of [true,false])for(const slope of [0,.25]){
    const rows=faintStroke(inverted,slope).text.split('\n');
    for(let y=2;y<rows.length-2;y++){
      const column=Math.floor((30+(y*6+3)*slope)/4);
      assert.match(rows[y].slice(column-1,column+2),/[\u2801-\u28ff]/);
    }
  }
});

test('smooth gradients do not turn into strokes',()=>{
  for(const inverted of [true,false]){
    assert(faintStroke(inverted,null).cells.every(cell=>cell.dotCount===0));
  }
});

test('a faint long line survives beside equally faint short fragments',()=>{
  const width=480,height=480;
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const line=x===300+Math.round(y/4);
    const fragment=x===90 && y>=230 && y<245;
    const v=line||fragment?202:210;
    rgba.set([v,v,v,255],4*(y*width+x));
  }
  const art=renderBraille({width,height,rgba,inkMode:'auto',masks:masksFor(4)});
  assert(art.cells.every(cell=>cell.column>60||cell.dotCount===0));
  const rows=art.text.split('\n');
  for(let y=5;y<rows.length-5;y++){
    const column=Math.floor((300+(6*y+3)/4)/4);
    assert.match(rows[y].slice(column-1,column+2),/[\u2801-\u28ff]/);
  }
});

test('automatic contrast separates pale curved shapes at either end of the tonal range',()=>{
  const size=144;
  for(const [paper,ink] of [[235,215],[215,235],[20,40],[40,20]]){
    const rgba=new Uint8ClampedArray(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const inside=Math.hypot(x-72,y-72)<40;
      const value=(inside?ink:paper)+(x+y)%3-1;
      rgba.set([value,value,value,255],4*(y*size+x));
    }
    // Two outliers must not set the exposure.
    rgba.set(black,0);
    rgba.set(white,4);
    const art=renderBraille({width:size,height:size,rgba,inkMode:'auto',masks:masksFor(4)});
    const dots=art.cells.filter(c=>Math.hypot(c.column*4+2-72,c.row*6+3-72)<30);
    assert(dots.reduce((sum,c)=>sum+c.dotCount,0)>dots.length*2);
    assert(art.cells.filter(c=>c.column>32).every(c=>!c.dotCount));
  }
});

test('transparent padding preserves the text of an aligned image with two colours of similar brightness',()=>{
  const size=96;
  const render=(pad:number)=>{
    const width=size+2*pad;
    const rgba=new Uint8ClampedArray(width*width*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      rgba.set(x<48?[255,0,0,255]:[0,76,0,255],4*((y+pad)*width+x+pad));
    }
    return renderBraille({width,height:width,rgba,inkMode:'auto',masks:masksFor(4)}).text;
  };
  const plain=render(0);
  const padded=render(12).split('\n').slice(2,-2).map(row=>row.slice(3,-3)).join('\n');
  assert.match(plain,/[\u2801-\u28ff]/);
  assert.equal(padded,plain);
});

test('local tone mapping separates faint bands within shadows and highlights',()=>{
  const size=240;
  for(const inverted of [false,true]){
    const rgba=new Uint8ClampedArray(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const shade=x<96 ? (x%16<8?12:22) : 250;
      const v=inverted?255-shade:shade;
      rgba.set([v,v,v,255],4*(y*size+x));
    }
    const input={width:size,height:size,rgba,masks:masksFor(4)};
    const auto=renderBraille({...input,inkMode:'auto'});
    const manual=renderBraille({...input,inkMode:inverted?'highlights':'shadows'});
    const separation=(art:typeof auto)=>art.cells.reduce((sum,c)=>{
      if(c.column<4 || c.column>=20)return sum;
      return sum+(c.column%4<2?1:-1)*c.dotCount;
    },0);
    assert(separation(auto)>separation(manual)+200);
    assert(auto.cells.filter(c=>c.column>32).every(c=>c.dotCount===0));
  }
});

test('dark bands remain distinct while fine grain in a flat shadow stays quiet',()=>{
  const size=240;
  const rgba=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const grain=(x+y)%2?1:-1;
    const shade=x<96 ? (x%16<8?4:10) : x<192?7:240;
    const value=shade+grain;
    rgba.set([value,value,value,255],4*(y*size+x));
  }
  const art=renderBraille({width:size,height:size,rgba,inkMode:'auto',masks:masksFor(4)});
  const dots=(start:number,end:number)=>art.cells
    .filter(c=>c.column>=start && c.column<end)
    .reduce((sum,c)=>sum+c.dotCount,0);
  assert.equal(dots(30,42),0);
  for(const column of [4,8,12,16]){
    assert(dots(column+2,column+4)>dots(column,column+2)+60);
  }
});

test('automatic midtone boost preserves both ends of the density scale',()=>{
  const width=240,height=24;
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++){
    const x=i%width;
    const v=x<48?0:x<104?100:255;
    rgba.set([v,v,v,255],i*4);
  }
  const input={width,height,rgba,masks:masksFor(4)};
  const auto=renderBraille({...input,inkMode:'auto'});
  const manual=renderBraille({...input,inkMode:'shadows'});
  const middle=(art:typeof auto)=>art.cells.filter(c=>c.column>=14&&c.column<24)
    .reduce((sum,c)=>sum+c.dotCount,0);
  assert(middle(auto)>middle(manual));
  // Error diffusion leaves occasional gaps even in the darkest band.
  assert(auto.cells.filter(c=>c.column<10).every(c=>c.dotCount>=7));
  assert(auto.cells.filter(c=>c.column>30).every(c=>c.dotCount===0));
});

test('dark colour density follows light even when Auto chooses shadows for plain text',()=>{
  for(const foreground of [black,white]){
    const input=sample(foreground,foreground===black ? white : black);
    const {darkText,reverseText,samples,...art}=renderBraille({...input,includeSamples:true});
    assert.deepEqual(art,renderBraille(input));
    assert(darkText && samples && reverseText);
    for(const dark of [false,true]){
      const tones:Float32Array=reverseText.darkPaper===dark ? reverseText.samples : samples;
      assert.equal(tones[5]>tones[0],dark===(foreground===white));
    }
    assert.equal(darkText.glyphs.length,art.columns*art.rows);
    const centre=darkText.samples[5],outer=darkText.samples[0];
    assert(foreground===black ? centre<outer : centre>outer);
    assert.equal(darkText.glyphs[foreground===black?2:0],'⠀');
    assert.notEqual(darkText.glyphs[foreground===black?0:2],'⠀');
  }
});

test('dark coverage respects transparent margins and explicit ink selection',()=>{
  const input=sample(white,[255,255,255,0]);
  const {darkText}=renderBraille({...input,includeSamples:true});
  assert(darkText && darkText.samples[0]===0 && darkText.samples[4]>0);
  assert.equal(renderBraille({...input,includeSamples:true,inkMode:'shadows'}).darkText,undefined);
});
