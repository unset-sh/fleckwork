export const sliders = [
  ['diameter','Dot size',30,160],
  ['softness','Dot softness',0,100],
  ['variable','Variable dot size',0,100],
  ['weight', 'Dot weight', 50, 260],
  ['gapX', 'Horizontal spacing', -1, 6],
  ['gapY', 'Vertical spacing', -1, 6],
  ['exposure','Exposure',-30,30],
  ['gamma','Gamma',30,250],
  ['shadows','Shadows',-100,100],
  ['highlights','Highlights',-100,100],
  ['black','Black point',0,49],
  ['white','White point',51,100],
  ['vibrance','Vibrance',-100,100],
  ['temperature','Temperature',-100,100],
  ['noise','Noise reduction',0,100],
  ['contrast', 'Contrast', 50, 200],
  ['brightness', 'Brightness', -50, 50],
  ['saturation', 'Saturation', 0, 200],
  ['edges', 'Edge enhancement', 0, 100],
  ['density','Density curve',25,300],
  ['minimum','Minimum density',0,100],
  ['maximum','Maximum density',0,100],
  ['adaptive','Adaptive detail',0,100],
  ['offsetX','Horizontal offset',-6,6],
  ['offsetY','Vertical offset',-6,6],
  ['dither', 'Dithering strength', 0, 100],
  ['ink','Character opacity',0,100],
  ['levels','Palette colours',2,16],
] as const;

export type Settings = Record<typeof sliders[number][0], number>;
export const initial: Settings = {
  diameter:100, softness:0, variable:0, exposure:0, gamma:100, shadows:0, highlights:0, black:0,
  white:100, vibrance:0, temperature:0, noise:0, density:100, minimum:0, maximum:100,
  adaptive:0, offsetX:0, offsetY:0, ink:100, levels:5,
  weight: 100, gapX: 0, gapY: 0, contrast: 100, brightness: 0, saturation: 100, edges: 0, dither: 100,
};

// Apply tone and a four-neighbour unsharp mask to a fresh working copy.
export function adjustPhoto(src: Uint8ClampedArray, width: number, settings: Settings) {
  const {contrast, brightness, saturation, edges} = settings;
  const out = src.slice();
  if (contrast === 100 && !brightness && saturation === 100 && !edges) return out;
  const stride = width * 4;
  for (let i = 0; i < src.length; i += 4) {
    const gray = 0.2126*src[i] + 0.7152*src[i+1] + 0.0722*src[i+2];
    for (let c = 0; c < 3; c++) {
      const j = i+c;
      let value = gray + (src[j]-gray)*saturation/100;
      if (edges) {
        let detail = 0;
        for (const offset of [-4,4,-stride,stride]) {
          if ((offset === -4 && i%stride === 0) || (offset === 4 && i%stride === stride-4)) continue;
          const neighbour = i+offset;
          if (src[neighbour+3]) detail += (src[j]-src[j+offset])*src[neighbour+3]/255;
        }
        value += detail*edges/200;
      }
      out[j] = (value-128)*contrast/100 + 128 + brightness*2.55;
    }
  }
  return out;
}
