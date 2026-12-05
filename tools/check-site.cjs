// Перевірка сайту перед публікацією: усі файли з index.html / sw.js існують, однакова версія ?v=,
// JavaScript без синтаксичних помилок. Саме відсутні файли колись давали «OFFLINE» після оновлення.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const errors = [];
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1])
  .filter(u => !/^(https?:|data:|#|mailto:)/.test(u));
const versions = new Set();
for (const ref of refs) {
  const [file, query] = ref.split('?');
  const v = /(?:^|&)v=(\d+)/.exec(query || '');
  if (v) versions.add(v[1]);
  if (!fs.existsSync(path.join(root, file))) errors.push(`index.html посилається на відсутній файл: ${file}`);
}
if (versions.size > 1) errors.push(`різні версії ?v= в index.html: ${[...versions].join(', ')}`);

// файли, які завантажує код (geojson, іконки, sw.js)
const code = fs.readdirSync(root).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
for (const m of code.matchAll(/['"]([\w./-]+\.(?:geojson|png|webmanifest))['"]/g)) {
  if (!fs.existsSync(path.join(root, m[1]))) errors.push(`код посилається на відсутній файл: ${m[1]}`);
}
if (/serviceWorker\.register\('sw\.js'\)/.test(code) && !fs.existsSync(path.join(root, 'sw.js'))) errors.push('немає sw.js');
const sw = fs.existsSync(path.join(root, 'sw.js')) ? fs.readFileSync(path.join(root, 'sw.js'), 'utf8') : '';
const swVer = /SHELL = 'am-shell-v(\d+)'/.exec(sw);
if (swVer && versions.size === 1 && swVer[1] !== [...versions][0]) errors.push(`sw.js (v${swVer[1]}) не збігається з версією сайту (v${[...versions][0]})`);
// файли з ?v= у PRECACHE теж мають бути поточної версії — інакше офлайн підтягнеться старий app.js
for (const m of sw.matchAll(/'([\w./-]+)\?v=(\d+)'/g)) {
  if (versions.size === 1 && m[2] !== [...versions][0]) errors.push(`sw.js PRECACHE: ${m[1]}?v=${m[2]} замість v${[...versions][0]}`);
}

for (const f of fs.readdirSync(root).filter(f => /\.(c?js)$/.test(f))) {
  try { execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' }); }
  catch (e) { errors.push(`синтаксична помилка в ${f}: ${String(e.stderr).split('\n').slice(0, 4).join(' ')}`); }
}

if (errors.length) { console.error('✕ ' + errors.join('\n✕ ')); process.exit(1); }
console.log(`✓ index.html: ${refs.length} посилань, версія v${[...versions][0] || '—'}; JS без синтаксичних помилок`);
