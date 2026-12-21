import {inkMap} from './contrast.ts';
import { geometry } from './geometry.ts';
import type { RenderInput, DensityOptions, BrailleImage, RGB, Theme } from './types.ts';
/**
 * Copyright (c) 2026 Alex (Undefined6799)
 * Selected Braille image renderer: fixed density shoulder 0.65, original source guard,
 * fractional-area sampling, global serpentine diffusion and source-dependent RGB ink.
 * No network, environment, clock, font lookup or browser dependency in this module.
 */
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const BIT_ROWS = [[0, 3], [1, 4], [2, 5], [6, 7]];
const CHARACTER_FORMULA = Object.freeze({minimumExpectedDots:1,strongRegionProbability:0.5});
const SHADES = [4,8,16,32,64,128,256];

/**
 * Convert bounded source RGBA into a complete, row-major grid.
 * Alpha is applied once independently in geometry selection and ink fitting;
 * it is never baked into the source buffer or applied again while drawing.
 */
export function renderBraille({includeSamples,detailPixels,rgba,width,height,inkMode,characterSize=4,gapX=0,gapY=0,tuning,dither=100,shadeLevels=256,colorStrength=100,theme='dark',masks}: RenderInput): BrailleImage {
  if (!(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray) || !Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width>1024 || height>1024 || rgba.length!==width*height*4) throw new RangeError('Image dimensions must be between 1 and 1024 pixels.');
  if (!Number.isFinite(dither)||dither<0||dither>100) throw new RangeError("Invalid dithering strength.");
  if (!Number.isInteger(characterSize)||characterSize<4||characterSize>12) throw new RangeError('Character size must be between 4 and 12.');
  if (shadeLevels!=='continuous'&&!SHADES.includes(shadeLevels)) throw new RangeError('Choose a supported shade count.');
  if (!Number.isFinite(colorStrength)||colorStrength<0||colorStrength>100) throw new RangeError('Colour strength must be between 0 and 100.');
  if (theme!=='dark'&&theme!=='light') throw new RangeError('Choose dark or light ink.');
  if (!masks||masks.length!==256) throw new RangeError('All 256 actual-font masks are required.');
  const {cellWidth,cellHeight}=geometry(characterSize,{gapX,gapY}),grayLevels=shadeLevels==='continuous'?undefined:shadeLevels;
  const detail=includeSamples && inkMode ? detailPixels : undefined;
  const scale=detail ? Math.sqrt(detail.length/rgba.length) : 1;
  const w=width*scale,h=height*scale;
  if(detail && (!Number.isInteger(scale)||scale<2||scale>4||w>1024||h>1024))throw new RangeError('Invalid text sample resolution.');
  const light=includeSamples && inkMode==='auto' ? new Float32Array(w*h) : undefined;
  const reverse=light ? {tones:new Float32Array(w*h),darkPaper:false} : undefined;
  const data=inkMode ? inkMap(rgba,width,height,inkMode,detail?undefined:light,detail?undefined:reverse) : Float32Array.from({length:width*height},(_,i)=>Math.max(rgba[i*4],rgba[i*4+1],rgba[i*4+2])/255*(rgba[i*4+3]/255));
  const grid=renderDensityGrid({data,width,height,cellWidth,cellHeight,masks,tuning,dither,grayLevels,coverage:inkMode?rgba:undefined});
  const sampleText=(tones:Float32Array)=>sampleDensity({data:tones,width:w,height:h,
    cellWidth:cellWidth*scale,cellHeight:cellHeight*scale,coverage:detail??rgba,
    tuning,grayLevels},grid.metrics.fullMaskCoverage);
  const samples=detail && inkMode ? sampleText(inkMap(detail,w,h,inkMode,light,reverse)) : grid.probabilities;
  const reverseSamples=reverse && sampleText(reverse.tones);
  const reverseText=reverse && reverseSamples && {
    darkPaper:reverse.darkPaper,samples:reverseSamples,
    glyphs:ditherText(reverseSamples,grid.columns,grid.rows,dither,tuning)
  };
  let darkText:BrailleImage['darkText'];
  if(light){
    const positive=sampleText(light);
    darkText={samples:positive,glyphs:ditherText(positive,grid.columns,grid.rows,dither,tuning)};
  }
  const cells=grid.cells.map((cell): BrailleImage['cells'][number]=>{
    const patch=new Uint8ClampedArray(cellWidth*cellHeight*4);
    for(let y=0;y<cellHeight;y++)for(let x=0;x<cellWidth;x++){
      const sx=cell.column*cellWidth+x,sy=cell.row*cellHeight+y,target=(y*cellWidth+x)*4;
      if(sx<width&&sy<height)for(let channel=0;channel<4;channel++)patch[target+channel]=rgba[(sy*width+sx)*4+channel];
    }
    const color=cell.brailleBits?fitJointColor({cell,rgba:patch,width:cellWidth,height:cellHeight,fullMaskCoverage:grid.metrics.fullMaskCoverage,theme,colorStrength:colorStrength/100,grayLevels}):null;
    // A black subject still needs visible ink when drawn on a dark canvas.
    const rgb:RGB=[0,0,0];
    if(color)for(let c=0;c<3;c++){
      const value=color.fgRGB[c];
      rgb[c]=Math.round(255*(!inkMode ? value : theme==='dark' ? .52+.48*value : .62*value));
    }
    return {row:cell.row,column:cell.column,glyph:cell.glyph,rgb,dotCount:cell.metrics.dotCount};
  });
  const lines=[];
  for(let row=0;row<grid.rows;row++)lines.push(cells.slice(row*grid.columns,(row+1)*grid.columns).map(cell=>cell.glyph).join(''));
  return {...(includeSamples?{samples}:{}),...(darkText?{darkText}:{}),...(reverseText?{reverseText}:{}),...(gapX || gapY ? {glyphWidth:characterSize} : {}),width,height,columns:grid.columns,rows:grid.rows,cellWidth,cellHeight,cells,text:lines.join('\n')};
}
function readMask(glyph: string,width: number,height: number,masks: RenderInput['masks']) {
  const mask = masks?.[glyph.charCodeAt(0)-0x2800];
  if (!mask || mask.length !== width*height || Array.from(mask).some(value=>!Number.isFinite(value)||value<0||value>1)) throw new RangeError('Valid font masks are required for all Braille glyphs.');
  return Float32Array.from(mask);
}
interface DensityInput { coverage?: RenderInput['rgba']; tuning?:DensityOptions; dither: number; data: Float32Array; width: number; height: number; cellWidth: number; cellHeight: number; masks: RenderInput['masks']; grayLevels: number | undefined; }
interface DensityCell { row: number; column: number; glyph: string; brailleBits: number; mask: Float32Array; metrics: { dotCount: number }; }
function sampleDensity({data,width,height,cellWidth,cellHeight,coverage,tuning,grayLevels}:Omit<DensityInput,'masks'|'dither'>,fullMaskCoverage:number){
  const columns=Math.ceil(width/cellWidth),rows=Math.ceil(height/cellHeight);
  const dotWidth=columns*2,dotHeight=rows*4;
  const baselineCalibration = 0.9 * fullMaskCoverage * 1.15;
  const calibration = 0.65;
  const probabilities = new Float32Array(dotWidth * dotHeight);
  const occupied = coverage && tuning?.minimum ? new Uint8Array(probabilities.length) : null;
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    const sums = new Float64Array(8);
    const counts = new Float64Array(8);
    for (let dr = 0; dr < 4; dr += 1) for (let dc = 0; dc < 2; dc += 1) {
      const left = dc * cellWidth / 2, right = (dc + 1) * cellWidth / 2;
      const top = dr * cellHeight / 4, bottom = (dr + 1) * cellHeight / 4;
      const index = dr * 2 + dc;
      for (let y = Math.floor(top); y < Math.ceil(bottom); y += 1) for (let x = Math.floor(left); x < Math.ceil(right); x += 1) {
        const weight = Math.max(0, Math.min(right,x+1)-Math.max(left,x)) * Math.max(0,Math.min(bottom,y+1)-Math.max(top,y));
        const sx = column * cellWidth + x, sy = row * cellHeight + y;
        sums[index] += (sx < width && sy < height ? data[sy * width + sx] : 0) * weight;
        if(occupied && coverage && sx<width && sy<height && coverage[4*(sy*width+sx)+3]){
          occupied[(row*4+dr)*dotWidth+column*2+dc]=1;
        }
        counts[index] += weight;
      }
    }
    let sum = 0;
    let maximum = 0;
    for (let dr = 0; dr < 4; dr += 1) for (let dc = 0; dc < 2; dc += 1) {
      const index = dr * 2 + dc;
      const meanTone = sums[index] / counts[index];
      const tone = grayLevels === undefined ? meanTone : Math.round(meanTone * (grayLevels - 1)) / (grayLevels - 1);
      const probability = tone / (tone + calibration * (1 - tone) || 1);
      probabilities[(row * 4 + dr) * dotWidth + column * 2 + dc] = probability;
      sum += tone / (tone + baselineCalibration * (1 - tone) || 1);
      maximum = Math.max(maximum, tone / (tone + baselineCalibration * (1 - tone) || 1));
    }
    if (sum < CHARACTER_FORMULA.minimumExpectedDots && maximum < CHARACTER_FORMULA.strongRegionProbability) {
      for (let dr = 0; dr < 4; dr += 1) for (let dc = 0; dc < 2; dc += 1) probabilities[(row * 4 + dr) * dotWidth + column * 2 + dc] = 0;
    }
  }
  const {algorithm='Floyd–Steinberg',density=100,minimum=0,maximum=100,adaptive=0}=tuning??{};
  if (![density,minimum,maximum,adaptive].every(Number.isFinite) || density<25 || density>300 ||
      minimum<0 || maximum>100 || minimum>maximum || adaptive<0 || adaptive>100 ||
      !['Floyd–Steinberg','Atkinson','Ordered','None'].includes(algorithm)) throw new RangeError('Invalid density controls.');
  if (adaptive || minimum || maximum<100 || density!==100) {
    const source=probabilities.slice();
    for(let i=0;i<source.length;i++){
      if(occupied && !occupied[i])continue;
      const x=i%dotWidth, p=source[i];
      let tone=p**(density/100);
      if(adaptive){
        const left=x?source[i-1]:p, right=x+1<dotWidth?source[i+1]:p;
        const up=source[i-dotWidth]??p, down=source[i+dotWidth]??p;
        const mean=(left+right+up+down)/4;
        const edge=clamp((Math.max(left,right,up,down,p)-Math.min(left,right,up,down,p))*4);
        // Reduce texture in flat regions and sharpen transitions at silhouettes.
        tone+=adaptive/100*((p-mean)*(1.6*edge-.5)-.38*p*(1-edge));
      }
      probabilities[i]=Math.max(minimum/100,Math.min(maximum/100,tone));
    }
  }
  return probabilities;
}

function renderDensityGrid({ data, coverage, width, height, cellWidth = 4, cellHeight = 6, masks, tuning, dither, grayLevels }: DensityInput) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !data || data.length !== width * height) throw new RangeError('Invalid grayscale image dimensions.');
  if (!Number.isInteger(cellWidth) || !Number.isInteger(cellHeight) || cellWidth < 2 || cellHeight < 4) throw new RangeError('Cells must be at least2×4 integer samples.');
  if (grayLevels !== undefined && (!Number.isInteger(grayLevels) || grayLevels < 2 || grayLevels > 256)) throw new RangeError('grayLevels must be an integer from2to256.');
  for (const value of data) if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Grayscale data must be in [0,1].');
  const columns = Math.ceil(width / cellWidth);
  const rows = Math.ceil(height / cellHeight);
  const fullMask = readMask('⣿', cellWidth, cellHeight, masks);
  const fullMaskCoverage = fullMask.reduce((sum, value) => sum + value, 0) / fullMask.length;
  if (fullMaskCoverage <= 0) throw new RangeError('The selected font has no visible full Braille mask.');
  const probabilities=sampleDensity({data,width,height,cellWidth,cellHeight,coverage,tuning,grayLevels},fullMaskCoverage);
  const glyphs=ditherText(probabilities,columns,rows,dither,tuning);
  const maskCache = new Map([['⣿', fullMask]]);
  const cells: DensityCell[] = [];
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    const glyph=glyphs[row*columns+column];
    const bits=glyph.charCodeAt(0)-0x2800;
    let dotCount=0;
    for(let n=bits;n;n&=n-1)dotCount++;
    if (!maskCache.has(glyph)) maskCache.set(glyph, readMask(glyph, cellWidth, cellHeight, masks));
    const mask = maskCache.get(glyph);
    if (!mask) throw new Error('Missing calibrated glyph mask.');
    cells.push({row,column,glyph,brailleBits:bits,mask,metrics:{dotCount}});
  }
  return {columns,rows,cells,probabilities,metrics:{fullMaskCoverage}};
}


function ditherText(probabilities:Float32Array,columns:number,rows:number,dither:number,tuning?:DensityOptions){
  const dotWidth=columns*2,dotHeight=rows*4;
  const algorithm=tuning?.algorithm??'Floyd–Steinberg';
  const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  const marks = new Uint8Array(dotWidth * dotHeight);
  const errors = new Float32Array(dotWidth * dotHeight);
  // Serpentine bounded diffusion; mirrored weights on odd global dot rows.
  for (let y = 0; y < dotHeight; y += 1) {
    const direction = y % 2 === 0 ? 1 : -1;
    for (let step = 0; step < dotWidth; step += 1) {
      const x = direction === 1 ? step : dotWidth - 1 - step;
      const i = y * dotWidth + x;
      const tone = probabilities[i];
      if (tone <= 1 / 255) continue;
      if (tone >= 1 - 1 / 255) { marks[i] = 1; continue; }
      if (algorithm==='Ordered'||algorithm==='None'){
        const threshold=algorithm==='None'?.5:.5+(bayer[(y%4)*4+x%4]-7.5)/16*dither/100;
        marks[i]=Number(tone>=threshold);
        continue;
      }
      const adjusted = clamp(tone + errors[i]);
      const mark = Number(adjusted >= 0.5);
      marks[i] = mark;
      const error = (adjusted - mark) * (dither / 100);
      const next = x + direction;
      const back = x - direction;
      if(algorithm==='Atkinson'){
        const share=error/8;
        for(const dx of [direction,2*direction]) if(x+dx>=0&&x+dx<dotWidth) errors[i+dx]+=share;
        if(y+1<dotHeight)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&x+dx<dotWidth)errors[i+dotWidth+dx]+=share;
        if(y+2<dotHeight)errors[i+2*dotWidth]+=share;
        continue;
      }
      if (next >= 0 && next < dotWidth) errors[i + direction] += error * 7 / 16;
      if (y + 1 < dotHeight) {
        if (back >= 0 && back < dotWidth) errors[i + dotWidth - direction] += error * 3 / 16;
        errors[i + dotWidth] += error * 5 / 16;
        if (next >= 0 && next < dotWidth) errors[i + dotWidth + direction] += error / 16;
      }
    }
  }
  let glyphs='';
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    let bits=0;
    for(let dr=0;dr<4;dr++)for(let dc=0;dc<2;dc++){
      if(marks[(row*4+dr)*dotWidth+column*2+dc])bits|=1<<BIT_ROWS[dr][dc];
    }
    glyphs+=String.fromCharCode(0x2800+bits);
  }
  return glyphs;
}

function validateRGBA(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !rgba || rgba.length !== width * height * 4) throw new RangeError('RGBA dimensions must match.');
  for (const value of rgba) if (!Number.isFinite(value) || value < 0 || value > 255) throw new RangeError('RGBA channels must be finite bytes in [0,255].');
}

function fitJointColor({ cell, rgba, width, height, fullMaskCoverage, theme = 'dark', colorStrength = 1, grayLevels }: {cell: DensityCell; rgba: Uint8ClampedArray; width: number; height: number; fullMaskCoverage: number; theme: Theme; colorStrength: number; grayLevels: number | undefined}): {fgRGB: RGB} {
  validateRGBA(rgba, width, height);
  if (!cell?.mask || cell.mask.length !== width * height) throw new RangeError('Selected glyph mask must match cell dimensions.');
  if (!Number.isFinite(fullMaskCoverage) || fullMaskCoverage <= 0 || fullMaskCoverage > 1) throw new RangeError('Actual-font full mask coverage must be in (0,1].');
  if (theme !== 'dark' && theme !== 'light') throw new RangeError('Theme must be dark or light.');
  if (!Number.isFinite(colorStrength) || colorStrength < 0 || colorStrength > 1) throw new RangeError('Color strength must be in [0,1].');
  if (grayLevels !== undefined && (!Number.isInteger(grayLevels) || grayLevels < 2 || grayLevels > 256)) throw new RangeError('grayLevels must be an integer from2to256.');
  let weight = 0;
  let sourceValue = 0;
  const fitted = [0, 0, 0];
  for (let i = 0; i < cell.mask.length; i += 1) {
    const coverage = cell.mask[i];
    if (!Number.isFinite(coverage) || coverage < 0 || coverage > 1) throw new RangeError('Mask coverage must be in [0,1].');
    const alpha = rgba[i * 4 + 3] / 255;
    let value = 0;
    weight += coverage;
    for (let channel = 0; channel < 3; channel += 1) {
      const sample = rgba[i * 4 + channel] / 255 * alpha;
      fitted[channel] += coverage * sample;
      value = Math.max(value, sample);
    }
    sourceValue += coverage * value;
  }
  const peak = Math.max(...fitted);
  if (weight === 0 || peak === 0) return {fgRGB:[0,0,0]};
  sourceValue /= weight;
  const maskCoverage = weight / cell.mask.length;
  const compensation = Math.min(Math.sqrt(8), Math.sqrt(fullMaskCoverage / maskCoverage));
  const darkInkValue = Math.min(0.98, Math.sqrt(sourceValue) * compensation);
  const inkValue = theme === 'dark' ? darkInkValue : 1 - 0.85 * darkInkValue;
  const color = fitted.map(channel => clamp(channel / peak * inkValue));
  const gray = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
  const quantize = (channel: number) => grayLevels === undefined ? channel : Math.round(channel * (grayLevels - 1)) / (grayLevels - 1);
  const fgRGB = color.map(channel => quantize(gray + (channel - gray) * colorStrength));
  return {fgRGB: [fgRGB[0],fgRGB[1],fgRGB[2]]};
}
