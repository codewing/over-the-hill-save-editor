import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** Short hash of the commit being built (+ "-dirty" with uncommitted changes), shown in the sidebar. */
function buildHash(): string {
  try {
    const hash = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim() !== '';
    return dirty ? `${hash}-dirty` : hash;
  } catch {
    return process.env.GITHUB_SHA?.slice(0, 7) ?? 'unknown';
  }
}

const hash = buildHash();
// available in index.html as %VITE_BUILD_HASH% / %VITE_BUILD_COMMIT%
process.env.VITE_BUILD_HASH = hash;
process.env.VITE_BUILD_COMMIT = hash.replace(/-dirty$/, '');

// Relative base so the build works from any sub-path (GitHub Pages, Netlify, a plain folder...).
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
});
