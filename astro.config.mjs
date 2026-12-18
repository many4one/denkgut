import { defineConfig } from 'astro/config';

// Ausgabeordner wird vom Aufbau-Skript gesetzt; ohne Angabe .denkgut/dist.
export default defineConfig({
  site: process.env.DENKGUT_BASIS_URL ?? 'https://denkgut-test.invalid',
  outDir: process.env.DENKGUT_ASTRO_AUSGABE ?? '.denkgut/dist',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'never' },
  compressHTML: false,
  devToolbar: { enabled: false },
  vite: {
    css: { preprocessorOptions: { scss: { loadPaths: ['node_modules/@kern-ux/native/src/scss'], quietDeps: true, silenceDeprecations: ['import'] } } },
  },
});
