import type {InkMode} from './contrast.ts';
import type { Spacing } from './geometry.ts';
// Copyright (c) 2026 Alex (Undefined6799)
export type RGB = [number, number, number];
export type ShadeLevels = 4 | 8 | 16 | 32 | 64 | 128 | 256 | 'continuous';
export type Theme = 'dark' | 'light';
export type Background = 'transparent' | Theme;
export type ExportFormat = 'avatar' | 'png' | 'svg' | 'text';
export interface DensityOptions {
  algorithm:string; density:number; minimum:number; maximum:number; adaptive:number;
}
export interface RenderInput extends Spacing {
  includeSamples?: boolean;
  detailPixels?: Uint8ClampedArray;
  rgba: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  inkMode?: InkMode;
  tuning?: DensityOptions;
  characterSize?: number; dither?: number;
  shadeLevels?: ShadeLevels;
  colorStrength?: number;
  theme?: Theme;
  masks: ArrayLike<ArrayLike<number>>;
}
export interface BrailleCell { row: number; column: number; glyph: string; rgb: RGB; dotCount: number; }
export interface BrailleImage {
  samples?: Float32Array;
  darkText?: {samples:Float32Array;glyphs:string};
  reverseText?: {samples:Float32Array;glyphs:string;darkPaper:boolean};
  width: number; height: number; columns: number; rows: number;
  glyphWidth?: number; cellWidth: number; cellHeight: number; cells: BrailleCell[]; text: string;
}
export interface RenderRequest { id: number; type: 'render'; input: RenderInput; textInput?: RenderInput; }
export type RenderResponse = { id: number; type: 'result'; result: BrailleImage; textResult?:BrailleImage } | { id: number; type: 'error'; message: string };
export const SHADE_LEVELS: readonly ShadeLevels[] = [4,8,16,32,64,128,256,'continuous'];
export function isShadeLevels(value: unknown): value is ShadeLevels { return SHADE_LEVELS.some(level => level === value); }
export function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null; }
function isNumbers(value: unknown): value is ArrayLike<number> {
  if (ArrayBuffer.isView(value)) return !(value instanceof DataView || value instanceof BigInt64Array || value instanceof BigUint64Array);
  if (!isRecord(value) || typeof value.length !== 'number' || !Number.isSafeInteger(value.length) || value.length < 0) return false;
  for (let index = 0; index < value.length; index++) if (typeof value[index] !== 'number') return false;
  return true;
}
function isMasks(value: unknown): value is ArrayLike<ArrayLike<number>> {
  if (!isRecord(value) || value.length !== 256) return false;
  for (let index = 0; index < 256; index++) if (!isNumbers(value[index])) return false;
  return true;
}
export function isRenderInput(value: unknown): value is RenderInput {
  if (!isRecord(value)) return false;
  return (value.rgba instanceof Uint8Array || value.rgba instanceof Uint8ClampedArray)
    && typeof value.width === 'number' && typeof value.height === 'number'
    && (value.characterSize === undefined || typeof value.characterSize === 'number')
    && (value.detailPixels===undefined || value.detailPixels instanceof Uint8ClampedArray)
    && (value.includeSamples===undefined || typeof value.includeSamples==='boolean')
    && (value.inkMode===undefined || value.inkMode==='auto' || value.inkMode==='shadows' || value.inkMode==='highlights')
    && (value.tuning === undefined || (isRecord(value.tuning) && typeof value.tuning.algorithm === 'string'
      && typeof value.tuning.minimum === 'number' && typeof value.tuning.maximum === 'number'
      && typeof value.tuning.density === 'number' && typeof value.tuning.adaptive === 'number'))
    && (value.gapX === undefined || typeof value.gapX === 'number')
    && (value.gapY === undefined || typeof value.gapY === 'number')
    && (value.dither === undefined || typeof value.dither === "number")
    && (value.shadeLevels === undefined || isShadeLevels(value.shadeLevels))
    && (value.colorStrength === undefined || typeof value.colorStrength === 'number')
    && (value.theme === undefined || value.theme === 'dark' || value.theme === 'light')
    && isMasks(value.masks);
}
function isRGB(value: unknown): value is RGB {
  if (!Array.isArray(value) || value.length !== 3) return false;
  const values: unknown[] = value;
  return values.every(channel => typeof channel === 'number' && Number.isInteger(channel) && channel >= 0 && channel <= 255);
}
function isCell(value: unknown): value is BrailleCell {
  return isRecord(value) && typeof value.row === 'number' && typeof value.column === 'number'
    && typeof value.glyph === 'string' && value.glyph.length === 1 && value.glyph >= '\u2800' && value.glyph <= '\u28ff'
    && isRGB(value.rgb) && typeof value.dotCount === 'number';
}
export function isBrailleImage(value: unknown): value is BrailleImage {
  return isRecord(value) && typeof value.width === 'number' && typeof value.height === 'number'
    && typeof value.columns === 'number' && typeof value.rows === 'number' && typeof value.cellWidth === 'number'
    && (value.glyphWidth === undefined || typeof value.glyphWidth === 'number')
    && typeof value.cellHeight === 'number' && typeof value.text === 'string'
    && (value.samples===undefined || (value.samples instanceof Float32Array && value.samples.length===value.rows*value.columns*8))
    && (value.reverseText===undefined || (isRecord(value.reverseText) && typeof value.reverseText.darkPaper==='boolean'))
    && [value.darkText,value.reverseText].every(grid=>grid===undefined || (isRecord(grid)
      && grid.samples instanceof Float32Array && grid.samples.length===Number(value.columns)*Number(value.rows)*8
      && typeof grid.glyphs==='string' && grid.glyphs.length===Number(value.columns)*Number(value.rows)
      && /^[\u2800-\u28ff]*$/.test(grid.glyphs)))
    && Array.isArray(value.cells) && value.cells.every(isCell);
}
export function isRenderResponse(value: unknown): value is RenderResponse {
  return isRecord(value) && Number.isSafeInteger(value.id) && typeof value.id === 'number' && value.id >= 0
    && ((value.type === 'result' && isBrailleImage(value.result) && (value.textResult===undefined || isBrailleImage(value.textResult))) || (value.type === 'error' && typeof value.message === 'string'));
}
