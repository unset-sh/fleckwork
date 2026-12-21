export interface Dimensions { width:number; height:number }
export interface SizeChoice extends Dimensions { linked:boolean; axis:keyof Dimensions }
export const automatic = ():SizeChoice=>({width:0,height:0,linked:true,axis:'width'});

export function fit(choice:SizeChoice, base:Dimensions, limit:Dimensions):Dimensions {
  const {width,height,axis,linked}=choice;
  if(!width || !height)return base;
  if(!linked)return {width:Math.min(width,limit.width),height:Math.min(height,limit.height)};
  const factor=Math.min(choice[axis]/base[axis],limit.width/base.width,limit.height/base.height);
  return {width:Math.max(1,Math.round(base.width*factor)),height:Math.max(1,Math.round(base.height*factor))};
}

export function gridDimensions(choice:SizeChoice,source:Dimensions,cell:Dimensions){
  const limit={width:Math.floor(1024/cell.width),height:Math.floor(1024/cell.height)};
  const natural={width:source.width/cell.width,height:source.height/cell.height};
  const grid=fit(choice,natural,limit);
  const working=choice.width ? {width:grid.width*cell.width,height:grid.height*cell.height}
    : {width:source.width,height:source.height};
  return {limit,working,counts:{width:Math.ceil(grid.width),height:Math.ceil(grid.height)}};
}

export type DensityMode = 'visual' | 'pixel';

// Match the original 460 px square at 2×. Working in the same logical
// coordinates keeps dot size, stroke weight and both gaps proportional.
export function samplingSize(output:Dimensions,scale:number,mode:DensityMode='visual'):Dimensions {
  const width=mode==='visual' ? 460/scale : output.width/scale;
  const height=width*output.height/output.width;
  const reduction=Math.max(1,width/1024,height/1024);
  return {width:Math.ceil(width/reduction),height:Math.ceil(height/reduction)};
}

export function centred(input:Dimensions,target:Dimensions,cover=true){
  const x=target.width/input.width, y=target.height/input.height;
  const scale=cover?Math.max(x,y):Math.min(x,y);
  const width=input.width*scale,height=input.height*scale;
  return {x:(target.width-width)/2,y:(target.height-height)/2,width,height};
}

export function resize(context:CanvasRenderingContext2D,input:HTMLCanvasElement,size:Dimensions,cover=true,background:string|null=null){
  context.canvas.width=size.width;
  context.canvas.height=size.height;
  context.imageSmoothingQuality='high';
  if(!cover && background){
    context.fillStyle=background;
    context.fillRect(0,0,size.width,size.height);
  }
  const box=centred(input,size,cover);
  context.drawImage(input,box.x,box.y,box.width,box.height);
}

// Use the original working rectangle so successive changes never compound
// rounding errors. A partial edge cell still occupies a whole text column.
export function fitDestination(base:ReturnType<typeof gridDimensions>,cell:Dimensions,capacity:number){
  if(base.counts.width<=capacity)return base;
  const width=Math.max(1,Math.floor(capacity));
  const rows=base.working.height*width*cell.width/(base.working.width*cell.height);
  const height=Math.max(1,Math.round(rows));
  return {limit:base.limit,counts:{width,height},working:{width:width*cell.width,height:height*cell.height}};
}

export function columnCapacity(pixels:number,advance:number){
  return Math.floor(pixels/advance);
}

// The destination lays out one complete row at a time. Round only once,
// starting from the frame rather than a previously compensated row count.
export function textRows(columns:number,frame:Dimensions,advance:number,rowHeight:number,limit:number){
  return Math.min(limit,Math.max(1,Math.round(columns*advance*frame.height/(rowHeight*frame.width))));
}

export type TextDestination = 'terminal' | 'browser' | 'github';

export function textRowHeight(target:TextDestination,fontSize:number,normal:number,factor:number){
  // GitHub README code blocks use 85% of 16 px and a CSS line height of 1.45.
  if(target==='github')return 13.6*1.45;
  if(target==='browser')return fontSize*factor;
  return Math.max(1,Math.floor(normal*factor));
}
