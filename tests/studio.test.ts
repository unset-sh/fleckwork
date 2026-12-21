import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {base} from './helpers/reference.ts';
import {renderBraille} from '../src/lib/renderer.ts';
import {defaults,choices,symbols,grading,linear,offsetPixels,colourCells} from '../src/lib/studio.ts';
import {initial} from '../src/lib/settings.ts';
import {exportSVG,exportText} from '../src/lib/export.ts';

const tuning={algorithm:'Floyd–Steinberg',minimum:0,maximum:100,adaptive:0,density:100};
test('default controls match classic and each dither is deterministic',()=>{
  const input=base();
  assert.deepEqual(renderBraille({...input,tuning}),renderBraille(input));
  const results=choices.algorithm.map(algorithm=>{
    const draw=()=>renderBraille({...input,tuning:{...tuning,algorithm}}).text;
    assert.equal(draw(),draw());
    return draw();
  });
  assert.equal(new Set(results).size,4);
});
test('density limits, tone curve and adaptive detail change the dot field',()=>{
  const draw=(changes:Partial<typeof tuning>)=>renderBraille({...base(),tuning:{...tuning,...changes}});
  assert(draw({maximum:0}).cells.every(c=>c.dotCount===0));
  assert(draw({minimum:100}).cells.every(c=>c.dotCount===8));
  assert.notEqual(draw({density:200}).text,draw({}).text);
  assert.notEqual(draw({adaptive:100}).text,draw({}).text);
  assert.throws(()=>draw({minimum:80,maximum:20}),RangeError);
});
test('sample offsets clamp at image borders and curves preserve alpha and input',()=>{
  const pixels=new Uint8ClampedArray([64,64,64,160,128,128,128,255,192,192,192,255,255,255,255,255]);
  assert.deepEqual(offsetPixels(pixels,2,1,-1),new Uint8ClampedArray(Array(4).fill([128,128,128,255]).flat()));
  assert.deepEqual(grading(pixels,2,initial,linear()),pixels);
  const curves=linear();
  curves[1][1]=50;
  const output=grading(pixels,2,initial,curves);
  assert.equal(output[0],128);
  assert.equal(output[3],160);
  assert.equal(pixels[0],64);
});
test('limited palette quantises ink and custom symbols are escaped only for XML',async()=>{
  const input=base(), result=renderBraille(input);
  colourCells(result,new Uint8ClampedArray(input.rgba),{...defaults,palette:'Limited'},3);
  assert(new Set(result.cells.map(c=>c.rgb.join(','))).size<=3);
  const ramp=symbols({...defaults,alphabet:'Custom',symbols:'<'});
  const svg=await exportSVG(result,{ramp,measureGlyphWidth:()=>3}).text();
  assert(svg.includes('&lt;</text>'));
  assert((await exportText(result,ramp).text()).includes('<'));
  assert.throws(()=>symbols({...defaults,alphabet:'Custom',symbols:'  '}));
});
