import { geometry } from './geometry.ts';
import type { BrailleImage, Background } from './types.ts';
// Copyright (c) 2026 Alex (Undefined6799)
import {FONT_FAMILY, symbolFor, paintGlyph, type GlyphStyle} from './font.ts';
export const BACKGROUNDS=Object.freeze({transparent:null,dark:'#1f1f1f',light:'#f7f7f5'});

function validateResult(result: BrailleImage){
  const size = result?.glyphWidth ?? result?.cellWidth;
  geometry(size, {gapX:result?.cellWidth-size, gapY:result?.cellHeight-Math.round(size*1.6)});
  if(!result||!Number.isInteger(result.width)||!Number.isInteger(result.height)||result.width<1||result.height<1||result.width>1024||result.height>1024||result.columns!==Math.ceil(result.width/result.cellWidth)||result.rows!==Math.ceil(result.height/result.cellHeight)||!Array.isArray(result.cells)||result.cells.length!==result.columns*result.rows)throw new RangeError('Invalid Braille image.');
  result.cells.forEach((cell,index)=>{
    if(cell.row!==Math.floor(index/result.columns)||cell.column!==index%result.columns||typeof cell.glyph!=='string'||cell.glyph.length!==1||cell.glyph.charCodeAt(0)<0x2800||cell.glyph.charCodeAt(0)>0x28ff||!Array.isArray(cell.rgb)||cell.rgb.length!==3||cell.rgb.some(value=>!Number.isInteger(value)||value<0||value>255))throw new RangeError('Invalid Braille image cells.');
  });
}
export interface ExportOptions extends GlyphStyle {
  paper?:string; ink?:number; softness?:number; blend?:string;
  tones?:Float32Array;
  background?: Background; fontFamily?: string; scale?: number; measureGlyphWidth?: (glyph: string) => number; }
function validateOptions({background='transparent',fontFamily=FONT_FAMILY,scale=1,weight=100}: ExportOptions={}){
  if(!Number.isFinite(weight)||weight<50||weight>260)throw new RangeError('Invalid glyph style.');
  if(!Object.hasOwn(BACKGROUNDS,background))throw new RangeError('Choose a transparent, dark or light background.');
  if(typeof fontFamily!=='string'||!fontFamily.trim()||fontFamily.length>512)throw new RangeError('Choose a valid font family.');
  if(!Number.isFinite(scale)||scale<1||scale>4)throw new RangeError('Export scale must be between 1 and 4.');
  return {background,fontFamily,scale};
}

function composite(ctx:CanvasRenderingContext2D,options:ExportOptions,scale:number){
  ctx.globalAlpha=(options.ink??100)/100;
  ctx.globalCompositeOperation=options.blend==='Multiply'?'multiply':options.blend==='Screen'?'screen':options.blend==='Overlay'?'overlay':'source-over';
  if(options.softness)ctx.filter=`blur(${options.softness*scale/100}px)`;
}

// Apply effects to the assembled ink layer to avoid seams between canvas bands.

export function drawBraille(canvas: HTMLCanvasElement,result: BrailleImage,options: ExportOptions={}){
  validateResult(result);const {background,fontFamily,scale}=validateOptions(options);
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('This browser cannot draw the picture.');
  canvas.width=Math.round(result.width*scale);canvas.height=Math.round(result.height*scale);
  ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,result.width,result.height);
  const base=options.paper??BACKGROUNDS[background];
  if(base){ctx.fillStyle=base;ctx.fillRect(0,0,result.width,result.height);}
  if(options.softness || (options.ink??100)!==100 || (options.blend && options.blend!=='Normal')){
    const layer=drawBraille(document.createElement('canvas'),result,{...options,background:'transparent',paper:undefined,ink:100,softness:0,blend:'Normal'});
    composite(ctx,options,scale);
    ctx.drawImage(layer,0,0,result.width,result.height);
    return canvas;
  }
  const {cellWidth,cellHeight,glyphWidth=cellWidth}=result;
  // Bound the number of clipped text operations in one Canvas recording.
  // Long recordings can lose the remaining glyphs when a browser flushes mid-clip.
  const bandRows = 8;
  const band = result.rows > bandRows && Number.isInteger(scale) ? document.createElement('canvas') : null;
  const ink = band ? band.getContext('2d') : ctx;
  if (!ink) throw new Error('This browser cannot draw the characters.');
  for(let row=0;row<result.rows;row+=band ? bandRows : result.rows){
    const top = row*cellHeight;
    if (band) {
      band.width = canvas.width;
      band.height = Math.min(bandRows*cellHeight,result.height-top)*scale;
      ink.setTransform(scale,0,0,scale,0,0);
    }
    ink.font=`${geometry(glyphWidth).fontSize}px ${fontFamily}`;
    ink.textAlign='center';
    ink.textBaseline='middle';
    const end = band ? Math.min((row+bandRows)*result.columns,result.cells.length) : result.cells.length;
    for(let i=row*result.columns;i<end;i++){
      const cell = result.cells[i];
      if(cell.glyph==='⠀')continue;
      const x=cell.column*cellWidth,y=cell.row*cellHeight-top;
      ink.save();
      ink.beginPath();
      ink.rect(x,y,cellWidth,cellHeight);
      ink.clip();
      ink.fillStyle=`rgb(${cell.rgb.join(',')})`;
      paintGlyph(ink,cell.glyph,x,y,cellWidth,cellHeight,options,glyphWidth,options.tones?.[i]);
      ink.restore();
    }
    if (band) ctx.drawImage(band,0,top,result.width,band.height/scale);
  }
  return canvas;
}

export async function exportPNG(result: BrailleImage,options: ExportOptions={}): Promise<Blob>{
  const canvas=drawBraille(document.createElement('canvas'),result,options);
  return encodePNG(canvas);
}

export function encodePNG(canvas: HTMLCanvasElement): Promise<Blob>{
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
export function exportSVG(result: BrailleImage,options: ExportOptions & {dimensions?: {width:number; height:number}; cover?:boolean}={}){
  validateResult(result);const {background,fontFamily,scale}=validateOptions(options),{width,height,cellWidth,cellHeight,glyphWidth=cellWidth}=result;
  if(options.measureGlyphWidth!==undefined&&typeof options.measureGlyphWidth!=='function')throw new TypeError('Glyph measurement must be a function.');
  const measure=options.measureGlyphWidth??glyphMeasurer(geometry(glyphWidth).fontSize,fontFamily),compression=new Map<string, number>();
  const size=options.dimensions ?? {width:Math.round(width*scale),height:Math.round(height*scale)};
  if([size.width,size.height].some(value=>!Number.isInteger(value)||value<1||value>4096))throw new RangeError('Invalid SVG dimensions.');
  const aspect=options.cover ? ' preserveAspectRatio="xMidYMid slice"' : '';
  const svg=[`<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${width} ${height}"${aspect}>`,`<title>Braille image</title><desc>Unicode Braille character art. Text appearance depends on the viewer having the font: ${xml(fontFamily)}.</desc>`];
  if(options.paper || BACKGROUNDS[background])svg.push(`<rect width="${width}" height="${height}" fill="${xml(options.paper??BACKGROUNDS[background])}"/>`);
  const weight = options.weight ?? 100;
  const style = weight>100 ? ` stroke-width="${glyphWidth*(weight-100)/800}"` : ` opacity="${weight/100}"`;
  svg.push(`<g${style} font-family="${xml(fontFamily)}" font-size="${geometry(glyphWidth).fontSize}" text-anchor="middle" dominant-baseline="central">`);
  for(const cell of result.cells){
    const symbol=symbolFor(cell.glyph,options.ramp);
    if(symbol==='⠀'||symbol===' ')continue;
    const x=cell.column*cellWidth,y=cell.row*cellHeight;
    if(!compression.has(symbol)){
      const advance=measure(symbol);
      if(!Number.isFinite(advance)||advance<=0)throw new RangeError('The font returned invalid glyph metrics.');
      compression.set(symbol,Math.min(1,glyphWidth*1.04/advance));
    }
    // Nested SVG viewports clip each text cell, as the Canvas drawing does.
    // Canvas maxWidth compresses wide glyphs; it never stretches narrower ones.
    svg.push(`<svg x="${x}" y="${y}" width="${Math.min(cellWidth,width-x)}" height="${Math.min(cellHeight,height-y)}" overflow="hidden"><g transform="translate(${cellWidth/2} ${cellHeight/2}) scale(${compression.get(symbol)} 1)"><text${weight>100 ? ` stroke="rgb(${cell.rgb.join(',')})"` : ''} x="0" y="0" fill="rgb(${cell.rgb.join(',')})">${xml(symbol)}</text></g></svg>`);
  }
  svg.push('</g></svg>');return new Blob([svg.join('')],{type:'image/svg+xml;charset=utf-8'});
}

// A quadrant spans two vertically adjacent Braille dots. Preserve exact
// edges when possible, and use shades for mixed cells. All marks come
// from the existing eight bits, with no source pixels or styling required.
const contrastGlyphs=Array.from({length:256},(_,bits)=>{
  const count=bits.toString(2).replaceAll('0','').length;
  if(count===1)return bits&0x1b ? "'" : '.';
  const pairs=[0x03,0x18,0x44,0xa0];
  let mask=0;
  for(const [index,pair] of pairs.entries()){
    const marked=bits&pair;
    if(marked===pair)mask|=1<<index;
    else if(marked)return '  ░░▒▒▓▓█'[count];
  }
  return ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'[mask];
});

export function characterGrid(result: BrailleImage,ramp?:string[],highContrast=false){
  validateResult(result);const lines=[];
  const blocks=highContrast && !ramp?.length;
  for(let row=0;row<result.rows;row++){
    const cells=result.cells.slice(row*result.columns,(row+1)*result.columns);
    lines.push(cells.map(({glyph})=>blocks?contrastGlyphs[glyph.charCodeAt(0)-0x2800]:symbolFor(glyph,ramp)).join(''));
  }
  return lines.join('\n');
}

export function exportText(result: BrailleImage,ramp?:string[],highContrast=false){
  return new Blob([characterGrid(result,ramp,highContrast)],{type:'text/plain;charset=utf-8'});
}

/** User filenames are download hints only; they never become URLs, markup or file paths. */
export function downloadBlob(blob: Blob,filename='braille-art.png'){
  if(!(blob instanceof Blob))throw new TypeError('Choose a generated file to download.');
  const safe=String(filename).replace(/[^a-zA-Z0-9_.-]/g,'-').replace(/^\.+/,'').slice(0,120)||'braille-art';
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=safe;link.hidden=true;document.body.append(link);
  try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}


// Render the text above display resolution so fractional dot edges survive reduction.
export function drawAvatar(canvas: HTMLCanvasElement, result: BrailleImage, options: ExportOptions & {size?:number;cover?:boolean} = {}) {
  const {width, height} = result;
  const ink = drawBraille(document.createElement('canvas'), result, {...options,ink:100,blend:"Normal",softness:0,paper:undefined,background:"transparent",scale:4});
  const side = options.cover===false ? Math.max(width,height) : Math.min(width,height);
  const x = (width - side) / 2, y = (height - side) / 2;
  const size = options.size ?? 460;
  if (!Number.isInteger(size) || size<1 || size>4096) throw new RangeError('Invalid avatar resolution.');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the avatar.');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = options.paper ?? BACKGROUNDS.dark;
  ctx.fillRect(0, 0, size, size);
  const sx=Math.max(0,x), sy=Math.max(0,y);
  const sw=width-2*sx, sh=height-2*sy;
  const dx=Math.max(0,-x)*size/side, dy=Math.max(0,-y)*size/side;
  const dw=sw*size/side, dh=sh*size/side;
  ctx.filter='none';
  composite(ctx,options,size/side);
  ctx.drawImage(ink,sx*4,sy*4,sw*4,sh*4,dx,dy,dw,dh);
}
