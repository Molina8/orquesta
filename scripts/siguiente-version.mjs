#!/usr/bin/env node
// Versión siguiente de Orquesta según las etiquetas de la pull request fusionada:
// «major», «minor» o «patch» (manda la más grande); sin ninguna, minor; con «sin versión», no se publica.
// Uso en la action: node scripts/siguiente-version.mjs '<etiquetas en JSON>' → imprime X.Y.Z (o nada si no toca).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function siguienteVersion(actual, etiquetas) {
  if (etiquetas.includes('sin versión')) return null;
  const [ma, mi, pa] = actual.split('.').map((x) => parseInt(x, 10) || 0);
  if (etiquetas.includes('major')) return `${ma + 1}.0.0`;
  if (etiquetas.includes('minor') || !etiquetas.includes('patch')) return `${ma}.${mi + 1}.0`;
  return `${ma}.${mi}.${pa + 1}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const actual = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/package.json'), 'utf8')).version;
  const v = siguienteVersion(actual, JSON.parse(process.argv[2] || '[]'));
  if (v) console.log(v);
}
