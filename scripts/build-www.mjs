// Prepara la cartella www per l'app Android (Capacitor) a partire dai file del sito.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const OUT = 'www';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/cap`, { recursive: true });
for (const f of ['index.html', 'app.js', 'styles.css', 'manifest.webmanifest']) cpSync(f, `${OUT}/${f}`);
for (const d of ['icons', 'vendor']) cpSync(d, `${OUT}/${d}`, { recursive: true });

const libs = {
  'capacitor.js': 'node_modules/@capacitor/core/dist/capacitor.js',
  'synapse.js': 'node_modules/@capacitor/synapse/dist/synapse.js',
  'app.js': 'node_modules/@capacitor/app/dist/plugin.js',
  'filesystem.js': 'node_modules/@capacitor/filesystem/dist/plugin.js',
  'share.js': 'node_modules/@capacitor/share/dist/plugin.js',
  'notifiche.js': 'node_modules/@capacitor/local-notifications/dist/plugin.js',
};
for (const [name, src] of Object.entries(libs)) cpSync(src, `${OUT}/cap/${name}`);
// il plugin Filesystem si aspetta la variabile globale "synapse"
writeFileSync(`${OUT}/cap/synapse.js`, readFileSync(`${OUT}/cap/synapse.js`, 'utf8') + '\nwindow.synapse = window.outsystemsSynapse;\n');

let html = readFileSync(`${OUT}/index.html`, 'utf8');
const tags = Object.keys(libs).map(n => `<script src="cap/${n}"></script>`).join('\n');
html = html.replace('<script src="app.js"></script>', `${tags}\n<script src="app.js"></script>`);
html = html.replace('<link rel="manifest" href="manifest.webmanifest">\n', '');
writeFileSync(`${OUT}/index.html`, html);

const version = process.env.APP_VERSION;
if (version) {
  const js = readFileSync(`${OUT}/app.js`, 'utf8').replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`);
  writeFileSync(`${OUT}/app.js`, js);
}
console.log('www pronto' + (version ? ` (versione ${version})` : ''));
