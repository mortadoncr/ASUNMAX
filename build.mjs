import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('docs', { recursive: true });
cpSync('pages', 'docs', { recursive: true });
// app.html = le coach en mode « appli plein écran » (sans barre de navigateur), à tester sur iOS 18
writeFileSync('docs/app.html', readFileSync('pages/coach.html', 'utf8')
  .replace('href="manifest.json"', 'href="manifest-app.json"')
  .replace('<meta name="apple-mobile-web-app-title"', '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title"'));
await build({ entryPoints: { coach: 'src/coach/main.js', table: 'src/table/main.js' }, bundle: true, format: 'esm', minify: true, target: ['safari15', 'chrome100'], outdir: 'docs', logLevel: 'info' });

// Version iPhone : une seule page autonome (rien à télécharger), chargée par l'appli Xcode du dossier ios/
const js = await build({ entryPoints: ['src/table/main.js'], bundle: true, format: 'iife', minify: true, target: ['safari15'], write: false });
mkdirSync('ios/PokerEntraineur/web', { recursive: true });
writeFileSync('ios/PokerEntraineur/web/index.html', readFileSync('pages/table.html', 'utf8')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${readFileSync('pages/style.css', 'utf8')}</style>`)
  .replace('<script type="module" src="table.js"></script>', () => `<script>${js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`));
