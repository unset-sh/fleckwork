import {onTestFinished} from 'bun:test';

// Native interop boundary: these deliberately partial doubles are runtime values,
// never declarations that pretend to implement Document or Canvas in full.
// Call inside test.serial: browser globals are shared by Bun's test process.
export function globals(values:Record<string,unknown>):void{
  for(const [key,value] of Object.entries(values)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    onTestFinished(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else Reflect.deleteProperty(globalThis,key);});
  }
}
export function deferred<T>(){
  let resolve:(value:T)=>void=()=>{throw new Error('Deferred promise is not initialized.');};
  const promise=new Promise<T>(settle=>{resolve=settle;});
  return {promise,resolve};
}
