import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('docs', { recursive: true });
cpSync('pages', 'docs', { recursive: true });
// app.html = le coach en mode « appli plein écran » (sans barre de navigateur), à tester sur iOS 18
writeFileSync('docs/app.html', readFileSync('pages/coach.html', 'utf8')
  .replace('href="manifest.json"', 'href="manifest-app.json"')
  .replace('<meta name="apple-mobile-web-app-title"', '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title"'));
await build({ entryPoints: { coach: 'src/coach/main.js', table: 'src/table/main.js' }, bundle: true, format: 'esm', minify: true, target: ['safari15', 'chrome100'], outdir: 'docs', logLevel: 'info' });

// Appli iPhone : une seule page autonome (l'écran de droite), chargée par le projet Xcode du dossier ios/
const js = await build({ entryPoints: ['src/lecteur/main.js'], bundle: true, format: 'iife', minify: true, target: ['safari17'], write: false });
mkdirSync('ios/PokerEntraineur/web', { recursive: true });
writeFileSync('ios/PokerEntraineur/web/index.html', readFileSync('src/lecteur/page.html', 'utf8')
  .replace('<script src="lecteur.js"></script>', () => `<script>${js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`));
// Table en un seul fichier, à ouvrir d'un double-clic sur l'ordinateur (sans site ni internet)
const tb = await build({ entryPoints: ['src/table/main.js'], bundle: true, format: 'iife', minify: true, target: ['safari16'], write: false });
mkdirSync('ordinateur', { recursive: true });
let seule = readFileSync('docs/table.html', 'utf8');
for (const m of seule.match(/<link[^>]*rel="stylesheet"[^>]*>/g) || []) seule = seule.replace(m, () => `<style>${readFileSync('docs/' + m.match(/href="([^"]+)"/)[1], 'utf8')}</style>`);
writeFileSync('ordinateur/table-poker.html', seule.replace('<script type="module" src="table.js"></script>', () => `<script>${tb.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`));
