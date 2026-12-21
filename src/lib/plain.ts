import type {BrailleImage} from './types.ts';

export const textModes=['ASCII','Extended Unicode','Hybrid','Blocks','Braille'] as const;
export const styles=['Balanced','Photographic','Illustrative'] as const;
export const fonts=['monospace','Menlo','Consolas','Courier New'] as const;
export type TextMode=typeof textModes[number];
export type TextStyle=typeof styles[number];
export type TextFont=typeof fonts[number];
export const fontStack=(font:TextFont)=>font==='monospace'?font:'"'+font+'", monospace';

const ascii=Array.from({length:95},(_,i)=>String.fromCharCode(32+i)).join('');
const extra='·•─│┌┐└┘┼╱╲╳═║╭╮╰╯◢◣◤◥◉●◆▴▾░▒▓█▀▄▌▐▁▂▃▅▆▇▏▎▍▘▝▖▗▚▞▙▛▜▟';
interface Glyph {char:string; density:number; shape:Float32Array}
const cache=new Map<string,Glyph[]>();

// Sample the preview font on the same 2 × 4 lattice as the image.
// Reject fallback boxes, empty glyphs and mismatched advances before scoring.
export function calibrate(font:TextFont,mode:TextMode){
  const key=font+mode;
  const cached=cache.get(key);
  if(cached)return cached;
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Cannot measure text.');
  const face='40px '+fontStack(font);
  ctx.font=face;
  const advance=ctx.measureText('M').width;
  const w=canvas.width=Math.round(advance/2)*2,h=canvas.height=40;
  ctx.font=face;
  ctx.textAlign='center';
  const raster=(char:string)=>{
    ctx.clearRect(0,0,w,h);
    ctx.fillText(char,w/2,32);
    return ctx.getImageData(0,0,w,h).data;
  };
  const missing=['\ufffd','\u0378','\uFFFF'].map(raster);
  const glyphs:Glyph[]=[];
  const dots=mode==='Hybrid' ? Array.from({length:255},(_,i)=>String.fromCharCode(0x2801+i)).join('') : '';
  const candidates=mode==='ASCII' ? ascii : ascii+extra+dots;
  for(const char of candidates){
    if(Math.abs(ctx.measureText(char).width-advance)>.25)continue;
    const pixels=raster(char);
    if(char!==' ' && missing.some(mask=>mask.every((v,i)=>v===pixels[i])))continue;
    const shape=new Float32Array(8);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      shape[2*Math.floor(y*4/h)+Math.floor(x*2/w)]+=pixels[4*(y*w+x)+3]*8/(255*w*h);
    }
    const density=shape.reduce((sum,n)=>sum+n,0)/8;
    if(!density && char!==' ')continue;
    for(let i=0;i<8;i++)shape[i]-=density;
    glyphs.push({char,density,shape});
  }
  const peak=Math.max(...glyphs.map(g=>g.density));
  for(const glyph of glyphs){
    glyph.density/=peak;
    for(let i=0;i<8;i++)glyph.shape[i]/=Math.max(.78,peak);
  }
  cache.set(key,glyphs);
  return glyphs;
}

// A broad horizontal stroke can fill a whole glyph after sharpening.
// Taper its sides only if it continues across neighbouring cells and
// stands apart from other strokes (for example, parallel eyeglass rims).
function taperStroke(patch:Float32Array,samples:Float32Array,columns:number,x:number,y:number){
  const radius=5;
  if(x<radius || x+radius>=columns)return 0;
  const stride=columns*2;
  function rowStrength(row:number){
    const centre=row*stride+x*2;
    if(centre<0 || centre>=samples.length)return 0;
    let total=0;
    for(let i=centre-radius*2;i<=centre+radius*2;i+=2){
      total+=Math.min(.8,(samples[i]+samples[i+1])*.5);
    }
    return total/(2*radius+1);
  }
  let peak=0,strongest=0;
  for(let r=0;r<4;r++){
    const strength=rowStrength(y*4+r);
    if(strength>strongest){strongest=strength;peak=r;}
  }
  if(strongest<=.38)return 0;
  const centre=y*4+peak;
  let nearby=0;
  for(let d=3;d<=7;d++){
    nearby=Math.max(nearby,rowStrength(centre-d),rowStrength(centre+d));
  }
  const isolation=Math.min(1,Math.max(0,(strongest-nearby-.06)*4));
  const amount=isolation*Math.min(1,(strongest-.38)*3.5);
  for(let k=0;k<8;k++)patch[k]*=1-amount*((k>>1)===peak ? .08 : .46);
  return amount;
}

const hatchFallback:Record<string,string>={'·':'.','░':':','╳':'X','║':'|','│':'|','═':'=','─':'-','╱':'/','╲':'\\'};

const highlightFallback:Record<string,string>={'◣':'▖','◢':'▗','◤':'▘','◥':'▝','▄':'▃','▃':'▂','▀':'═'};

// Adjacent half-blocks merge into bright bars on dark paper. Taper short
// runs and split longer bars into fine rails, preserving isolated detail.
export function softenContours(line:string,supported:ReadonlySet<string>){
  const tapered=line.replace(/([▀▄▃])\1+/g,run=>{
    const n=run.length;
    const softer=run[0]==='▀'
      ? (n<=4 ? '▝'+'▀'.repeat(n-2)+'▘' : '═'.repeat(n))
      : (run[0]==='▄' ? '▃' : '▂').repeat(n);
    return [...softer].every(c=>supported.has(c)) ? softer : run;
  });
  // Different glyphs can still merge into a bright strip if they fill
  // the same half of a cell. Keep every other anchor at full strength.
  return tapered.replace(/[◣◢▄▃]{2,}|[◤◥▀]{2,}/g,run=>{
    if(run===run[0].repeat(run.length))return run;
    return run.replace(/./g,(mark:string,i:number)=>{
      const lighter=highlightFallback[mark];
      return i%2===0 && supported.has(lighter) ? lighter : mark;
    });
  });
}

// Taper the ends of pale rectangular fills before line-height compensation.
// Read the original adjacent rows so the slope follows the shaded surface.
export function taperShading(line:string,above='',below=''){
  // Shorter slashes soften clusters of hatching. Leave isolated diagonals
  // at full height so fine outlines can still connect across rows.
  const softened=line.replace(/[╱╲]/g,(mark:string,x:number)=>{
    const shaded=/[╱╲░/\\]/;
    if(!shaded.test(line[x-1]) && !shaded.test(line[x+1]))return mark;
    return mark==='╱' ? '/' : '\\';
  });
  return softened.replace(/░{2,}/g,(run:string,x:number)=>{
    const n=run.length;
    const rises=(i:number)=>above[i]==='░' && below[i]!=='░';
    // Keep a shaded centre even in a pair, favouring the connected side.
    if(n===2)return rises(x) || below[x]==='░' ? '░\\' : '/░';
    const width=n>=7 ? 2 : 1;
    const left=rises(x+1) ? '\\' : '/';
    const right=rises(x+n-2) ? '/' : '\\';
    return left.repeat(width)+run.slice(width,-width)+right.repeat(width);
  });
}

// Match overall darkness separately from the distribution of ink inside the cell.
export function matchText(image:BrailleImage & {hatches?:string[]},glyphs:Glyph[],style:TextStyle,hybrid:boolean|'universal'=false,colourShading=false){
  const {columns,rows,samples}=image;
  if(!samples || samples.length!==columns*rows*8)throw new Error('Missing text samples.');
  const extended=glyphs.some(g=>g.char.charCodeAt(0)>127);
  // Small grids average away contrast. A smooth S curve separates midtones
  // without clipping either end or expanding faint background grain.
  const boost=Math.max(0,1-Math.min(columns,rows*1.5)/100);
  const candidates=hybrid ? hybridPalette(glyphs) : glyphs;
  // A heavy fill reads as a highlight when the reader switches themes.
  const palette=image.hatches ? candidates.filter(g=>!'█▓▒▅▆▇▛▜▙▟▚▞◉●◆╳┼'.includes(g.char)) : candidates;
  const supported=image.hatches ? new Set(glyphs.map(g=>g.char)) : undefined;
  const shading=palette.filter(g=>' .·:░▒▓█'.includes(g.char)||g.char.charCodeAt(0)>=0x2800);
  const smooth=hybrid && shading.some(g=>g.char==='█') ? shading : palette;
  const patch=new Float32Array(8);
  const lines:string[]=[];
  const shapeWeight=style==='Photographic' ? .4 : style==='Illustrative' ? 2.4 : 1.25;
  const edgeBoost=style==='Photographic' ? 0 : style==='Illustrative' ? .2 : .06;
  for(let y=0;y<rows;y++){
    let line='',error=0;
    for(let x=0;x<columns;x++){
      let mean=0,low=1,high=0;
      for(let k=0;k<8;k++){
        const sx=x*2+(k&1), sy=y*4+(k>>1);
        const i=sy*columns*2+sx;
        let p=samples[i];
        if(hybrid && p>0){
          // Sharpen coherent features at the dot scale. Do not amplify
          // small deviations in flat areas or bleed ink into blank padding.
          const stride=columns*2;
          const surround=(samples[sx ? i-1 : i]+samples[sx+1<stride ? i+1 : i]
            +samples[sy ? i-stride : i]+samples[sy+1<rows*4 ? i+stride : i])/4;
          const delta=p-surround;
          p=Math.max(0,Math.min(1,p+delta*Math.min(.65,Math.abs(delta)*5)));
        }
        patch[k]=p;
        mean+=p/8;
        low=Math.min(low,p);
        high=Math.max(high,p);
      }
      const hatch=image.hatches?.[y*columns+x];
      // Stippling only occupies blank cells. Never replace a matched
      // feature or feed a new mark back into the quantisation error.
      const stipple=hatch && '·:░'.includes(hatch);
      const replacement=hatch && supported
        ? (supported.has(hatch) ? hatch : supported.has(hatchFallback[hatch]) ? hatchFallback[hatch] : '')
        : '';
      if(high===0){line+=replacement || ' ';error=0;continue;}
      const taper=hybrid==='universal' && mean>.16 && high-low>.24
        ? taperStroke(patch,samples,columns,x,y) : 0;
      if(taper){
        mean=0;low=1;high=0;
        for(const p of patch){
          mean+=p/8;
          low=Math.min(low,p);
          high=Math.max(high,p);
        }
      }
      const edge=high-low;
      const level=mean+boost*mean*(1-mean)*(2*mean-1);
      const tone=hybrid ? level*(.68+.32*level) : extended ? .94*level : level**.84;
      // Restore weight in light engraving strokes without lifting blank
      // paper or pushing already dense edges towards solid blocks.
      const lift=supported && extended ? .13*Math.max(0,1-Math.abs(mean-.19)/.14) : 0;
      // Give modelled midtones more weight. Fade out on flat paper and
      // at strong peaks, where extra ink would thicken the outline.
      const depth=supported && extended
        ? .19*Math.max(0,1-Math.abs(mean-.22)/.18)*Math.max(0,Math.min(1,edge*3,(.92-high)*3))
        : 0;
      const target=Math.min(1,Math.max(0,tone+edgeBoost*edge+error+lift+depth));
      let best=Infinity,mark=' ',density=0;
      for(const glyph of edge<.16 ? smooth : palette){
        let score=9*(glyph.density-target)**2;
        // Prefer shaped marks over repeated texture for the extra ink.
        if(depth){
          if('░▄▀▃╱╲·:'.includes(glyph.char))score+=depth*1.8;
          else if('│║▌▐'.includes(glyph.char))score+=depth*.85;
        }
        if(hybrid && glyph.char!==' '){
          // A sparse dot can describe a highlight without a heavy stroke.
          // Reserve directional marks for cells with a matching gradient.
          // Crosses and double strokes read as texture on softly shaded forms.
          if(hybrid==='universal' && '╳║┼+◉'.includes(glyph.char))score+=.42;
          if(taper && '◉●◆▴▾║▒▓'.includes(glyph.char))score+=.55*taper;
          const dot=glyph.char.charCodeAt(0)>=0x2800;
          if(dot)score+=Math.max(0,target-.2)*.45;
          else if(!'·.:░▒▓█'.includes(glyph.char))score+=.09*(1-edge)**2;
        }
        if(score>=best)continue;
        for(let k=0;k<8;k++)score+=shapeWeight*(hybrid ? .1+1.75*edge : .28+edge)*(glyph.shape[k]-(patch[k]-mean))**2;
        if(score<best){best=score;mark=glyph.char;density=glyph.density;}
      }
      // Carry a fraction of the quantisation error through smooth runs only.
      // Colour can represent small tone changes without alternating glyphs.
      error=colourShading ? 0 : (target-density)*(hybrid ? .8 : .45)*(1-edge);
      if(replacement && (!stipple || mark===' ')){
        mark=replacement;
        if(!stipple)error=0;
      }
      line+=mark;
    }
    lines.push(supported ? softenContours(line,supported) : line);
  }
  if(supported?.has('/') && supported.has('\\')){
    return lines.map((line,y)=>taperShading(line,lines[y-1],lines[y+1])).join('\n');
  }
  return lines.join('\n');
}

// Keep the measured ASCII ramp when the selected face has no usable shading.
// Otherwise avoid letters and digits that form distracting repeated words.
function hybridPalette(glyphs:Glyph[]){
  if(!glyphs.some(g=>g.char==='█'))return glyphs;
  return glyphs.filter(g=>g.char.charCodeAt(0)>127 || " .,:;'-_|/\\+".includes(g.char));
}

// Break up wide bands of stacked shading without changing outlines or
// short runs. Only use single-width strokes accepted by font calibration.
export function continuousText(text:string,glyphs:Glyph[]){
  const density=new Map(glyphs.map(g=>[g.char,g.density]));
  if(!density.has('║'))return text;
  const lines=text.split('\n');
  const shade=(c:string)=>c==='░'||c==='▒'||c==='▓'||c==='█';
  return lines.map((line,y)=>{
    const out=Array.from(line);
    // Offset the spacing from row to row so adjoining rows don't draw a grid.
    let phase=(y*.618034)%1;
    let seed=y+1;
    for(let x=1;x<line.length-1;x++){
      const mark=line[x];
      if(!shade(mark) || !shade(line[x-1]) || !shade(line[x+1]) ||
        !(shade(lines[y-1]?.[x]) || shade(lines[y+1]?.[x])))continue;
      // Keep solid silhouettes. Midtones can carry more vertical strokes.
      // Vary the interval in solid fields to avoid repeating brick patterns.
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const jitter=seed/0x80000000-1;
      phase+=mark==='█' ? .12+.11*jitter : (mark==='▓' ? .23 : .35)*(1+.5*jitter);
      if(phase<1)continue;
      phase--;
      const stroke=mark==='░' ? '│' : '║';
      if(!density.has(stroke))continue;
      out[x]=stroke;
      // Recover some lost ink inside a uniform patch, never on the edge.
      if(mark==='▓' && line[x+1]===mark && line[x+2]===mark && density.has('█')
        && (density.get(stroke)??1)<(density.get(mark)??0))out[x+1]='█';
    }
    return out.join('');
  }).join('\n');
}

// Join only shared shade boundaries. Combining marks extend ink into the
// leading without replacing any base glyph or crossing a contour.
export function smoothText(text:string,detail=false,wideGaps=false){
  const rows=text.split('\n');
  // Inspect the facing edges independently. A partial edge can meet a
  // broad fill, but two partial edges could be on opposite sides of a cell.
  function edge(c:string|undefined,top:boolean){
    if(!c)return 'open';
    if('█▓'.includes(c))return 'solid';
    if(c==='░'||c==='▒'&&!detail)return 'light';
    if(!detail)return 'open';
    if(c==='▒'||(top?'▀▛▜':'▄▁▂▃▅▆▇▙▟').includes(c))return 'solid';
    if('▌▐▍▚▞'.includes(c)||(top?'▙▟◥◤▘▝':'▛▜◢◣▖▗').includes(c))return 'partial';
    return 'open';
  }
  function join(upper:string|undefined,lower:string|undefined){
    const a=edge(upper,false),b=edge(lower,true);
    if(a==='open'||b==='open')return 0;
    if(a==='solid'&&b==='solid')return 2;
    if(detail && (a==='solid'||b==='solid'))return 2;
    return a==='partial'||b==='partial' ? 0 : 1;
  }
  // GitHub's extra leading exposes a seam through dense fills. Extend both
  // facing edges there, but avoid drawing a continuous rule through pale ink.
  function bridge(upper:string,lower:string,x:number,y:number,top:boolean){
    if('█▓'.includes(upper) && '█▓'.includes(lower))return top?'\u033f\u033f':'\u0333\u0333';
    if(upper==='░'||lower==='░'){
      const phase=(x*5+y*3)%7;
      return top && phase===0?'\u0305':!top && phase===4?'\u0332':'';
    }
    if(upper==='▒' && lower==='▒'){
      const phase=(x+2*y)%3;
      if(phase===0)return top?'\u033f\u0305':'';
      if(phase===1)return top?'':'\u0332\u0333';
      return top?'\u0305':'\u0332';
    }
    return top?'\u033f':'\u0332';
  }
  return rows.map((row,y)=>row.replace(/[█▓▒░▀▄▁▂▃▅▆▇▛▜▙▟▌▐▍▚▞◥◤▘▝◢◣▖▗]/g,(mark:string,x:number)=>{
    const above=join(rows[y-1]?.[x],mark);
    const below=join(mark,rows[y+1]?.[x]);
    if(wideGaps)return mark+(above?bridge(rows[y-1][x],mark,x,y-1,true):'')+
      (below?bridge(mark,rows[y+1][x],x,y,false):'');
    return mark+(above===2?'\u033f':above?'\u0305':'')+(below===2?'\u0332':'');
  })).join('\n');
}

// Reject fonts that give the marks extra columns or ignore them.
export function supportsJoining(font:TextFont,wideGaps=false){
  const ctx=document.createElement('canvas').getContext('2d');
  if(!ctx)return false;
  ctx.font='40px '+fontStack(font);
  const width=ctx.measureText('M').width;
  const marks=['\u033f','\u0305','\u0332'];
  if(wideGaps)marks.push('\u0333','\u033f\u033f\u0333\u0333');
  return marks.every(mark=>{
    const metrics=ctx.measureText('█'+mark);
    const accent=ctx.measureText(' '+mark);
    return Math.abs(metrics.width-width)<.25 && accent.actualBoundingBoxRight+accent.actualBoundingBoxLeft>0;
  });
}

// Use the actual monospace advance at the destination size, not the
// normalised ink density or the number of Unicode code points.
export function textMetrics(font:TextFont,size:number,custom=''){
  // Measure laid-out text to include browser rounding at fractional sizes.
  const probe=document.createElement('span');
  probe.style.cssText='position:absolute;visibility:hidden;white-space:pre;width:max-content;font-variant-ligatures:none';
  probe.style.fontFamily=fontStack(font);
  probe.style.fontSize=size+'px';
  probe.style.lineHeight='normal';
  const cells=Array.from(new Set('M'+custom),c=>{
    const span=document.createElement('span');
    span.textContent=c.repeat(32);
    probe.append(span);
    return span;
  });
  document.body.append(probe);
  try{
    return {advance:Math.max(...cells.map(span=>span.getBoundingClientRect().width))/32,normal:probe.offsetHeight};
  }finally{
    probe.remove();
  }
}

// Follow narrow ridges in the working pixels, before averaging a cell.
// Both flanks must be lighter (or both darker) along the same path.
function strokeMap(pixels:Uint8ClampedArray,width:number,height:number){
  const light=new Float32Array(width*height);
  const map=new Float32Array(light.length);
  for(let i=0;i<light.length;i++){
    const j=i*4;
    light[i]=(.2126*pixels[j]+.7152*pixels[j+1]+.0722*pixels[j+2])/255;
  }
  const ridge=new Float32Array(light.length);
  for(const vertical of [true,false]){
    const along=vertical?width:1, across=vertical?1:width;
    const d=2*across;
    const radius=14;
    const paths=Array.from({length:2*radius+1},(_,n)=>
      Int32Array.from({length:radius+1},(_,k)=>along*k+across*Math.round(k*(n-radius)/radius)));
    for(let y=2;y<height-2;y++)for(let x=2;x<width-2;x++){
      const i=y*width+x;
      const a=light[i]-light[i-d],b=light[i]-light[i+d];
      ridge[i]=a*b>0 && pixels[i*4+3] && pixels[(i-d)*4+3] && pixels[(i+d)*4+3]
        ? Math.sign(a)*Math.min(.04,Math.abs(a),Math.abs(b)) : 0;
    }
    for(let y=16;y<height-16;y++)for(let x=16;x<width-16;x++){
      const i=y*width+x;
      if(Math.abs(ridge[i])<.009)continue;
      const sign=Math.sign(ridge[i]);
      if((sign>0 && light[i]<.18)||(sign<0 && light[i]>.96))continue;
      let best=0,direction=paths[0];
      for(const path of paths){
        let left=0,right=0,hits=0;
        for(let k=1;k<=radius;k++){
          const offset=path[k];
          if(ridge[i-offset]*sign>.004)hits++;
          if(ridge[i+offset]*sign>.004)hits++;
          left+=ridge[i-offset]*sign;
          right+=ridge[i+offset]*sign;
        }
        // Require two thirds of the path to agree and reward support on both sides.
        if(hits*3<4*radius)continue;
        const score=(left+right+Math.min(left,right))/(3*radius);
        if(score>best){best=score;direction=path;}
      }
      const strength=Math.min(1,(best-.009)*80);
      if(strength<=0)continue;
      for(let k=-9;k<=9;k++){
        const j=i+Math.sign(k)*direction[Math.abs(k)];
        if(sign*ridge[j]>.002 && strength>Math.abs(map[j]))map[j]=sign*strength;
      }
    }
  }
  return {light,map};
}

// At small sizes, recover soft contours from the adjusted pixels before
// glyph matching. Work on the same 2 by 4 lattice as the measured masks.
export function refineText(image:BrailleImage,pixels:Uint8ClampedArray,dark:boolean){
  const {columns,rows,samples}=image;
  // Fade out between the compact grid and the full desktop grid.
  const gain=Math.min(1,(108-columns)/28);
  if(!samples || gain<=0)return image;
  const {stride,lines,luma,weight,area}=sampleStructure(image,pixels);
  const refined=samples.slice();
  for(let y=2;y<rows*4-2;y++)for(let x=2;x<stride-2;x++){
    const i=y*stride+x;
    if(!weight[i])continue;
    let sum=0,count=0,low=1,high=0,ink=0,neighbors=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const j=i+dy*stride+dx;
      if(weight[j]){
        sum+=luma[j];count++;
        if(Math.abs(dx)<=1 && Math.abs(dy)<=1){
          low=Math.min(low,luma[j]);high=Math.max(high,luma[j]);
          ink+=samples[j];neighbors++;
        }
      }
    }
    const delta=(luma[i]-sum/count)*(dark?1:-1);
    const contrast=Math.max(0,Math.abs(delta)-.029);
    // Avoid undoing strong strokes already found by the line detector.
    const support=delta>0 ? 1-samples[i] : samples[i];
    const amount=gain*Math.min(.27,contrast*2.2)*weight[i]/area[i]*Math.min(1,2*support);
    const flat=gain*Math.max(0,1-(high-low)/.12)*weight[i]/area[i];
    let tone=samples[i]+Math.sign(delta)*amount;
    tone+=flat*(ink/neighbors-tone)*.8;
    if(tone<.22 && samples[i]<.28)tone*=1-Math.min(1,flat*1.5);
    // Stabilise near-solid patches so diffusion cannot sprinkle isolated
    // shade characters through an otherwise uniform field.
    if(tone>.8 && samples[i]>.72)tone+=(1-tone)*Math.min(1,flat*1.25);
    // Do not promote individual hair, grain or ridges inside busy edges.
    const quiet=Math.max(0,Math.min(1,(.24-(high-low))/.15));
    const visible=lines[i]<0 ? high : 1-low;
    const stroke=lines[i]*(dark?1:-1)*gain*quiet*Math.min(1.2,visible*1.5);
    // A ridge in an empty, nearly white area needs stronger support
    // than one continuing through existing ink.
    if(stroke>0 && (ink>.05 || Math.abs(lines[i])>.8))tone=Math.max(tone,.56*stroke);
    if(stroke<0 && (neighbors-ink>.05 || Math.abs(lines[i])>.8))tone=Math.min(tone,1+.62*stroke);
    refined[i]=Math.min(1,Math.max(0,tone));
  }
  return {...image,samples:refined};
}

function sampleStructure(image:BrailleImage,pixels:Uint8ClampedArray){
  const {columns,rows,cellWidth,cellHeight,width,height}=image;
  const stride=columns*2;
  const {light,map}=strokeMap(pixels,width,height);
  const lines=new Float32Array(stride*rows*4);
  const luma=new Float32Array(stride*rows*4);
  const weight=new Float32Array(stride*rows*4);
  const area=new Uint16Array(stride*rows*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(y*width+x);
    const alpha=pixels[i+3]/255;
    const j=Math.floor(y*4/cellHeight)*stride+Math.floor(x*2/cellWidth);
    const lightness=light[i/4];
    luma[j]+=alpha*lightness;
    weight[j]+=alpha;
    const peak=map[i/4];
    const stroke=peak*alpha*(peak<0 ? lightness : 1-lightness);
    if(Math.abs(stroke)>Math.abs(lines[j]))lines[j]=stroke;
    area[j]++;
  }
  for(let i=0;i<luma.length;i++)if(weight[i])luma[i]/=weight[i];
  return {stride,lines,luma,weight,area};
}

// Find a dark crease between two lighter flanks at two scales. Average
// along the stroke and require it to continue past the centre sample.
function creaseStrength(luma:Float32Array,weight:Float32Array,i:number,step:number,tangent:number){
  let best=0;
  const before=i-tangent,after=i+tangent;
  if(!weight[before] || !weight[after])return 0;
  const centre=(luma[before]+2*luma[i]+luma[after])/4;
  for(let offset=2*step;offset<=4*step;offset*=2){
    const a=i-offset,b=i+offset;
    if(!weight[a] || !weight[b] || !weight[a-tangent] || !weight[a+tangent] ||
       !weight[b-tangent] || !weight[b+tangent])continue;
    const left=(luma[a-tangent]+2*luma[a]+luma[a+tangent])/4;
    const right=(luma[b-tangent]+2*luma[b]+luma[b+tangent])/4;
    const contrast=Math.min(left,right)-centre;
    if(contrast<=best)continue;
    const start=Math.min(luma[a-tangent],luma[b-tangent])-luma[before];
    const end=Math.min(luma[a+tangent],luma[b+tangent])-luma[after];
    best=Math.max(best,Math.min(contrast,1.5*Math.max(start,end)));
  }
  return best;
}

// A contour is legible in either ink colour. Keep the stronger side of
// each transition so a single boundary doesn't become two parallel lines.
export function universalText(image:BrailleImage,pixels:Uint8ClampedArray,engraving=false){
  const {stride,lines,luma,weight,area}=sampleStructure(image,pixels);
  const samples=new Float32Array(luma.length);
  const relief=engraving ? new Float32Array(image.columns*image.rows) : undefined;
  const height=image.rows*4;
  // Lift shadow detail without flattening transitions in brighter areas.
  const scale=.48/Math.log1p(100);
  for(let i=0;i<luma.length;i++)luma[i]=.52*luma[i]+scale*Math.log1p(100*luma[i]);
  for(let y=0;y<height;y++)for(let x=0;x<stride;x++){
    const i=y*stride+x;
    if(!weight[i])continue;
    let near=0,far=0,count=0,inner=0,outline=0;
    for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
      if(x+dx<0 || x+dx>=stride || y+dy<0 || y+dy>=height)continue;
      const j=i+dy*stride+dx;
      const close=Math.abs(dx)<=1 && Math.abs(dy)<=1;
      if(!weight[j]){
        // Ignore a sliver of transparent padding from rounding the frame.
        if(close && area[j] && x+dx>0 && x+dx<stride-1 && y+dy>0 && y+dy<height-1)outline=1;
        continue;
      }
      far+=luma[j];count++;
      if(close){near+=luma[j];inner++;}
    }
    const fine=near/inner-luma[i],broad=far/count-luma[i];
    // Sparse sampling over a wider area gives local shading a reference
    // without turning flat backgrounds into a field of solid characters.
    let total=0,squared=0,n=0;
    for(let dy=-8;dy<=8;dy+=2)for(let dx=-8;dx<=8;dx+=2){
      if(x+dx<0 || x+dx>=stride || y+dy<0 || y+dy>=height)continue;
      const j=i+dy*stride+dx;
      if(!weight[j])continue;
      total+=luma[j];
      squared+=luma[j]**2;
      n++;
    }
    const mean=total/n;
    const deviation=Math.sqrt(Math.max(0,squared/n-mean**2));
    const lift=Math.min(2.6,.34/(deviation+.055));
    const shade=Math.min(.78,Math.max(0,mean-luma[i]-.028)*lift*3.65);
    const noise=Math.max(0,.16-far/count);
    const contrast=1/(.31+.75*far/count);
    const contour=Math.max(fine*2.8+broad*1.6,-fine*1.5-broad*.7);
    const edge=(contour*contrast-.083-noise)*2.9;
    // Recover subtle modelling in shadows. Blend the centre with its
    // neighbours before boosting low contrast so grain stays subdued.
    const local=near/inner;
    const shadow=Math.max(0,1-mean/.46);
    const detail=(mean-.65*luma[i]-.35*local-.017)*.95*(.88+shadow)/(.025+deviation);

    // Compare broader planes only across similar tones. A bright background
    // should not form a halo inside a dark silhouette.
    let surround=0,support=0;
    for(let dy=-16;dy<=16;dy+=4)for(let dx=-16;dx<=16;dx+=4){
      if(x+dx<0 || x+dx>=stride || y+dy<0 || y+dy>=height)continue;
      const j=i+dy*stride+dx;
      if(!weight[j])continue;
      const difference=(luma[j]-local)*5;
      const squaredDifference=difference*difference;
      const similarity=1/(1+squaredDifference*squaredDifference);
      surround+=luma[j]*similarity;
      support+=similarity;
    }
    const depth=Math.min(.48,(surround/support-local-.014)*4.8);
    // Fade out in bright backgrounds, deep black and high-contrast regions.
    // Four sample offsets plus one tangent sample need a five-dot margin.
    const gain=Math.min(1,(.17-deviation)/.09,(.64-mean)/.12,mean/.2);
    let crease=0;
    if(gain>0 && x>=5 && x+5<stride && y>=5 && y+5<height){
      const strength=Math.max(
        creaseStrength(luma,weight,i,1,stride),
        creaseStrength(luma,weight,i,stride,1),
        creaseStrength(luma,weight,i,stride+1,stride-1),
        creaseStrength(luma,weight,i,stride-1,stride+1)
      );
      crease=gain*Math.min(.78,(strength-.009)*15);
    }
    // Compare smoothed tones at two scales, independent of polarity.
    // Fade out flat fields, strong edges and near-white or black paper.
    if(relief && !outline){
      const confidence=Math.max(0,Math.min(1,(.23-deviation)/.12,(.86-mean)/.15,mean/.15));
      const variation=Math.abs(far/count-local)*21+Math.abs(mean-local)*5-.085;
      const cell=(y>>2)*image.columns+(x>>1);
      relief[cell]+=confidence*Math.max(0,Math.min(1,variation,(deviation-.013)*30))/8;
    }
    const ink=Math.max(outline,edge,Math.abs(lines[i])*.85,shade,depth,detail,crease);
    // Downsampling can leave a faint rim along the outermost samples.
    // Suppress weak rim marks while keeping strong strokes at the frame.
    const rim=x<2 || x>=stride-2 || y===0 || y===height-1;
    const floor=rim ? .4 : .11;
    samples[i]=Math.max(0,(Math.min(1,ink)-floor)/(1-floor))*weight[i]/area[i];
  }
  const ink=smoothUniversal(samples,luma,weight,lines,stride);
  return relief ? {...image,...engrave(ink,luma,weight,stride,relief)} : {...image,samples:ink};
}

// Smooth within a surface, preserving thin strokes with support on both
// sides. Read only from the original lattice to avoid directional smearing.
function smoothUniversal(raw:Float32Array,luma:Float32Array,weight:Float32Array,lines:Float32Array,stride:number){
  const height=raw.length/stride;
  const result=new Float32Array(raw.length);
  for(let y=0;y<height;y++)for(let x=0;x<stride;x++){
    const i=y*stride+x;
    if(!weight[i])continue;
    let total=0,support=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      if(x+dx<0 || x+dx>=stride || y+dy<0 || y+dy>=height)continue;
      const j=i+dy*stride+dx;
      if(!weight[j])continue;
      const distance=(3-Math.abs(dx))*(3-Math.abs(dy));
      const similarity=distance/(1+((luma[i]-luma[j])/.115)**2);
      total+=raw[j]*similarity;
      support+=similarity;
    }
    const average=total/support;
    let signal=Math.max(average,Math.abs(lines[i]));
    if(x>0 && x+1<stride && y>0 && y+1<height){
      for(const step of [1,stride-1,stride,stride+1]){
        signal=Math.max(signal,Math.min(raw[i-step],raw[i+step]));
      }
    }
    const smooth=.53*average+.47*raw[i];
    const stroke=raw[i]*Math.min(1,signal*2);
    const shade=Math.min(.46,average*1.05,raw[i]+.12);
    // Faint marks need more support in bright areas than in deep shadows.
    const confidence=Math.min(1,signal/(.135+.32*luma[i]));
    result[i]=Math.max(smooth,stroke,shade)*confidence**2*(.9+.1*raw[i]);
  }
  return result;
}

// Blend only the faint shading layer. Columns are narrower than rows, so
// weight horizontal neighbours more. Require support on both axes for a
// continuous shade, keeping narrow ridges from turning into solid bars.
export function engravingShade(relief:Float32Array,cell:number,columns:number,support:number){
  const x=cell%columns;
  const across=((x ? relief[cell-1] : 0)+(x+1<columns ? relief[cell+1] : 0))/2;
  const down=((relief[cell-columns] ?? 0)+(relief[cell+columns] ?? 0))/2;
  const level=(.52*relief[cell]+.30*across+.18*down)*support;
  if(level<=.17)return '';
  if(level>.36 && Math.min(across,down)*support>.17)return '░';
  return level>.26 || Math.max(across,down)*support>.31 ? '·' : '';
}

// Trace both sides of a change in brightness without assigning a dark or
// light background. Thin the gradient across its dominant direction.
function engrave(ink:Float32Array,luma:Float32Array,weight:Float32Array,stride:number,relief:Float32Array){
  const height=ink.length/stride;
  const dx=new Float32Array(ink.length);
  const dy=new Float32Array(ink.length);
  const gradient=new Float32Array(ink.length);
  for(let y=1;y<height-1;y++)for(let x=1;x<stride-1;x++){
    const i=y*stride+x;
    if(!weight[i] || !weight[i-1] || !weight[i+1] || !weight[i-stride] || !weight[i+stride])continue;
    dx[i]=luma[i+1]-luma[i-1];
    dy[i]=luma[i+stride]-luma[i-stride];
    gradient[i]=Math.hypot(dx[i],dy[i]);
  }
  const samples=ink.map(value=>Math.min(.85,value*1.01));
  for(let y=2;y<height-2;y++)for(let x=4;x<stride-4;x++){
    const i=y*stride+x;
    const step=Math.abs(dx[i])>Math.abs(dy[i]) ? 1 : stride;
    const peak=gradient[i]>=gradient[i-step] && gradient[i]>gradient[i+step];
    // Horizontal strokes already span a whole text cell. Give upright
    // and sloping edges more weight to compensate for line spacing.
    const upright=Math.abs(dx[i])/(gradient[i]+.001);
    const contrast=Math.min(1,Math.max(0,(gradient[i]-.105+.02*upright)*(5+2.5*upright)));
    const edge=contrast*(peak ? .86+.14*upright : .12+.12*upright);
    const value=Math.max(samples[i],edge*Math.min(1,.45+ink[i]*2));
    // Raise mid-strength lines without filling blank paper or clipping peaks.
    const gain=Math.min(1,ink[i]*4)*(.07+.22*upright);
    samples[i]=value+value*(1-value)*gain;
  }

  // A 12 × 12 neighbourhood distinguishes a shaded surface from an
  // isolated feature. The structure tensor gives a common tangent for
  // adjacent strokes even where the gradient changes sign.
  const hatches:string[]=[];
  for(let r=0;r<height;r+=4)for(let c=0;c<stride;c+=2){
    let mean=0,peak=0,low=1;
    for(let y=r;y<r+4;y++)for(let x=c;x<c+2;x++){
      const value=ink[y*stride+x];
      mean+=value/8;
      peak=Math.max(peak,value);
      low=Math.min(low,value);
    }
    const cell=hatches.length;
    hatches.push('');
    const faint=mean<.03 && peak<.21 && relief[cell]>.12;
    if(!faint && (mean<.15 || peak-mean>=.62))continue;
    let total=0,count=0,xx=0,xy=0,yy=0;
    for(let y=Math.max(r-4,0);y<Math.min(height,r+8);y++){
      for(let x=Math.max(0,c-5);x<Math.min(stride,c+7);x++){
        const i=y*stride+x;
        total+=ink[i];
        count++;
        xx+=dx[i]*dx[i];
        xy+=dx[i]*dy[i];
        yy+=dy[i]*dy[i];
      }
    }
    // Require nearby strokes so smooth background gradients stay clear.
    if(faint){
      hatches[cell]=engravingShade(relief,cell,stride/2,Math.min(1,total/16));
      continue;
    }
    // Keep sharp contours such as a rim against an open area. Only
    // continue hatching across them if both sides are densely shaded.
    const density=total/count;
    const angle=Math.atan2(2*xy,xx-yy)/2;
    if(mean<=.35 || density<=.46){
      // A second, lighter layer follows coherent slopes only. Keep
      // horizontal creases and isolated marks clear of these strokes.
      const coherence=Math.hypot(xx-yy,2*xy)/(xx+yy+1e-6);
      if(density>=.23 && peak<=.57 && coherence>=.32 && Math.abs(angle)<=1.1){
        hatches[cell]=angle>0?'╱':'╲';
      }
      continue;
    }
    if(peak-low>=.79 && density<=.56)continue;
    if(Math.abs(angle)<.24)hatches[cell]=mean>.59?'║':'│';
    else if(Math.abs(angle)>1.24)hatches[cell]=mean>.59?'═':'─';
    // Cross only a third of the dense diagonals, staggering each row.
    else if(mean>.66 && (c/2+r/4)%3===0)hatches[cell]='╳';
    else hatches[cell]=angle>0?'╱':'╲';
  }
  return {samples,hatches};
}
