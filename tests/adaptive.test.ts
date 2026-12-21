import {expect,test} from 'bun:test';
import {draw,guide,raster,type Drawing} from '../src/lib/adaptive.ts';

function picture(columns=16,rows=9):Drawing {
  const pixels=new Uint8ClampedArray(columns*rows*28*4).fill(255);
  for(let i=0;i<pixels.length;i+=4){
    const x=i/4%(columns*4);
    pixels.fill(Math.round(x*255/(4*columns-1)),i,i+3);
  }
  return {columns,rows,pixels,ascii:false,dark:false,depth:false,vision:false};
}

test('adaptive drawing preserves columns, rows and printable ASCII',()=>{
  for(const width of [1,8,16,32,64,256]){
    const input=picture(width,3);
    const fields=guide(input);
    for(const ascii of [false,true]){
      const text=draw({...input,ascii},fields);
      const lines=text.split('\n');
      expect(lines).toHaveLength(3);
      expect(lines.every(line=>Array.from(line).length===width)).toBe(true);
      if(ascii)expect(text).toMatch(/^[ -~\n]+$/);
      expect(raster(text).length).toBe(width*3*28);
    }
  }
});

test('paper and transparent pixels remain free of marks',()=>{
  const input=picture();
  for(const dark of [false,true]){
    input.dark=dark;
    input.pixels.fill(255);
    if(dark)for(let i=0;i<input.pixels.length;i+=4)input.pixels.fill(0,i,i+3);
    for(const strength of [.88,1,1.22])expect(draw(input,guide(input),strength).trim()).toBe('');
    input.pixels.fill(0);
    for(const strength of [.88,1,1.22])expect(draw(input,guide(input),strength).trim()).toBe('');
  }
});

test('adaptive rejects malformed dimensions and retains contrast',()=>{
  const input=picture();
  expect(()=>guide({...input,columns:257})).toThrow();
  expect(()=>guide({...input,rows:8})).toThrow();
  const ink=raster(draw(input,guide(input)));
  expect(ink[0]).toBeGreaterThan(ink[63]);
  input.dark=true;
  const reverse=raster(draw(input,guide(input)));
  expect(reverse[0]).toBeLessThan(reverse[63]);
});
