// Copyright (c) 2026 Alex (Undefined6799)
export const FONT_FAMILY='"Braille Art", "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", monospace';
export interface FontMasks { masks: Float32Array[]; cellWidth: number; cellHeight: number; fontFamily: string; }
const cache=new Map<string, FontMasks>();

/** Calibrate actual glyph coverage at the same size and alignment used for drawing. */
export async function buildFontMasks(characterSize: number,fontFamily=FONT_FAMILY): Promise<FontMasks>{
  if(!Number.isInteger(characterSize)||characterSize<4||characterSize>12)throw new RangeError('Character size must be between 4 and 12.');
  if(typeof fontFamily!=='string'||!fontFamily.trim()||fontFamily.length>512)throw new RangeError('Choose a valid font family.');
  const cellWidth=characterSize,cellHeight=Math.round(characterSize*1.6),fontSize=cellHeight*1.18;
  // Explicit load matters for a bundled font that has not yet been drawn on a canvas.
  if(document.fonts){await document.fonts.load(`${fontSize}px ${fontFamily}`,'⣿');await document.fonts.ready;}
  const key=`${characterSize}:${fontFamily}`;
  const cached=cache.get(key);if(cached)return cached;
  const scale=4,probe=document.createElement('canvas');probe.width=cellWidth*scale;probe.height=cellHeight*scale;
  const ctx=probe.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('This browser cannot prepare the Braille font.');
  ctx.scale(scale,scale);ctx.font=`${fontSize}px ${fontFamily}`;ctx.textAlign='center';ctx.textBaseline='middle';
  // Only alpha is measured, so the calibration colour does not affect output art.
  ctx.fillStyle='#000';
  const masks=[];
  for(let bits=0;bits<256;bits++){
    ctx.clearRect(0,0,cellWidth,cellHeight);ctx.fillText(String.fromCodePoint(0x2800+bits),cellWidth/2,cellHeight/2,cellWidth*1.04);
    const rgba=ctx.getImageData(0,0,probe.width,probe.height).data,mask=new Float32Array(cellWidth*cellHeight);
    for(let y=0;y<cellHeight;y++)for(let x=0;x<cellWidth;x++){
      let alpha=0;for(let sy=0;sy<scale;sy++)for(let sx=0;sx<scale;sx++)alpha+=rgba[((y*scale+sy)*probe.width+x*scale+sx)*4+3]/255;
      mask[y*cellWidth+x]=alpha/(scale*scale);
    }
    masks.push(mask);
  }
  if(masks[0].some(value=>value>0)||!masks[255].some(value=>value>0))throw new Error('This font does not support Braille characters. Try another browser.');
  const result={masks,cellWidth,cellHeight,fontFamily};cache.set(key,result);return result;
}
