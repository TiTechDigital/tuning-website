// Static build: bundles the lazy 3D intro and assembles the deployable site into ./public
import { build } from 'esbuild';
import { rm, mkdir, cp } from 'node:fs/promises';
await rm('public', { recursive: true, force: true });
await mkdir('public/assets/js', { recursive: true });
await build({ entryPoints: ['src/intro3d.js'], bundle: true, minify: true, format: 'esm', target: 'es2020', outfile: 'public/assets/js/intro3d.js', legalComments: 'none', logLevel: 'info' });
for (const f of ['index.html', 'style.css', 'intro.js']) await cp(f, `public/${f}`);
await cp('assets/models', 'public/assets/models', { recursive: true, filter: s => !s.endsWith('.md') });
await cp('assets/audio', 'public/assets/audio', { recursive: true, filter: s => !s.endsWith('.md') }).catch(() => {});
await cp('assets/img', 'public/assets/img', { recursive: true });
await cp('assets/fonts', 'public/assets/fonts', { recursive: true });
console.log('built → public/');
