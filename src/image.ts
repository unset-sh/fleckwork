// Copyright (c) 2026 Alex (Undefined6799)
export interface DecodedImage { rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; originalWidth: number; originalHeight: number; }
export const MAX_FILE_BYTES=10*1024*1024;
export const MAX_IMAGE_PIXELS=40_000_000;
const TYPES=new Map([['image/png',[137,80,78,71,13,10,26,10]],['image/jpeg',[255,216,255]],['image/webp',[82,73,70,70]]]);

/** Decode local raster files only. No image or filename is stored or transmitted. */
export async function decodeImage(file: Blob,{signal,maxEdge=768}: {signal?: AbortSignal; maxEdge?: number}={}): Promise<DecodedImage>{
  signal?.throwIfAborted();
  if(!(file instanceof Blob)||!TYPES.has(file.type))throw new Error('Choose a PNG, JPEG or WebP image.');
  if(!file.size||file.size>MAX_FILE_BYTES)throw new Error('Choose a picture smaller than 10 MB.');
  if(!Number.isInteger(maxEdge)||maxEdge<1||maxEdge>1024)throw new RangeError('Working resolution must be between 1 and 1024 pixels.');
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer()),signature=TYPES.get(file.type);
  if(!signature)throw new Error('Choose a PNG, JPEG or WebP image.');
  if(!signature.every((byte,index)=>header[index]===byte)||(file.type==='image/webp'&&String.fromCharCode(...header.slice(8,12))!=='WEBP'))throw new Error('This file does not match its image type. Choose another picture.');
  signal?.throwIfAborted();
  let bitmap: ImageBitmap | undefined;
  try{
    bitmap=await createImageBitmap(file);signal?.throwIfAborted();
    const originalWidth=bitmap.width,originalHeight=bitmap.height;
    if(!originalWidth||!originalHeight||originalWidth*originalHeight>MAX_IMAGE_PIXELS)throw new Error('Choose a picture with no more than 40 megapixels.');
    const fit=Math.min(1,maxEdge/Math.max(originalWidth,originalHeight)),width=Math.max(1,Math.round(originalWidth*fit)),height=Math.max(1,Math.round(originalHeight*fit));
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('This browser cannot read the image.');
    ctx.drawImage(bitmap,0,0,width,height);const rgba=ctx.getImageData(0,0,width,height).data;signal?.throwIfAborted();
    return {rgba,width,height,originalWidth,originalHeight};
  }catch(error){
    if(typeof error==='object'&&error!==null&&'name' in error&&error.name==='AbortError')throw error;
    if(error instanceof Error&&/40 megapixels|browser cannot/.test(error.message))throw error;
    throw new Error('This picture could not be opened. Try another PNG, JPEG or WebP.');
  }finally{bitmap?.close();}
}
