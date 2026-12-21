import {draw,guide,type Drawing} from '../lib/adaptive.ts';

self.onmessage=async({data}:MessageEvent<Drawing>)=>{
  const failed:string[]=[];
  let depth:Float32Array|undefined;
  if(data.depth){
    try{depth=await (await import('../lib/vision.ts')).estimateDepth(data);}
    catch{failed.push('Depth');}
  }
  const fields=guide(data,depth);
  let text=draw(data,fields);
  if(data.vision){
    try{
      const {selectDrawing}=await import('../lib/vision.ts');
      text=await selectDrawing(data,fields.x,[text,draw(data,fields,.88),draw(data,fields,1.22)]);
    }catch{failed.push('CLIP');}
  }
  self.postMessage({text,failed});
};
