import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { prDeRama, branchInfo, removeBranch } from '../src/ramas.ts';

const gitEn = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();

/** Repositorio con main y una rama en su propia carpeta (worktree), con un commit que no está en main. */
function repo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-rama-'));
  gitEn(root, 'init', '-q', '-b', 'main');
  gitEn(root, 'config', 'user.email', 'p@p'); gitEn(root, 'config', 'user.name', 'p');
  fs.writeFileSync(path.join(root, 'a.txt'), 'a'); gitEn(root, 'add', '.'); gitEn(root, 'commit', '-qm', 'a');
  const dir = root + '-wt';
  gitEn(root, 'worktree', 'add', '-q', '-b', 'mejora', dir, 'main');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b'); gitEn(dir, 'add', '.'); gitEn(dir, 'commit', '-qm', 'b');
  return { root, dir, head: gitEn(dir, 'rev-parse', 'HEAD'), fin: () => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); } };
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
    gitEn(r.dir, 'add', '.'); gitEn(r.dir, 'commit', '-qm', 'c');
    assert.equal((await branchInfo(r.root, r.dir, 'mejora', 'main', fusionada)).cerrable, false);
    // Abierta: todavía no.
    const abierta = async () => JSON.stringify({ number: 3, state: 'OPEN', url: 'u', headRefOid: gitEn(r.dir, 'rev-parse', 'HEAD') });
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
    assert.equal(gitEn(r.root, 'branch', '--list', 'mejora'), '');
  } finally { r.fin(); }
});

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
  const pre = process.platform === 'darwin' ? 'mac' : 'orq'; // en un Mac llevan otro nombre: así no chocan con las del servidor al mover sesiones
  assert.equal(r.branch, `orquesta/${pre}-1`);
  assert.ok(fs.existsSync(path.join(r.cwd, 'a.txt')));
  // La siguiente es el ticket siguiente, aunque la primera ya no exista.
  git(d, 'worktree', 'remove', '--force', r.dir); git(d, 'branch', '-D', r.branch);
  const r2 = await ramaSiSePuede(d, 'Otra cosa', 'efgh5678-0000');
  assert.ok(r2);
  assert.equal(r2.branch, `orquesta/${pre}-2`);
  git(d, 'worktree', 'remove', '--force', r2.dir);
});
