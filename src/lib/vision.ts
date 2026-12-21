import * as ort from 'onnxruntime-web/wasm';
import {raster,type Drawing} from './adaptive.ts';
import manifest from './models.json';

ort.env.wasm.numThreads=1;
const base=new URL('../models/',self.location.href);
ort.env.wasm.wasmPaths=base.href;

async function session(key:keyof typeof manifest){
  const response=await fetch(new URL(key+'.onnx?v='+manifest[key].sha256,base),{cache:'force-cache'});
  if(!response.ok)throw Error('Model unavailable');
  const data=await response.arrayBuffer();
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==manifest[key].sha256)
    throw Error('Model checksum mismatch');
  return ort.InferenceSession.create(data,{executionProviders:['wasm']});
}
async function run(net:ort.InferenceSession,data:Float32Array,size:number){
  const tensor=new ort.Tensor('float32',data,[1,3,size,size]);
  const output=await net.run({[net.inputNames[0]]:tensor});
  return output[net.outputNames[0]].data as Float32Array;
}

export async function estimateDepth({pixels,columns,rows}:Drawing){
  const net=await session('depth');
  try{
    const n=266,w=4*columns,h=7*rows;
    const data=new Float32Array(3*n*n);
    const mean=[.485,.456,.406],sd=[.229,.224,.225];
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=(Math.floor(y*h/n)*w+Math.floor(x*w/n))*4;
      for(let c=0;c<3;c++)data[c*n*n+y*n+x]=((pixels[i+c]/255-1)*pixels[i+3]/255+1-mean[c])/sd[c];
    }
    const result=await run(net,data,n);
    let lo=Infinity,hi=-Infinity;
    for(const value of result){lo=Math.min(lo,value);hi=Math.max(hi,value);}
    const depth=new Float32Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)
      depth[y*w+x]=(result[Math.floor(y*n/h)*n+Math.floor(x*n/w)]-lo)/Math.max(1e-6,hi-lo);
    return depth;
  }finally{await net.release();}
}

export async function selectDrawing(input:Drawing,source:Float32Array,options:string[]){
  const net=await session('vision');
  try{
    const n=224,w=input.columns*4,h=input.rows*7,scale=n/Math.max(w,h);
    const mean=[.48145466,.4578275,.40821073],sd=[.26862954,.26130258,.27577711];
    async function embed(ink:Float32Array){
      const data=new Float32Array(n*n*3);
      for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const a=Math.floor((x+.5-n/2)/scale+w/2),b=Math.floor((y+.5-n/2)/scale+h/2);
        const value=a<0||b<0||a>=w||b>=h?0:ink[b*w+a];
        for(let c=0;c<3;c++)data[c*n*n+y*n+x]=((input.dark?value:1-value)-mean[c])/sd[c];
      }
      const embedding=await run(net,data,n);
      const norm=Math.hypot(...embedding);
      return embedding.map(v=>v/norm);
    }
    const ref=await embed(source);
    let best=-Infinity,choice=options[0];
    for(const text of new Set(options)){
      const art=await embed(raster(text));
      const similarity=ref.reduce((sum,value,i)=>sum+value*art[i],0);
      if(similarity>best){best=similarity;choice=text;}
    }
    return choice;
  }finally{await net.release();}
}
