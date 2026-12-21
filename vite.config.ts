import {readFileSync} from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Vite 8's relative base keeps both the entry point and emitted module worker
// usable below a GitHub Pages repository path without knowing the final name.
const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "worker-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, sourcemap: false, target: 'es2022' },
  worker: { format: 'es' },
  plugins: [
    svelte(),
    {
      name: 'optional-vision-assets',
      apply: 'build',
      generateBundle() {
        for(const name of ['ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.mjs']){
          this.emitFile({type:'asset',fileName:'models/'+name,source:readFileSync('node_modules/onnxruntime-web/dist/'+name)});
        }
        this.emitFile({type:'asset',fileName:'models/manifest.json',source:readFileSync('src/lib/models.json')});
      },
    },
    {
      name: 'production-content-policy',
      apply: 'build',
      // Vite's HTML transform supplies the policy only in the production output;
      // development retains Vite's normal local module/HMR behavior.
      transformIndexHtml() {
        return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }];
      },
    },
  ],
});
