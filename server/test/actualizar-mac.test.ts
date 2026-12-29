// scripts/actualizar-mac.sh: lo que abre en la Terminal el botón «Actualizar» de la app nativa. Aquí, con los programas de Apple
// de mentira; en un Mac de verdad lo prueba .github/workflows/apple.yml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GUION = path.resolve(import.meta.dirname, '..', '..', 'scripts', 'actualizar-mac.sh');
const git = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** Un repositorio con dos versiones, su copia en la primera, y una app instalada. */
function preparar() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'orq act '));
  const origen = path.join(raiz, 'origen'), codigo = path.join(raiz, "mi código d'aquí"), app = path.join(raiz, 'Aplicaciones', 'Orquesta nativa.app'), bin = path.join(raiz, 'bin'), casa = path.join(raiz, 'casa');
  for (const d of [path.join(origen, 'apple'), app, bin, casa]) fs.mkdirSync(d, { recursive: true });
  const version = (v: string) => { fs.writeFileSync(path.join(origen, 'apple', 'project.yml'), v); git(origen, 'add', '-A'); git(origen, 'commit', '-qm', v); };
  execFileSync('git', ['init', '-q', '-b', 'main', origen]); version('uno');
  execFileSync('git', ['clone', '-q', origen, codigo], { stdio: 'ignore' }); version('dos');
  git(origen, 'switch', '-qc', 'otra'); version('de la otra rama'); git(origen, 'switch', '-q', 'main');
  fs.writeFileSync(path.join(app, 'que'), 'vieja');
  const falso = (n: string, t: string) => fs.writeFileSync(path.join(bin, n), `#!/bin/bash\necho "${n} $*" >> '${raiz}/hecho'\n${t}\n`, { mode: 0o755 });
  // Compila «copiando» project.yml dentro de la app, para saber qué versión ha salido.
  falso('xcodebuild', `[ "$1" = -version ] && exit 0
[ -n "$NO_COMPILA" ] && { echo "error: no compila"; exit 65; }
while [ $# -gt 0 ]; do [ "$1" = -derivedDataPath ] && d=$2; shift; done
mkdir -p "$d/Build/Products/Release/Orquesta.app"; cp project.yml "$d/Build/Products/Release/Orquesta.app/que"`);
  falso('ditto', 'cp -R "$1" "$2"'); falso('pgrep', '[ -n "$NO_SE_CIERRA" ]'); falso('sleep', '');
  falso('defaults', 'echo app.orquesta.nativa');
  for (const n of ['xcodegen', 'osascript', 'open']) falso(n, '');
  const lanzar = (args: string[] = [], env: Record<string, string> = {}) => {
    const r = spawnSync('/bin/bash', [GUION, ...args], { encoding: 'utf8', env: { ...process.env, HOME: casa, PATH: `${bin}:${process.env.PATH}`, ORQ_CODIGO: codigo, ORQ_APP: app, ...env } });
    return { codigo: r.status, salida: r.stdout + r.stderr };
  };
  return { raiz, codigo, app, lanzar, que: () => fs.readFileSync(path.join(app, 'que'), 'utf8'), hecho: () => fs.readFileSync(path.join(raiz, 'hecho'), 'utf8') };
}

test('trae la última versión, la compila, cambia la app y la abre', () => {
  const p = preparar(), r = p.lanzar();
  assert.equal(r.codigo, 0, r.salida);
  assert.equal(p.que(), 'dos');
  assert.match(p.hecho(), /open .*Orquesta nativa\.app/);
  assert.deepEqual(fs.readdirSync(path.dirname(p.app)), ['Orquesta nativa.app'], 'no deja restos');
  // La app solo se cierra cuando la nueva ya está compilada.
  assert.ok(p.hecho().indexOf('-derivedDataPath') < p.hecho().indexOf('osascript'));
});

test('con una rama, instala esa rama; sin nada, vuelve a main', () => {
  const p = preparar();
  assert.equal(p.lanzar(['otra']).codigo, 0); assert.equal(p.que(), 'de la otra rama');
  assert.equal(p.lanzar().codigo, 0); assert.equal(p.que(), 'dos');
});

test('si algo falla, la app que había sigue en su sitio y se dice por qué', () => {
  for (const [env, motivo] of [[{ NO_COMPILA: '1' }, /FALLO .*compil/], [{ NO_SE_CIERRA: '1' }, /FALLO .*[Cc]iérrala/], [{ ORQ_CODIGO: '/no/existe' }, /FALLO No encuentro el código/]] as [Record<string, string>, RegExp][]) {
    const p = preparar(), r = p.lanzar([], env);
    assert.notEqual(r.codigo, 0); assert.match(r.salida, motivo);
    assert.equal(p.que(), 'vieja'); assert.deepEqual(fs.readdirSync(path.dirname(p.app)), ['Orquesta nativa.app']);
  }
});
