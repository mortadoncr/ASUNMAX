import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('docs', { recursive: true });
cpSync('pages', 'docs', { recursive: true });
await build({ entryPoints: { coach: 'src/coach/main.js', table: 'src/table/main.js' }, bundle: true, format: 'esm', minify: true, target: ['safari15', 'chrome100'], outdir: 'docs', logLevel: 'info' });
