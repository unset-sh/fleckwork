// ORT exposes an image-element overload even in its WASM entry point.
// Workers only accept tensors. Make the DOM-only overload uncallable here.
type HTMLImageElement = never;
