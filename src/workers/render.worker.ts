// Copyright (c) 2026 Alex (Undefined6799)
import { renderBraille } from '../lib/renderer.ts';
import { isRecord, isRenderInput } from '../lib/types.ts';
import type { RenderResponse } from '../lib/types.ts';

// Terminating/replacing this worker cancels CPU work without retaining source pixels.
self.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = event.data;
  if (!isRecord(message) || message.type !== 'render' || typeof message.id !== 'number' || !Number.isSafeInteger(message.id) || message.id < 0) return;
  let response: RenderResponse;
  try {
    if (!isRenderInput(message.input)) throw new TypeError('Invalid rendering input.');
    const text=message.textInput;
    if(text!==undefined && !isRenderInput(text))throw new TypeError('Invalid text rendering input.');
    response = { id: message.id, type: 'result', result: renderBraille(message.input),
      textResult:text ? renderBraille(text) : undefined };
  } catch {
    response = { id: message.id, type: 'error', message: 'The picture could not be rendered. Try another image or change the character size.' };
  }
  self.postMessage(response);
});
