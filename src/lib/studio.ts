import type {Settings} from './settings.ts';

export const choices = {
  alphabet: ['Braille','ASCII','Blocks','Custom'],
  shape: ['Font','Circle','Square','Diamond','Rounded square'],
  algorithm: ['Floyd–Steinberg','Atkinson','Ordered','None'],
  blend: ['Normal','Multiply','Screen','Overlay'],
  palette: ['Black and white','Original','Gradient','Limited'],
} as const;
export const defaults = {
  alphabet:'Braille', shape:'Font', algorithm:'Floyd–Steinberg', blend:'Normal', palette:'Black and white',
  symbols:'.:+*#@', paper:'#142335', low:'#19365d', high:'#ffc489', customPaper:false,
};
export type Studio = typeof defaults;
export const channels = ['Luminance','Red','Green','Blue'] as const;
export const linear = () => channels.map(()=>[0,25,50,75,100]);

export function curve(points:number[], value:number) {
  const x=Math.max(0,Math.min(1,value))*4;
  const i=Math.min(3,Math.floor(x));
  return (points[i]+(points[i+1]-points[i])*(x-i))/100;
}

export function symbols(style:Studio) {
  if(style.alphabet==='Braille') return [];
  const chars=Array.from(style.alphabet==='ASCII'?'.:-=+*#%@':style.alphabet==='Blocks'?'░▒▓█':style.symbols)
    .filter(c=>!/[\p{C}\s]/u.test(c)).slice(0,32);
  if(!chars.length) throw new Error('Enter at least one visible symbol.');
  return Array.from({length:9},(_,i)=>i===0?' ':chars[Math.round((i-1)*(chars.length-1)/7)]);
}

export function grading(src:Uint8ClampedArray,width:number,s:Settings,curves:number[][]) {
  const {exposure,gamma,shadows,highlights,black,white,vibrance,temperature,noise}=s;
  if(!exposure && gamma===100 && !shadows && !highlights && !black && white===100 && !vibrance && !temperature && !noise &&
    curves.every(points=>points.every((p,i)=>p===25*i))) return src;
  const out=src.slice(), gain=2**(exposure/10);
  for(let i=0;i<src.length;i+=4){
    if(!src[i+3]) continue;
    const y=(src[i]*.2126+src[i+1]*.7152+src[i+2]*.0722)/255;
    const sat=(Math.max(src[i],src[i+1],src[i+2])-Math.min(src[i],src[i+1],src[i+2]))/255;
    const lift=(shadows*(1-y)**2+highlights*y*y)/200+curve(curves[0],y)-y;
    for(let c=0;c<3;c++){
      let v=src[i+c]/255;
      if(noise){
        let total=0,count=0;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const x=(i/4)%width+dx, j=i+4*(dy*width+dx);
          if(x<0||x>=width||!src[j+3])continue;
          const w=1/(1+((src[j+c]-src[i+c])/40)**2);
          total+=src[j+c]*w; count+=w;
        }
        v+=(total/count/255-v)*noise/100;
      }
      v+=(v-y)*(1-sat)*vibrance/100+(1-c)*temperature/500+lift;
      v=Math.max(0,(v*gain*100-black)/(white-black))**(100/gamma);
      out[i+c]=255*curve(curves[c+1],v);
    }
  }
  return out;
}

export function offsetPixels(data:Uint8ClampedArray,width:number,dx:number,dy:number){
  if(!dx&&!dy)return data;
  const out=data.slice(),height=data.length/4/width;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const from=4*(Math.max(0,Math.min(height-1,y+dy))*width+Math.max(0,Math.min(width-1,x+dx)));
    for(let c=0;c<4;c++)out[4*(y*width+x)+c]=data[from+c];
  }
  return out;
}

import type {BrailleImage,RGB} from './types.ts';

export function colourCells(result:BrailleImage, pixels:Uint8ClampedArray, style:Studio, levels:number, lightInk=false){
  const tones=new Float32Array(result.cells.length);
  const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const start=rgb(style.low),end=rgb(style.high);
  const {cellWidth:w,cellHeight:h,width,height}=result;
  result.cells.forEach((cell,i)=>{
    let sum=0,count=0;
    for(let y=cell.row*h;y<Math.min(height,(cell.row+1)*h);y++){
      for(let x=cell.column*w;x<Math.min(width,(cell.column+1)*w);x++){
        const p=4*(y*width+x);
        sum+=(.2126*pixels[p]+.7152*pixels[p+1]+.0722*pixels[p+2])*pixels[p+3]/65025;
        count++;
      }
    }
    const tone=tones[i]=sum/count;
    if(style.palette==='Black and white'){
      cell.rgb=lightInk?[255,255,255]:[0,0,0];
      return;
    }
    if(style.palette==='Original')return;
    const t=style.palette==='Limited'?Math.round(tone*(levels-1))/(levels-1):tone;
    cell.rgb=start.map((v,c)=>Math.round(v+(end[c]-v)*t)) as RGB;
  });
  return tones;
}
