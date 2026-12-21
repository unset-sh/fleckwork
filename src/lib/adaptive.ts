import atlas from './alphabet.json';
import model from './recovery.json';

export interface Drawing {
  pixels:Uint8ClampedArray;
  columns:number;
  rows:number;
  ascii:boolean;
  dark:boolean;
  depth:boolean;
  vision:boolean;
}
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const bound=(i:number,n:number)=>Math.max(0,Math.min(n-1,i));
const chars=Array.from(atlas.chars);
const ink=Float32Array.from(atlas.ink,v=>v/255);
const means=chars.map((_,i)=>ink.subarray(i*28,i*28+28).reduce((a,b)=>a+b,0)/28);

function blur(x:Float32Array,w:number,sx:number,sy=sx){
  const h=x.length/w;
  for(const [stride,n,sigma] of [[1,w,sx],[w,h,sy]]){
    const r=Math.ceil(sigma*2.5);
    const kernel=Array.from({length:2*r+1},(_,i)=>Math.exp(-.5*((i-r)/sigma)**2));
    const sum=kernel.reduce((a,b)=>a+b);
    const out=new Float32Array(x.length);
    for(let i=0;i<x.length;i++){
      const p=Math.floor(i/stride)%n;
      let value=0;
      for(let k=-r;k<=r;k++)value+=kernel[k+r]*x[i+(bound(p+k,n)-p)*stride];
      out[i]=value/sum;
    }
    x=out;
  }
  return x;
}

// Fixed hidden layers with trained tone and edge readouts. Reuse scratch
// space for the whole image, including on mobile.
function network(weights:number[],bias:number[],readout:number[]){
  const units=bias.length;
  const hidden=new Float32Array(units);
  return (input:Float32Array,centre:number,scale:number)=>{
    hidden.set(bias);
    let tone=readout[0],edge=readout[1];
    for(let i=0;i<input.length;i++){
      tone+=input[i]*readout[2*i+2];
      edge+=input[i]*readout[2*i+3];
      const value=(input[i]-centre)*scale;
      for(let j=0;j<units;j++)hidden[j]+=value*weights[i*units+j];
    }
    for(let j=0;j<units;j++){
      const value=Math.tanh(hidden[j]),k=2*(input.length+1+j);
      tone+=value*readout[k];edge+=value*readout[k+1];
    }
    return [tone,edge];
  };
}
const shape=network(model.shape.w,model.shape.b,model.shape.coef);
const recover=network(model.recovery.W,model.recovery.b,model.recovery.coef);
export function guide(input:Drawing,depth?:Float32Array){
  const {columns,rows,pixels,dark}=input,w=columns*4,h=rows*7;
  if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<1||columns>256||rows<1||rows>256||pixels.length!==4*w*h)
    throw new RangeError('Invalid drawing grid');
  const x=new Float32Array(w*h);
  for(let i=0;i<x.length;i++){
    const j=i*4,light=(.2126*pixels[j]+.7152*pixels[j+1]+.0722*pixels[j+2])/255;
    x[i]=(dark?light:1-light)*pixels[j+3]/255;
  }
  const broad=blur(x,w,2.3),soft=blur(x,w,.93),fine=blur(x,w,.65);
  const z=x.slice(),patch=new Float32Array(50),v=new Float32Array(31);
  const step=columns*rows>5000?4:columns*rows>1200?2:1;
  const depthBlur=depth&&blur(depth,w,2);
  // At large sizes estimate the correction on a coarser lattice while
  // retaining all 28 original samples per character for glyph matching.
  for(let y=0;y<h;y+=step)for(let a=0;a<w;a+=step){
    const i=y*w+a;
    let k=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      patch[k]=x[bound(y+dy,h)*w+bound(a+dx,w)];
      patch[k+25]=soft[bound(y+dy*2,h)*w+bound(a+dx*2,w)];
      v[k]=(patch[k]-x[i])*3;k++;
    }
    const edge=clamp(1.35*Math.hypot(fine[y*w+bound(a+1,w)]-fine[y*w+bound(a-1,w)],
      fine[bound(y+1,h)*w+a]-fine[bound(y-1,h)*w+a]));
    // No semantic labels are assumed for an unfamiliar picture.
    v.set([x[i],x[i]-broad[i],0,0,Math.log2(columns)/8,broad[i]],25);
    const [tone,line]=shape(patch,x[i],3);
    const [delta,extra]=recover(v,0,1);
    const strength=clamp((line+edge+extra+model.recovery.coef[257]*edge)/2);
    const adjust=.32*(clamp(tone)-x[i])+.24*(delta+model.recovery.coef[256]*edge);
    for(let b=y;b<Math.min(y+step,h);b++)for(let c=a;c<Math.min(a+step,w);c++){
      const p=b*w+c;
      const relief=depth&&depthBlur?Math.abs(depth[p]-depthBlur[p]):0;
      z[p]=x[p]<.001||x[p]>.999 ? x[p] : clamp(x[p]+adjust+(x[p]-broad[p])*(.15+.45*strength+1.8*relief));
    }
  }
  return {x,z,broad};
}

export function draw(input:Drawing,fields:ReturnType<typeof guide>,contrast=1){
  const {columns,rows,ascii}=input,{x,z,broad}=fields;
  const w=columns*4,sx=.39+Math.min(columns/48,1.3),sy=.38+Math.min(rows/24,1.3);
  const scale=(v:number)=>Math.min(2,Math.max(-2,Math.log2(v)));
  const u=scale(columns/24),v=scale(rows/12);
  const target=z.map(value=>value<.001||value>.999 ? value : clamp((value-.5)*contrast+.5));
  const layers=[target,blur(x,w,sx,sy),blur(target,w,sx,sy),broad];
  const limit=ascii?95:chars.length;
  const bank=Array.from({length:limit},(_,i)=>blur(ink.subarray(i*28,i*28+28),4,sx,sy));
  const f=new Float32Array(200),goal=new Float32Array(28);
  const lines:string[]=[];
  for(let y=0;y<rows;y++){
    let line='';
    for(let a=0;a<columns;a++){
      f[0]=1;
      let mean=0;
      for(let j=0;j<28;j++){
        const p=(7*y+Math.floor(j/4))*w+4*a+j%4;
        mean+=f[1+j]=target[p];
        for(let k=1;k<4;k++)f[88+28*k+j]=layers[k][p];
      }
      mean/=28;
      if(mean<.006){line+=' ';continue;}
      for(let j=0;j<29;j++){
        f[29+j]=f[j]*u;f[58+j]=f[j]*v;f[87+j]=f[j]*(u*u+v*v)/4;
      }
      goal.fill(0);
      for(let j=0;j<f.length;j++)for(let k=0;k<28;k++){
        const offset=j*28+k;
        const weight=.8*model.context.aware[offset]+(j<116?.2*model.glyph.aware[offset]:0);
        goal[k]+=weight*f[j];
      }
      let best=Infinity,chosen=0;
      for(let i=0;i<limit;i++){
        let loss=18*(mean-means[i])**2;
        if(loss>=best)continue;
        const g=bank[i];
        for(let j=0;j<28 && loss<best;j++)
          loss+=(goal[j]-g[j])**2+.16*(f[1+j]-ink[28*i+j])**2;
        if(loss<best){best=loss;chosen=i;}
      }
      line+=chars[chosen];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function raster(text:string){
  const lines=text.split('\n'),width=Array.from(lines[0]).length*4;
  const pixels=new Float32Array(width*lines.length*7);
  lines.forEach((line,y)=>Array.from(line).forEach((char,x)=>{
    const start=chars.indexOf(char)*28;
    for(let j=0;j<28;j++)pixels[(7*y+Math.floor(j/4))*width+x*4+j%4]=ink[start+j];
  }));
  return pixels;
}
