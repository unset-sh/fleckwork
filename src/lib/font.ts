import { geometry, type Spacing } from './geometry.ts';
// Copyright (c) 2026 Alex (Undefined6799)
export const FONT_FAMILY='"Braille Art", "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", monospace';
export interface FontMasks { masks: Float32Array[]; cellWidth: number; cellHeight: number; fontFamily: string; }
const cache=new Map<string, FontMasks>();

/** Calibrate actual glyph coverage at the same size and alignment used for drawing. */
export async function buildFontMasks(characterSize: number,fontFamily=FONT_FAMILY,style:GlyphStyle & Spacing={}): Promise<FontMasks>{
  if(!Number.isInteger(characterSize)||characterSize<4||characterSize>12)throw new RangeError('Character size must be between 4 and 12.');
  if(typeof fontFamily!=='string'||!fontFamily.trim()||fontFamily.length>512)throw new RangeError('Choose a valid font family.');
  const {cellWidth,cellHeight,fontSize}=geometry(characterSize,style);
  // Explicit load matters for a bundled font that has not yet been drawn on a canvas.
  if(document.fonts){await document.fonts.load(`${fontSize}px ${fontFamily}`,'⣿');await document.fonts.ready;}
  const key=`${characterSize}:${style.weight}:${cellWidth}:${cellHeight}:${fontFamily}:${style.ramp?.join("")}:${style.shape}:${style.diameter}`;
  const cached=cache.get(key);if(cached)return cached;
  const scale=4,probe=document.createElement('canvas');probe.width=cellWidth*scale;probe.height=cellHeight*scale;
  const ctx=probe.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('This browser cannot prepare the Braille font.');
  ctx.scale(scale,scale);ctx.font=`${fontSize}px ${fontFamily}`;ctx.textAlign='center';ctx.textBaseline='middle';
  // Only alpha is measured, so the calibration colour does not affect output art.
  ctx.fillStyle='#000';
  const masks=[];
  for(let bits=0;bits<256;bits++){
    ctx.clearRect(0,0,cellWidth,cellHeight);paintGlyph(ctx,String.fromCodePoint(0x2800+bits),0,0,cellWidth,cellHeight,style,characterSize);
    const rgba=ctx.getImageData(0,0,probe.width,probe.height).data,mask=new Float32Array(cellWidth*cellHeight);
    for(let y=0;y<cellHeight;y++)for(let x=0;x<cellWidth;x++){
      let alpha=0;for(let sy=0;sy<scale;sy++)for(let sx=0;sx<scale;sx++)alpha+=rgba[((y*scale+sy)*probe.width+x*scale+sx)*4+3]/255;
      mask[y*cellWidth+x]=alpha/(scale*scale);
    }
    masks.push(mask);
  }
  if(masks[0].some(value=>value>0)||!masks[255].some(value=>value>0))throw new Error('This font does not support Braille characters. Try another browser.');
  const result={masks,cellWidth,cellHeight,fontFamily};if(cache.size>=12)cache.clear();cache.set(key,result);return result;
}

export interface GlyphStyle {
  weight?:number; ramp?:string[]; shape?:string; diameter?:number; variable?:number;
}

export function symbolFor(glyph:string,ramp?:string[]){
  if(!ramp?.length)return glyph;
  const count=(glyph.charCodeAt(0)-0x2800).toString(2).replaceAll('0','').length;
  return ramp[count];
}

const positions=[1,2,4,64,8,16,32,128];

// Calibrate and draw the same text or the same eight-dot stencil.
export function paintGlyph(ctx:CanvasRenderingContext2D,glyph:string,x:number,y:number,width:number,height:number,
  {weight=100,ramp,shape='Font',diameter=100,variable=0}:GlyphStyle,glyphWidth:number,tone=1) {
  const cx=x+width/2, cy=y+height/2;
  if(shape!=='Font' && !ramp?.length){
    const bits=glyph.charCodeAt(0)-0x2800;
    const pitch=Math.round(glyphWidth*1.6)/4;
    const size=pitch*.82*diameter/100*(1-variable/100*(1-Math.sqrt(tone)))*Math.sqrt(weight/100);
    ctx.beginPath();
    for(let i=0;i<8;i++){
      if(!(bits&positions[i]))continue;
      const u=cx+(i<4?-.25:.25)*glyphWidth,v=cy+(i%4-1.5)*pitch,r=size/2;
      if(shape==='Circle'){ctx.moveTo(u+r,v);ctx.arc(u,v,r,0,Math.PI*2);}
      else if(shape==='Diamond'){ctx.moveTo(u,v-r);ctx.lineTo(u+r,v);ctx.lineTo(u,v+r);ctx.lineTo(u-r,v);ctx.closePath();}
      else if(shape==='Rounded square')ctx.roundRect(u-r,v-r,size,size,r*.55);
      else ctx.rect(u-r,v-r,size,size);
    }
    ctx.fill();
    return;
  }
  const text=symbolFor(glyph,ramp);
  if(weight===100){ctx.fillText(text,cx,cy,glyphWidth*1.04);return;}
  ctx.save();
  ctx.globalAlpha=Math.min(1,weight/100);
  ctx.fillText(text,cx,cy,glyphWidth*1.04);
  if(weight>100){
    ctx.strokeStyle=ctx.fillStyle;
    ctx.lineWidth=glyphWidth*(weight-100)/800;
    ctx.strokeText(text,cx,cy,glyphWidth*1.04);
  }
  ctx.restore();
}
