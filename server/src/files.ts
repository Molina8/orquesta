// Archivos y cambios (git) de la carpeta de una sesión o proyecto.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const git = (cwd: string, ...args: string[]) => run('git', ['-C', cwd, ...args], { maxBuffer: 20e6 });
const HIDDEN = new Set(['.git', 'node_modules', '.next', 'dist', '__pycache__', '.venv', 'venv', '.cache']);

export async function listDir(root: string, rel = '') {
  const dir = path.resolve(root, rel);
  if (dir !== root && !dir.startsWith(root + path.sep)) throw new Error('Ruta fuera del proyecto');
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const out = await Promise.all(entries.filter((e) => !HIDDEN.has(e.name) && e.name !== '.DS_Store').map(async (e) => {
    const full = path.join(dir, e.name);
    let size = 0, mtime = 0;
    try { const st = await fsp.stat(full); size = st.size; mtime = st.mtimeMs; } catch { /* enlace roto */ }
    return { name: e.name, rel: path.relative(root, full), dir: e.isDirectory(), size, mtime };
  }));
  return out.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
}

export async function readText(file: string) {
  const st = await fsp.stat(file);
  if (st.size > 1.5e6) return { text: null, size: st.size, reason: 'Archivo demasiado grande para verlo aquí' };
  const buf = await fsp.readFile(file);
  if (buf.subarray(0, 8000).includes(0)) return { text: null, size: st.size, reason: 'Archivo binario' };
  return { text: buf.toString('utf8'), size: st.size };
}

export async function gitStatus(cwd: string) {
  try { await git(cwd, 'rev-parse', '--is-inside-work-tree'); } catch { return { repo: false, branch: null, files: [] }; }
  const branch = (await git(cwd, 'branch', '--show-current').catch(() => ({ stdout: '' }))).stdout.trim() || 'HEAD';
  const hasHead = await git(cwd, 'rev-parse', '--verify', 'HEAD').then(() => true, () => false);
  const files: { path: string; add: number; del: number; status: string }[] = [];
  if (hasHead) {
    const num = (await git(cwd, 'diff', 'HEAD', '--numstat', '--relative')).stdout;
    for (const l of num.split('\n').filter(Boolean)) {
      const [a, d, ...p] = l.split('\t');
      files.push({ path: p.join('\t'), add: Number(a) || 0, del: Number(d) || 0, status: 'M' });
    }
    const names = (await git(cwd, 'diff', 'HEAD', '--name-status', '--relative')).stdout;
    for (const l of names.split('\n').filter(Boolean)) {
      const [st, ...p] = l.split('\t'); const f = files.find((x) => x.path === p[p.length - 1]);
      if (f) f.status = st[0];
    }
  }
  const untracked = (await git(cwd, 'ls-files', '--others', '--exclude-standard')).stdout.split('\n').filter(Boolean);
  for (const p of untracked.slice(0, 300)) {
    let add = 0;
    try { const st = fs.statSync(path.join(cwd, p)); if (st.size < 2e6) { const b = fs.readFileSync(path.join(cwd, p)); if (!b.subarray(0, 8000).includes(0)) add = b.toString('utf8').split('\n').length; } } catch { /* nada */ }
    files.push({ path: p, add, del: 0, status: '?' });
  }
  return { repo: true, branch, files };
}

export async function gitDiff(cwd: string, file: string) {
  const full = path.resolve(cwd, file);
  if (!full.startsWith(cwd + path.sep)) throw new Error('Ruta fuera del proyecto');
  const tracked = await git(cwd, 'ls-files', '--error-unmatch', '--', file).then(() => true, () => false);
  if (tracked) return (await git(cwd, 'diff', 'HEAD', '--', file)).stdout;
  return (await git(cwd, 'diff', '--no-index', '--', '/dev/null', file).catch((e) => ({ stdout: e.stdout || '' }))).stdout;
}
