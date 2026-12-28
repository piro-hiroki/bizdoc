import { defineConfig } from 'vite';

// ブラウザ版（web/）。静的なファイルだけになるので、どこにでも置ける。
export default defineConfig({
  root: 'web',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  optimizeDeps: { exclude: ['@myriaddreamin/typst-ts-web-compiler', '@myriaddreamin/typst-ts-renderer'] },
  server: { port: 5183, strictPort: true, fs: { allow: ['..'] } },
});
