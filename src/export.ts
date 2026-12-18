import type { BrailleImage, Background } from './types.ts';
// Copyright (c) 2026 Alex (Undefined6799)
import {FONT_FAMILY} from './font.ts';
const BACKGROUNDS=Object.freeze({transparent:null,dark:'#1f1f1f',light:'#f7f7f5'});

function validateResult(result: BrailleImage){
  if(!result||!Number.isInteger(result.width)||!Number.isInteger(result.height)||result.width<1||result.height<1||result.width>1024||result.height>1024||!Number.isInteger(result.cellWidth)||result.cellWidth<4||result.cellWidth>12||result.cellHeight!==Math.round(result.cellWidth*1.6)||result.columns!==Math.ceil(result.width/result.cellWidth)||result.rows!==Math.ceil(result.height/result.cellHeight)||!Array.isArray(result.cells)||result.cells.length!==result.columns*result.rows)throw new RangeError('Invalid Braille image.');
  result.cells.forEach((cell,index)=>{
    if(cell.row!==Math.floor(index/result.columns)||cell.column!==index%result.columns||typeof cell.glyph!=='string'||cell.glyph.length!==1||cell.glyph.charCodeAt(0)<0x2800||cell.glyph.charCodeAt(0)>0x28ff||!Array.isArray(cell.rgb)||cell.rgb.length!==3||cell.rgb.some(value=>!Number.isInteger(value)||value<0||value>255))throw new RangeError('Invalid Braille image cells.');
  });
}
export interface ExportOptions { background?: Background; fontFamily?: string; scale?: number; measureGlyphWidth?: (glyph: string) => number; }
function validateOptions({background='transparent',fontFamily=FONT_FAMILY,scale=1}: ExportOptions={}){
  if(!Object.hasOwn(BACKGROUNDS,background))throw new RangeError('Choose a transparent, dark or light background.');
  if(typeof fontFamily!=='string'||!fontFamily.trim()||fontFamily.length>512)throw new RangeError('Choose a valid font family.');
  if(!Number.isFinite(scale)||scale<1||scale>4)throw new RangeError('Export scale must be between 1 and 4.');
  return {background,fontFamily,scale};
}

/** Draw actual text glyphs; never substitute painted circles for Unicode characters. */
export function drawBraille(canvas: HTMLCanvasElement,result: BrailleImage,options: ExportOptions={}){
  validateResult(result);const {background,fontFamily,scale}=validateOptions(options);
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('This browser cannot draw the picture.');
  canvas.width=Math.round(result.width*scale);canvas.height=Math.round(result.height*scale);
  ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,result.width,result.height);
  if(BACKGROUNDS[background]){ctx.fillStyle=BACKGROUNDS[background];ctx.fillRect(0,0,result.width,result.height);}
  const {cellWidth,cellHeight}=result;
  ctx.font=`${cellHeight*1.18}px ${fontFamily}`;ctx.textAlign='center';ctx.textBaseline='middle';
  for(const cell of result.cells){
    if(cell.glyph==='⠀')continue;
    const x=cell.column*cellWidth,y=cell.row*cellHeight;
    ctx.save();ctx.beginPath();ctx.rect(x,y,cellWidth,cellHeight);ctx.clip();ctx.fillStyle=`rgb(${cell.rgb.join(',')})`;ctx.fillText(cell.glyph,x+cellWidth/2,y+cellHeight/2,cellWidth*1.04);ctx.restore();
  }
  return canvas;
}

export async function exportPNG(result: BrailleImage,options: ExportOptions={}): Promise<Blob>{
  const canvas=drawBraille(document.createElement('canvas'),result,options);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG export failed. Try again.')),'image/png'));
}
const xml=(value: unknown)=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');

function glyphMeasurer(fontSize: number,fontFamily: string){
  let context: CanvasRenderingContext2D | null | undefined;
  return (glyph: string)=>{
    if(!context){
      if(typeof document==='undefined')throw new Error('SVG export needs browser font metrics or a measureGlyphWidth function.');
      context=document.createElement('canvas').getContext('2d');
      if(!context)throw new Error('This browser cannot measure the Braille font.');
      context.font=`${fontSize}px ${fontFamily}`;
    }
    return context.measureText(glyph).width;
  };
}

/**
 * SVG keeps editable text and requires the same font in its viewer.
 * Optional measureGlyphWidth(glyph) supplies real font advances for non-browser callers.
 */
export function exportSVG(result: BrailleImage,options: ExportOptions={}){
  validateResult(result);const {background,fontFamily,scale}=validateOptions(options),{width,height,cellWidth,cellHeight}=result;
  if(options.measureGlyphWidth!==undefined&&typeof options.measureGlyphWidth!=='function')throw new TypeError('Glyph measurement must be a function.');
  const measure=options.measureGlyphWidth??glyphMeasurer(cellHeight*1.18,fontFamily),compression=new Map<string, number>();
  const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width*scale)}" height="${Math.round(height*scale)}" viewBox="0 0 ${width} ${height}">`,`<title>Braille image</title><desc>Unicode Braille character art. Text appearance depends on the viewer having the font: ${xml(fontFamily)}.</desc>`];
  if(BACKGROUNDS[background])svg.push(`<rect width="${width}" height="${height}" fill="${BACKGROUNDS[background]}"/>`);
  svg.push(`<g font-family="${xml(fontFamily)}" font-size="${cellHeight*1.18}" text-anchor="middle" dominant-baseline="central">`);
  for(const cell of result.cells){
    if(cell.glyph==='⠀')continue;
    const x=cell.column*cellWidth,y=cell.row*cellHeight;
    if(!compression.has(cell.glyph)){
      const advance=measure(cell.glyph);
      if(!Number.isFinite(advance)||advance<=0)throw new RangeError('The font returned invalid glyph metrics.');
      compression.set(cell.glyph,Math.min(1,cellWidth*1.04/advance));
    }
    // Nested SVG viewports clip each text cell, as the Canvas drawing does.
    // Canvas maxWidth compresses wide glyphs; it never stretches narrower ones.
    svg.push(`<svg x="${x}" y="${y}" width="${Math.min(cellWidth,width-x)}" height="${Math.min(cellHeight,height-y)}" overflow="hidden"><g transform="translate(${cellWidth/2} ${cellHeight/2}) scale(${compression.get(cell.glyph)} 1)"><text x="0" y="0" fill="rgb(${cell.rgb.join(',')})">${cell.glyph}</text></g></svg>`);
  }
  svg.push('</g></svg>');return new Blob([svg.join('')],{type:'image/svg+xml;charset=utf-8'});
}

export function exportText(result: BrailleImage){
  validateResult(result);const lines=[];
  for(let row=0;row<result.rows;row++)lines.push(result.cells.slice(row*result.columns,(row+1)*result.columns).map(cell=>cell.glyph).join(''));
  return new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'});
}

/** User filenames are download hints only; they never become URLs, markup or file paths. */
export function downloadBlob(blob: Blob,filename='braille-art.png'){
  if(!(blob instanceof Blob))throw new TypeError('Choose a generated file to download.');
  const safe=String(filename).replace(/[^a-zA-Z0-9_.-]/g,'-').replace(/^\.+/,'').slice(0,120)||'braille-art';
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=safe;link.hidden=true;document.body.append(link);
  try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
