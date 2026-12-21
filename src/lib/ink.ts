import {fontStack,type TextFont} from './plain.ts';
import type {BrailleImage,RGB} from './types.ts';

export const depths=['Truecolor','256','16','8'] as const;
export type Depth=typeof depths[number];
export const controls=[
  ['strength','Colour strength',100],
  ['saturation','Saturation',220],
  ['contrast','Contrast',175],
  ['shadows','Shadow recovery',100],
] as const;
export const initialInk={strength:100,saturation:135,contrast:115,shadows:25};
export const hex=(rgb:RGB)=>'#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join('');
export function parseHex(value:string):RGB{
  if(!/^#[\da-f]{6}$/i.test(value))throw new Error('Invalid colour');
  return [1,3,5].map(i=>parseInt(value.slice(i,i+2),16)) as RGB;
}
const luminance=([r,g,b]:RGB)=>.2126*r+.7152*g+.0722*b;

// Measure the actual ink at a larger size, then area-average the mask
// into source coordinates. Only cache characters used by this conversion.
export function masksForText(font:TextFont,w:number,h:number){
  const canvas=document.createElement('canvas');
  canvas.width=w*4;
  canvas.height=h*4;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Cannot sample text.');
  ctx.font='40px '+fontStack(font);
  ctx.scale(canvas.width/ctx.measureText('M').width,canvas.height/40);
  const cache=new Map<string,Float32Array>();
  return (mark:string)=>{
    const hit=cache.get(mark);
    if(hit)return hit;
    ctx.clearRect(0,0,100,40);
    ctx.fillText(mark,0,32);
    const pixels=ctx.getImageData(0,0,w*4,h*4).data;
    const mask=new Float32Array(w*h);
    for(let y=0;y<h*4;y++)for(let x=0;x<w*4;x++){
      mask[(y>>2)*w+(x>>2)]+=pixels[4*(y*w*4+x)+3]/4080;
    }
    cache.set(mark,mask);
    return mask;
  };
}

export function sampleInk(grid:BrailleImage,text:string,pixels:Uint8ClampedArray,maskFor:(mark:string)=>Float32Array){
  const {cellWidth:w,cellHeight:h,width,height}=grid;
  const chars=Array.from(text.replaceAll('\n',''));
  if(chars.length!==grid.cells.length || pixels.length!==width*height*4)throw new Error('Mismatched colour grid.');
  return grid.cells.map(({row,column},i)=>{
    const mark=chars[i];
    const mask=maskFor(mark);
    let r=0,g=0,b=0,total=0;
    for(let y=0;y<h && row*h+y<height;y++)for(let x=0;x<w && column*w+x<width;x++){
      const j=4*((row*h+y)*width+column*w+x);
      const weight=mask[y*w+x]*pixels[j+3];
      r+=pixels[j]*weight;
      g+=pixels[j+1]*weight;
      b+=pixels[j+2]*weight;
      total+=weight;
    }
    const rgb:RGB=total ? [r/total,g/total,b/total] : [0,0,0];
    return {mark,rgb};
  });
}

export function darkPaper(paper:string,depth:Depth){
  return luminance(quantize(parseHex(paper),depth).rgb)<128;
}

export function adaptInk(rgb:RGB,paper:RGB,settings:typeof initialInk):RGB{
  const y=luminance(rgb),bg=luminance(paper);
  const amount=settings.saturation*settings.strength/10000;
  // Lift just the lower midtones. Preserve solid black silhouettes.
  const recovered=y+settings.shadows*(y/64)*Math.max(0,1-y/160);
  const value=128+(recovered-128)*settings.contrast/100;
  const dark=bg<128;
  // Density already carries some of the brightness. Compress the ink range
  // without reversing the order of shadows, midtones and highlights.
  const target=dark ? bg+20+(199-bg)*Math.max(0,Math.min(1,value/255))**.52
    : Math.min(bg-96,value*.88);
  const clip=(x:number)=>Math.min(255,Math.max(0,Math.round(x)));
  const ink=rgb.map(c=>clip(target+(c-y)*amount)) as RGB;
  // Gamut clipping can leave saturated strokes too close to the paper.
  const delta=luminance(ink)-bg;
  const correction=dark ? Math.max(0,22-delta) : Math.min(0,-78-delta);
  return ink.map(c=>clip(c+correction)) as RGB;
}

const palette:RGB[]=[];
for(const bright of [false,true])for(let i=0;i<8;i++){
  palette.push([1,2,4].map(bit=>i&bit ? (bright?255:170) : (bright?85:0)) as RGB);
}
palette[7]=[192,192,192];
palette[8]=[128,128,128];
const steps=[0,95,135,175,215,255];
for(const r of steps)for(const g of steps)for(const b of steps)palette.push([r,g,b]);
for(let v=8;v<=238;v+=10)palette.push([v,v,v]);

export function quantize(rgb:RGB,depth:Depth,exclude=-1){
  if(depth==='Truecolor')return {rgb,index:-1};
  let index=0,best=Infinity;
  for(let i=0;i<Number(depth);i++){
    if(i===exclude)continue;
    const c=palette[i];
    const score=2*(c[0]-rgb[0])**2+4*(c[1]-rgb[1])**2+(c[2]-rgb[2])**2;
    if(score<best){best=score;index=i;}
  }
  return {rgb:palette[index],index};
}

export function colourGrid(samples:ReturnType<typeof sampleInk>,columns:number,paper:string,settings:typeof initialInk,depth:Depth,font:TextFont,aspect:number){
  const background=quantize(parseHex(paper),depth);
  const cells=samples.map(({rgb,mark})=>({
    mark,...quantize(adaptInk(rgb,background.rgb,settings),depth,background.index)
  }));
  return {cells,columns,background,font,aspect};
}
export type InkGrid=ReturnType<typeof colourGrid>;
