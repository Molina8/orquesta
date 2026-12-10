// Ramas propias: cada sesión puede trabajar en un git worktree aparte (~/.orquesta/ramas/…),
// para que varias sesiones sobre el mismo proyecto no se pisen. Se crean con `git worktree add`;
// cada una acaba en una pull request que se fusiona cuando el usuario la valida; borrarlas lo hace Orquesta.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.ts';

const run = promisify(execFile);
const git = async (cwd: string, ...args: string[]) => (await run('git', ['-C', cwd, ...args], { maxBuffer: 8e6 })).stdout.trim();
export const RAMAS_DIR = path.join(DATA, 'ramas');

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'sesion';

/** Crea la rama y su carpeta a partir de la rama actual del proyecto. */
export async function createBranch(projectPath: string, name: string, id: string) {
  let root: string;
  try { root = await git(projectPath, 'rev-parse', '--show-toplevel'); } catch { throw new Error('Para trabajar en una rama propia, la carpeta del proyecto tiene que ser un repositorio git'); }
  try { await git(root, 'rev-parse', '--verify', 'HEAD'); } catch { throw new Error('El repositorio no tiene ningún commit todavía: haz el primero antes de abrir ramas'); }
  const base = (await git(root, 'branch', '--show-current')) || (await git(root, 'rev-parse', '--short', 'HEAD'));
  const branch = `orquesta/${slug(name)}-${id.slice(0, 4)}`;
  const dir = path.join(RAMAS_DIR, `${path.basename(root)}-${id.slice(0, 8)}`);
  fs.mkdirSync(RAMAS_DIR, { recursive: true });
  await git(root, 'worktree', 'add', '-b', branch, dir, 'HEAD');
  // Los .env no están en git pero suelen hacer falta para arrancar el proyecto.
  for (const f of fs.readdirSync(root)) {
    if (/^\.env(\..+)?$/.test(f) && fs.statSync(path.join(root, f)).isFile()) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  }
  // Si la sesión trabajaba en una subcarpeta del repositorio, sigue en la misma subcarpeta dentro de la rama.
  const rel = path.relative(root, projectPath);
  return { root, base, branch, cwd: rel && !rel.startsWith('..') ? path.join(dir, rel) : dir, dir };
}

/** Rama propia si la carpeta es un repositorio git con algún commit; si no, null (la sesión trabaja en la carpeta, sin error). */
export async function ramaSiSePuede(projectPath: string, name: string, id: string) {
  try {
    const root = await git(projectPath, 'rev-parse', '--show-toplevel');
    await git(root, 'rev-parse', '--verify', 'HEAD');
  } catch { return null; }
  return createBranch(projectPath, name, id);
}

/** Situación de la rama respecto a la de partida. */
export async function branchInfo(root: string, dir: string, branch: string, base: string) {
  if (!fs.existsSync(dir)) return { exists: false, branch, base, ahead: 0, behind: 0, dirty: 0, merged: false };
  const [counts, dirty] = await Promise.all([
    git(dir, 'rev-list', '--left-right', '--count', `${base}...${branch}`).catch(() => '0\t0'),
    git(dir, 'status', '--porcelain').catch(() => ''),
  ]);
  const [behind, ahead] = counts.split(/\s+/).map(Number);
  const merged = await git(root, 'merge-base', '--is-ancestor', branch, base).then(() => true, () => false);
  return { exists: true, branch, base, ahead: ahead || 0, behind: behind || 0, dirty: dirty ? dirty.split('\n').length : 0, merged };
}

/** Quita la carpeta de la rama y la rama. Sin `force`, solo si ya está llevada a la principal y no hay cambios sueltos. */
export async function removeBranch(root: string, dir: string, branch: string, base: string, force = false) {
  const info = await branchInfo(root, dir, branch, base);
  if (!force && info.exists && info.dirty) throw new Error(`Hay ${info.dirty} archivo${info.dirty === 1 ? '' : 's'} sin guardar en la rama`);
  if (!force && !info.merged && info.ahead) throw new Error(`La rama tiene ${info.ahead === 1 ? '1 commit que no está' : `${info.ahead} commits que no están`} en ${base}`);
  if (info.exists) await git(root, 'worktree', 'remove', ...(force ? ['--force'] : []), dir);
  await git(root, 'branch', force ? '-D' : '-d', branch).catch(() => {});
  await git(root, 'worktree', 'prune').catch(() => {});
}
