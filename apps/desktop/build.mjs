import { build } from 'esbuild';

await build({
  entryPoints: ['apps/desktop/main.ts'],
  outfile: 'desktop-build/main.mjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  external: ['electron'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
