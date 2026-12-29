// Ramas propias: cada sesión puede trabajar en un git worktree aparte (~/.orquesta/ramas/…),
// para que varias sesiones sobre el mismo proyecto no se pisen. Se crean con `git worktree add`;
// cada una acaba en una pull request que se fusiona cuando el usuario la valida; borrarlas lo hace Orquesta.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.ts';
import { MAC } from './mac.ts';

const run = promisify(execFile);
const git = async (cwd: string, ...args: string[]) => (await run('git', ['-C', cwd, ...args], { maxBuffer: 8e6 })).stdout.trim();
export const RAMAS_DIR = path.join(DATA, 'ramas');

/** Las nacidas en un Mac llevan otro nombre: cada máquina cuenta por su lado y dos sesiones acabarían con la misma rama en GitHub. */
const PREFIJO = MAC ? 'mac' : 'orq';

/** Siguiente número de ticket del repositorio: nunca repite uno ya usado, aunque su rama se haya borrado (contador en ~/.orquesta/ramas). */
async function siguienteTicket(root: string) {
  const ramas = (await git(root, 'branch', '--list', '--format=%(refname:short)', `orquesta/${PREFIJO}-*`)).split('\n');
  const enGit = Math.max(0, ...ramas.map((b) => Number(/^orquesta\/(?:orq|mac)-(\d+)$/.exec(b)?.[1] || 0)));
  const f = path.join(RAMAS_DIR, `.tickets-${path.basename(root)}`);
  let guardado = 0;
  try { guardado = Number(fs.readFileSync(f, 'utf8')) || 0; } catch { /* primera vez */ }
  const n = Math.max(enGit, guardado) + 1;
  fs.mkdirSync(RAMAS_DIR, { recursive: true });
  fs.writeFileSync(f, String(n));
  return n;
}

/** El nombre y la carpeta de la próxima rama, sin crearla. */
export async function ramaNueva(root: string) {
  const ticket = await siguienteTicket(root);
  return { branch: `orquesta/${PREFIJO}-${ticket}`, dir: path.join(RAMAS_DIR, `${path.basename(root)}-${PREFIJO}-${ticket}`) };
}
/** Los .env no están en git pero suelen hacer falta para arrancar el proyecto. */
export function copiarEnv(de: string, a: string) {
  for (const f of fs.readdirSync(de)) if (/^\.env(\..+)?$/.test(f) && fs.statSync(path.join(de, f)).isFile()) fs.copyFileSync(path.join(de, f), path.join(a, f));
}

/** Crea la rama y su carpeta a partir de la rama actual del proyecto. */
export async function createBranch(projectPath: string, name: string, id: string) {
  let root: string;
  try { root = await git(projectPath, 'rev-parse', '--show-toplevel'); } catch { throw new Error('Para trabajar en una rama propia, la carpeta del proyecto tiene que ser un repositorio git'); }
  try { await git(root, 'rev-parse', '--verify', 'HEAD'); } catch { throw new Error('El repositorio no tiene ningún commit todavía: haz el primero antes de abrir ramas'); }
  const base = (await git(root, 'branch', '--show-current')) || (await git(root, 'rev-parse', '--short', 'HEAD'));
  const { branch, dir } = await ramaNueva(root);
  await git(root, 'worktree', 'add', '-b', branch, dir, 'HEAD');
  copiarEnv(root, dir);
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

/** Pull request de una rama en GitHub, según `gh`. */
export type PR = { number: number; state: 'OPEN' | 'MERGED' | 'CLOSED'; url: string; headRefOid: string };
export type Gh = (cwd: string, args: string[]) => Promise<string>;
const ghReal: Gh = async (cwd, args) => (await run('gh', args, { cwd, timeout: 10000, maxBuffer: 2e6 })).stdout;

// gh tarda (va a GitHub): la respuesta de cada rama se recuerda medio minuto.
const prCache = new Map<string, { at: number; pr: PR | null }>();
/** La PR de la rama, o null si no hay, no hay gh o el repositorio no está en GitHub. */
export async function prDeRama(dir: string, branch: string, gh: Gh = ghReal): Promise<PR | null> {
  const key = `${dir}\0${branch}`, c = prCache.get(key);
  if (gh === ghReal && c && Date.now() - c.at < 30e3) return c.pr;
  let pr: PR | null = null;
  try {
    const d = JSON.parse(await gh(dir, ['pr', 'view', branch, '--json', 'number,state,url,headRefOid']));
    if (typeof d?.number === 'number' && ['OPEN', 'MERGED', 'CLOSED'].includes(d.state)) pr = { number: d.number, state: d.state, url: String(d.url || ''), headRefOid: String(d.headRefOid || '') };
  } catch { /* sin PR o sin gh */ }
  if (gh === ghReal) prCache.set(key, { at: Date.now(), pr });
  return pr;
}

/** Situación de la rama respecto a la de partida, y su PR si la tiene. */
export async function branchInfo(root: string, dir: string, branch: string, base: string, gh: Gh = ghReal) {
  if (!fs.existsSync(dir)) return { exists: false, branch, base, ahead: 0, behind: 0, dirty: 0, merged: false, pr: null as PR | null, cerrable: false };
  const [counts, dirty, head, pr] = await Promise.all([
    git(dir, 'rev-list', '--left-right', '--count', `${base}...${branch}`).catch(() => '0\t0'),
    git(dir, 'status', '--porcelain').catch(() => ''),
    git(dir, 'rev-parse', 'HEAD').catch(() => ''),
    prDeRama(dir, branch, gh),
  ]);
  const [behind, ahead] = counts.split(/\s+/).map(Number);
  const merged = await git(root, 'merge-base', '--is-ancestor', branch, base).then(() => true, () => false);
  const nDirty = dirty ? dirty.split('\n').length : 0;
  // Con la PR fusionada (aunque sea con squash, que git no reconoce), lo de la rama ya está a salvo
  // si no queda nada sin commit y el último commit es el que llegó a la PR.
  const cerrable = !!pr && pr.state === 'MERGED' && nDirty === 0 && !!head && head === pr.headRefOid;
  return { exists: true, branch, base, ahead: ahead || 0, behind: behind || 0, dirty: nDirty, merged, pr, cerrable };
}

/** Quita la carpeta de la rama y la rama. Sin `force`, solo si ya está llevada a la principal (o su PR fusionada) y no hay cambios sueltos. */
export async function removeBranch(root: string, dir: string, branch: string, base: string, force = false, gh: Gh = ghReal) {
  const info = await branchInfo(root, dir, branch, base, gh);
  if (!force && !info.cerrable) {
    if (info.exists && info.dirty) throw new Error(`Hay ${info.dirty} archivo${info.dirty === 1 ? '' : 's'} sin guardar en la rama`);
    if (!info.merged && info.ahead) throw new Error(`La rama tiene ${info.ahead === 1 ? '1 commit que no está' : `${info.ahead} commits que no están`} en ${base}`);
  }
  const borrarTodo = force || info.cerrable;
  if (info.exists) await git(root, 'worktree', 'remove', ...(force ? ['--force'] : []), dir);
  await git(root, 'branch', borrarTodo ? '-D' : '-d', branch).catch(() => {});
  await git(root, 'worktree', 'prune').catch(() => {});
  prCache.delete(`${dir}\0${branch}`);
}
