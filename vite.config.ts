import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: 'apps/web',
  build: {
    outDir: '../../dist', emptyOutDir: true, assetsInlineLimit: 0,
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'calendar', test: /node_modules\/(?:@js-temporal|jsbi)\// },
    ] } } },
  },
  server: { fs: { allow: [fileURLToPath(new URL('.', import.meta.url))] } },
});
