import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('docs', { recursive: true });
cpSync('pages', 'docs', { recursive: true });
// app.html = le coach en mode « appli plein écran » (sans barre de navigateur), à tester sur iOS 18
writeFileSync('docs/app.html', readFileSync('pages/coach.html', 'utf8')
  .replace('href="manifest.json"', 'href="manifest-app.json"')
  .replace('<meta name="apple-mobile-web-app-title"', '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title"'));
await build({ entryPoints: { coach: 'src/coach/main.js', table: 'src/table/main.js' }, bundle: true, format: 'esm', minify: true, target: ['safari15', 'chrome100'], outdir: 'docs', logLevel: 'info' });
