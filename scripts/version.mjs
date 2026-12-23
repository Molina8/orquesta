#!/usr/bin/env node
// Pone la misma versión en todas las partes de Orquesta. Uso: node scripts/version.mjs 1.4.0
import fs from 'node:fs';
import path from 'node:path';

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('Uso: node scripts/version.mjs X.Y.Z'); process.exit(1); }
const ROOT = path.resolve(import.meta.dirname, '..');
for (const f of ['server/package.json', 'web/package.json', 'desktop/package.json', 'desktop/src-tauri/tauri.conf.json']) {
  const file = path.join(ROOT, f);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/("version":\s*")[^"]+(")/, `$1${v}$2`));
}
// Los package-lock.json también llevan la versión: si no, npm la cambia al instalar y la instalación queda «con cambios».
for (const f of ['server/package-lock.json', 'web/package-lock.json', 'desktop/package-lock.json']) {
  const file = path.join(ROOT, f);
  if (!fs.existsSync(file)) continue;
  const l = JSON.parse(fs.readFileSync(file, 'utf8'));
  l.version = v;
  if (l.packages?.['']) l.packages[''].version = v;
  fs.writeFileSync(file, JSON.stringify(l, null, 2) + '\n');
}
const cargo = path.join(ROOT, 'desktop/src-tauri/Cargo.toml');
fs.writeFileSync(cargo, fs.readFileSync(cargo, 'utf8').replace(/^version = "[^"]+"/m, `version = "${v}"`));
const apple = path.join(ROOT, 'apple/project.yml');
fs.writeFileSync(apple, fs.readFileSync(apple, 'utf8').replace(/^(\s*MARKETING_VERSION: ).*$/m, `$1${v}`));
console.log(`Versión ${v} en server, web, escritorio y apps de Apple.`);
