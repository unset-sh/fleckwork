export interface Spacing { gapX?: number; gapY?: number }

export function geometry(size: number, {gapX=0,gapY=0}: Spacing = {}) {
  if (!Number.isInteger(size) || size<4 || size>12) throw new RangeError('Invalid character size.');
  for (const gap of [gapX,gapY]) {
    if (!Number.isInteger(gap) || gap < -1 || gap > 6) throw new RangeError('Invalid character spacing.');
  }
  const glyphHeight = Math.round(size*1.6);
  return {cellWidth:size+gapX, cellHeight:glyphHeight+gapY, fontSize:glyphHeight*1.18};
}
