import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe' }).toString().trim();

test('ramas: «si se puede» en una carpeta sin git sigue sin rama y sin error', async () => {
  const { ramaSiSePuede } = await import('../src/ramas.ts');
  assert.equal(await ramaSiSePuede(tmp('sin-git-'), 'Contestar correo', 'abcd1234-0000'), null);
});

test('ramas: «si se puede» en un repositorio sin commits sigue sin rama', async () => {
  const { ramaSiSePuede } = await import('../src/ramas.ts');
  const d = tmp('vacio-'); git(d, 'init', '-q', '-b', 'main');
  assert.equal(await ramaSiSePuede(d, 'Algo', 'abcd1234-0000'), null);
});

test('ramas: «si se puede» en un repositorio con commits crea la rama propia desde la rama actual', async () => {
  const { ramaSiSePuede } = await import('../src/ramas.ts');
  const d = tmp('repo-'); git(d, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(d, 'a.txt'), 'hola');
  git(d, 'add', '.'); git(d, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'inicio');
  const r = await ramaSiSePuede(d, 'Arreglar menú', 'abcd1234-0000');
  assert.ok(r);
  assert.equal(r.base, 'main');
  assert.match(r.branch, /^orquesta\/arreglar-menu-abcd$/);
  assert.ok(fs.existsSync(path.join(r.cwd, 'a.txt')));
  git(d, 'worktree', 'remove', '--force', r.dir);
});
