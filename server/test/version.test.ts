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
  const apple = fs.readFileSync(path.join(ROOT, 'apple/project.yml'), 'utf8').match(/^\s*MARKETING_VERSION: (.+)$/m)?.[1];
  assert.equal(apple, v, 'apple/project.yml');
});

// Al fusionar una PR en main se publica sola la versión siguiente, según su etiqueta (ver .github/workflows/publicar.yml).
import { siguienteVersion } from '../../scripts/siguiente-version.mjs';

test('la versión siguiente sale de la etiqueta de la pull request', () => {
  assert.equal(siguienteVersion('1.11.0', ['major']), '2.0.0');
  assert.equal(siguienteVersion('1.11.3', ['minor']), '1.12.0');
  assert.equal(siguienteVersion('1.11.3', ['patch', 'bug']), '1.11.4');
  assert.equal(siguienteVersion('1.11.3', []), '1.12.0', 'sin etiqueta: minor');
  assert.equal(siguienteVersion('1.11.3', ['enhancement']), '1.12.0');
  assert.equal(siguienteVersion('1.11.3', ['patch', 'major']), '2.0.0', 'manda la más grande');
  assert.equal(siguienteVersion('1.11.3', ['sin versión', 'minor']), null, 'sin versión: no se publica');
});

test('los package-lock.json llevan la misma versión (si no, npm los cambia al actualizar y la instalación queda «con cambios»)', () => {
  const v = json('server/package.json').version;
  for (const f of ['server/package-lock.json', 'web/package-lock.json', 'desktop/package-lock.json']) {
    const l = json(f);
    assert.equal(l.version, v, f);
    assert.equal(l.packages[''].version, v, f + ' (packages[""])');
  }
});
