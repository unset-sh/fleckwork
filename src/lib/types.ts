// Copyright (c) 2026 Alex (Undefined6799)
export type RGB = [number, number, number];
export type ShadeLevels = 4 | 8 | 16 | 32 | 64 | 128 | 256 | 'continuous';
export type Theme = 'dark' | 'light';
export type Background = 'transparent' | Theme;
export type ExportFormat = 'png' | 'svg' | 'text';
export interface RenderInput {
  rgba: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  characterSize?: number;
  shadeLevels?: ShadeLevels;
  colorStrength?: number;
  theme?: Theme;
  masks: ArrayLike<ArrayLike<number>>;
}
export interface BrailleCell { row: number; column: number; glyph: string; rgb: RGB; dotCount: number; }
export interface BrailleImage {
  width: number; height: number; columns: number; rows: number;
  cellWidth: number; cellHeight: number; cells: BrailleCell[]; text: string;
}
export interface RenderRequest { id: number; type: 'render'; input: RenderInput; }
export type RenderResponse = { id: number; type: 'result'; result: BrailleImage } | { id: number; type: 'error'; message: string };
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
    && typeof value.cellHeight === 'number' && typeof value.text === 'string'
    && Array.isArray(value.cells) && value.cells.every(isCell);
}
export function isRenderResponse(value: unknown): value is RenderResponse {
  return isRecord(value) && Number.isSafeInteger(value.id) && typeof value.id === 'number' && value.id >= 0
    && ((value.type === 'result' && isBrailleImage(value.result)) || (value.type === 'error' && typeof value.message === 'string'));
}
