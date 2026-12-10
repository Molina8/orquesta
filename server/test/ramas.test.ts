import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { prDeRama, branchInfo, removeBranch } from '../src/ramas.ts';

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();

/** Repositorio con main y una rama en su propia carpeta (worktree), con un commit que no está en main. */
function repo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-rama-'));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'p@p'); git(root, 'config', 'user.name', 'p');
  fs.writeFileSync(path.join(root, 'a.txt'), 'a'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'a');
  const dir = root + '-wt';
  git(root, 'worktree', 'add', '-q', '-b', 'mejora', dir, 'main');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b'); git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'b');
  return { root, dir, head: git(dir, 'rev-parse', 'HEAD'), fin: () => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('prDeRama: pregunta a gh por la PR de la rama; sin gh o sin PR, no hay', async () => {
  const llamadas: string[][] = [];
  const gh = async (_cwd: string, args: string[]) => { llamadas.push(args); return JSON.stringify({ number: 12, state: 'MERGED', url: 'https://github.com/x/y/pull/12', headRefOid: 'abc' }); };
  assert.deepEqual(await prDeRama('/tmp', 'mejora', gh), { number: 12, state: 'MERGED', url: 'https://github.com/x/y/pull/12', headRefOid: 'abc' });
  assert.deepEqual(llamadas[0].slice(0, 3), ['pr', 'view', 'mejora']);
  assert.equal(await prDeRama('/tmp', 'otra', async () => { throw new Error('no pull requests found'); }), null);
  assert.equal(await prDeRama('/tmp', 'otra2', async () => 'esto no es json'), null);
});

test('branchInfo: una PR fusionada en GitHub (aunque sea con squash) deja la rama lista para cerrar', async () => {
  const r = repo();
  try {
    const sinPr = await branchInfo(r.root, r.dir, 'mejora', 'main', async () => { throw new Error('sin PR'); });
    assert.equal(sinPr.pr, null);
    assert.equal(sinPr.cerrable, false);
    const fusionada = async () => JSON.stringify({ number: 3, state: 'MERGED', url: 'u', headRefOid: r.head });
    const info = await branchInfo(r.root, r.dir, 'mejora', 'main', fusionada);
    assert.equal(info.merged, false, 'con squash, git no ve la rama dentro de main');
    assert.equal(info.cerrable, true);
    // Con algo sin commit, o con un commit que no llegó a la PR, no se cierra sin preguntar.
    fs.writeFileSync(path.join(r.dir, 'c.txt'), 'c');
    assert.equal((await branchInfo(r.root, r.dir, 'mejora', 'main', fusionada)).cerrable, false);
    git(r.dir, 'add', '.'); git(r.dir, 'commit', '-qm', 'c');
    assert.equal((await branchInfo(r.root, r.dir, 'mejora', 'main', fusionada)).cerrable, false);
    // Abierta: todavía no.
    const abierta = async () => JSON.stringify({ number: 3, state: 'OPEN', url: 'u', headRefOid: git(r.dir, 'rev-parse', 'HEAD') });
    assert.equal((await branchInfo(r.root, r.dir, 'mejora', 'main', abierta)).cerrable, false);
  } finally { r.fin(); }
});

test('removeBranch: con la PR fusionada borra la carpeta y la rama sin pedir forzar', async () => {
  const r = repo();
  try {
    const fusionada = async () => JSON.stringify({ number: 3, state: 'MERGED', url: 'u', headRefOid: r.head });
    await assert.rejects(removeBranch(r.root, r.dir, 'mejora', 'main', false, async () => { throw new Error('sin PR'); }), /commit que no está/);
    await removeBranch(r.root, r.dir, 'mejora', 'main', false, fusionada);
    assert.equal(fs.existsSync(r.dir), false);
    assert.equal(git(r.root, 'branch', '--list', 'mejora'), '');
  } finally { r.fin(); }
});
