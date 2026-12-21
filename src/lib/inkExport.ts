import type {RGB} from './types.ts';
import {hex,type InkGrid} from './ink.ts';
import {fontStack} from './plain.ts';

const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");

// At fractional zoom, two touching text outlines can both be antialiased
// against the paper. Allow a small overlap only along shared block edges.
// Lighter shading needs less overlap to avoid darkening the join.
const overlap=new Map<string,number>([['█',.06],['▓',.04],['▒',.0225],['░',.0125]]);
function joins(cells:InkGrid['cells'],columns:number,i:number){
  const amount=overlap.get(cells[i].mark);
  if(!amount)return;
  const col=i%columns;
  const adjacent=(index:number)=>!!cells[index] && overlap.has(cells[index].mark);
  const left=col>0 && adjacent(i-1) ? amount : 0;
  const right=col+1<columns && adjacent(i+1) ? amount : 0;
  const top=adjacent(i-columns) ? amount : 0;
  const bottom=adjacent(i+columns) ? amount : 0;
  if(left+right+top+bottom===0)return;
  return {sx:1+(left+right),sy:1+(top+bottom),dx:(right-left)/2,dy:(bottom-top)/2};
}

export function inkSVG({columns,cells,background,font,aspect}:InkGrid){
  const w=columns*10,h=cells.length/columns*10*aspect;
  // A monospace advance is 0.6 em. Work in unscaled font coordinates
  // here, then let the group transform apply the requested aspect ratio.
  const rowHeight=10/.6;
  const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><title>Colour character art</title><rect width="100%" height="100%" fill="${hex(background.rgb)}"/><g font-family="${escape(fontStack(font))}" font-size="16.65" transform="scale(1 ${aspect*.6})" text-anchor="middle">`];
  cells.forEach(({mark,rgb},i)=>{
    if(mark===' ')return;
    const row=Math.floor(i/columns),x=i%columns*10+5;
    const join=joins(cells,columns,i);
    // Centre full-height blocks on the cell before scaling. Keep the
    // original text baseline for lines, punctuation and isolated marks.
    const position=join
      ? `x="0" y="4.17" transform="translate(${x+10*join.dx} ${((row+.5+join.dy)*rowHeight).toFixed(3)}) scale(${join.sx} ${join.sy})"`
      : `x="${x}" y="${((row+17/24)*rowHeight).toFixed(2)}"`;
    parts.push(`<text ${position} fill="${hex(rgb)}">${escape(mark)}</text>`);
  });
  return parts.join('')+'</g></svg>';
}

export function inkHTML({columns,cells,background,font,aspect}:InkGrid){
  const lineHeight=aspect*.6;
  const body=cells.map(({mark,rgb},i)=>{
    const prefix=i && i%columns===0?'\n':'';
    if(mark===' ')return prefix+' ';
    const join=joins(cells,columns,i);
    // CSS transforms leave character advances and copied text intact.
    const style=join ? `;display:inline-block;transform:translate(${join.dx*100}%,${join.dy*100}%) scale(${join.sx},${join.sy*lineHeight})` : '';
    return prefix+`<span style="color:${hex(rgb)}${style}">${escape(mark)}</span>`;
  }).join('');
  return `<pre style="white-space:pre;font:14px/${lineHeight} ${escape(fontStack(font))};font-variant-ligatures:none;background-color:${hex(background.rgb)}">${body}</pre>`;
}

// ANSI backgrounds cover the terminal's entire line box. Split a shade's
// existing colour between paper and ink, preserving their weighted mean.
// Only join stacked fills. Leave spaces and line drawings on plain paper.
const coverage=new Map([['█',1],['▓',.82],['▒',.5],['░',.22]]);
function shadePair(grid:InkGrid,i:number){
  const {background,cells,columns}=grid;
  const cell=cells[i];
  const alpha=coverage.get(cell.mark);
  if(!alpha ||
    !(coverage.has(cells[i-columns]?.mark)||coverage.has(cells[i+columns]?.mark))){
    return {ink:cell,paper:background};
  }
  // Solid fills need no extra palette entry. Indexed terminals can
  // redefine their colours, so don't infer intermediate shades there.
  if(alpha===1)return {ink:cell,paper:cell};
  if(background.index>=0)return {ink:cell,paper:background};
  const mix=(weight:number)=>({
    rgb:cell.rgb.map((v,k)=>Math.round(background.rgb[k]+(v-background.rgb[k])*weight)) as RGB,
    index:-1
  });
  const blend=.91;
  return {ink:mix(1-blend*(1-alpha)),paper:mix(blend*alpha)};
}

export function inkANSI(grid:InkGrid){
  const {columns,cells,background}=grid;
  const code=({index,rgb}:typeof background,prefix:38|48)=>{
    if(index<0)return `\x1b[${prefix};2;${rgb.join(';')}m`;
    if(index<16)return `\x1b[${prefix-8+index%8+(index>=8?60:0)}m`;
    return `\x1b[${prefix};5;${index}m`;
  };
  const parts:string[]=[];
  let last='',lastPaper='';
  cells.forEach(({mark},i)=>{
    if(i%columns===0){lastPaper='';last='';}
    const pair=shadePair(grid,i);
    const paper=code(pair.paper,48);
    if(paper!==lastPaper){parts.push(paper);lastPaper=paper;}
    const ink=code(pair.ink,38);
    if(mark!==' ' && last!==ink){parts.push(ink);last=ink;}
    parts.push(mark.replace(/[\x00-\x1f\x7f-\x9f]/g,' '));
    if((i+1)%columns===0)parts.push('\x1b[0m\r\n');
  });
  return parts.join('');
}
