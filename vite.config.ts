import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` produces a normal static site in dist/ (for GitHub Pages).
// `npm run build:demo` produces one self-contained HTML file in dist-demo/,
// used for the hosted preview where separate asset files are not available.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'demo' ? [react(), viteSingleFile()] : [react()],
  build: {
    outDir: mode === 'demo' ? 'dist-demo' : 'dist',
    assetsInlineLimit: mode === 'demo' ? 100_000_000 : 4096,
    sourcemap: mode !== 'demo',
  },
  define: {
    __PLOTPROOF_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
  test: {
    include: ['tests/core/**/*.test.ts'],
    environment: 'node',
  },
}));
