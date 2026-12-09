import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// La versión de Orquesta es la de server/package.json; la web y la app de escritorio deben llevar la misma,
// porque los instaladores (.exe, .dmg) salen con el número de tauri.conf.json.
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const json = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));

test('todas las partes llevan la versión de Orquesta', () => {
  const v = json('server/package.json').version;
  assert.equal(json('web/package.json').version, v, 'web/package.json');
  assert.equal(json('desktop/package.json').version, v, 'desktop/package.json');
  assert.equal(json('desktop/src-tauri/tauri.conf.json').version, v, 'tauri.conf.json');
  const cargo = fs.readFileSync(path.join(ROOT, 'desktop/src-tauri/Cargo.toml'), 'utf8').match(/^version = "([^"]+)"/m)?.[1];
  assert.equal(cargo, v, 'Cargo.toml');
});
