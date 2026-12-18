// Copyright (c) 2026 Alex (Undefined6799)
import {renderBraille} from './renderer.js';

// Native module worker: the caller uses monotonically increasing IDs and ignores stale replies.
// Terminating/replacing this worker cancels CPU work immediately without retaining source pixels.
self.addEventListener('message',event=>{
  const message=event.data;
  if(!message||message.type!=='render'||!Number.isSafeInteger(message.id)||message.id<0)return;
  try{
    const result=renderBraille(message.input);
    self.postMessage({id:message.id,type:'result',result});
  }catch{
    self.postMessage({id:message.id,type:'error',message:'The picture could not be rendered. Try another image or change the character size.'});
  }
});
