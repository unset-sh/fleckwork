import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

// Vite 8's relative base keeps both the entry point and emitted module worker
// usable below a GitHub Pages repository path without knowing the final name.
const policy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "worker-src 'self'",
  "connect-src 'none'",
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
