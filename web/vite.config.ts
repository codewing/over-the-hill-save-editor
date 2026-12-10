import { defineConfig } from 'vite';

// Relative base so the build works from any sub-path (GitHub Pages, Netlify, a plain folder...).
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
});
