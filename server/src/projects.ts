// Proyectos = carpetas del servidor. Nuevos en ~/proyectos/<nombre> (en un Mac, ~/Projects); también se pueden añadir carpetas existentes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CHATS_DIR, HOME, PROJECTS_DIR, discoPuesto, inside } from './config.ts';
import { q, type ProjectRow } from './db.ts';

const run = promisify(execFile);
export const COLORS = ['coral', 'amber', 'green', 'teal', 'blue', 'violet', 'pink', 'gray'];

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export function listProjects() { return q.projects(); }
/** Hasta la 1.34 el nombre podía llegar tapado a la app y guardarse así al editar el proyecto: vuelve a llamarse como su carpeta. */
export function repararNombres() { for (const p of q.projects()) if (/•••• \(\w+\)/.test(p.name)) q.updateProject(p.id, { name: path.basename(p.path) }); }

/** El grupo de los chats sueltos: por dentro es un proyecto más, así que todo lo demás funciona igual con ellos. */
export const CHATS_ID = 'chats';
export function proyectoChats(): ProjectRow {
  const ya = q.project(CHATS_ID);
  if (ya) return ya;
  const row: ProjectRow = { id: CHATS_ID, name: 'Chats', path: CHATS_DIR, icon: 'message', color: 'gray', sort: Number.MAX_SAFE_INTEGER, collapsed: 0, created_at: Date.now() };
  q.insertProject(row);
  return row;
}

/** Carpeta para un proyecto nuevo con ese nombre, en ~/proyectos (sin crearla). Falla si ya existe. */
export function carpetaNueva(nombre: string) {
  const name = nombre.trim();
  if (!name) throw new Error('Ponle un nombre al proyecto');
  discoPuesto(PROJECTS_DIR);
  const dir = path.join(PROJECTS_DIR, slug(name) || 'proyecto');
  if (fs.existsSync(dir)) throw new Error(`Ya existe la carpeta ${dir}`);
  return dir;
}
/** La marca dice que la carpeta la ha hecho Orquesta: al elegir otra carpeta de proyectos, se va con ella; las tuyas no se tocan. */
export const MARCA = 'orquesta.creado';
export const iniciarGit = (dir: string) => run('git', ['init', '-q', '-b', 'main'], { cwd: dir }).then(() => run('git', ['config', MARCA, 'true'], { cwd: dir })).catch(() => {});

export async function createProject(o: { name?: string; path?: string; icon?: string; color?: string; git?: boolean }) {
  let dir: string;
  if (o.path) {
    dir = path.resolve(o.path.replace(/^~(?=\/|$)/, HOME));
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('Esa carpeta no existe');
  } else {
    dir = carpetaNueva(o.name || '');
    fs.mkdirSync(dir, { recursive: true });
    if (o.git !== false) await iniciarGit(dir);
  }
  const existing = q.projectByPath(dir);
  if (existing) return existing;
  const row: ProjectRow = {
    id: crypto.randomUUID(), name: (o.name || '').trim() || path.basename(dir), path: dir,
    icon: o.icon || 'folder', color: COLORS.includes(o.color || '') ? o.color! : COLORS[q.projects().length % COLORS.length],
    sort: Date.now(), collapsed: 0, created_at: Date.now(),
  };
  q.insertProject(row);
  return row;
}

export function updateProject(id: string, f: { name?: string; icon?: string; color?: string; sort?: number; collapsed?: boolean }) {
  if (!q.project(id)) throw new Error('No existe ese proyecto');
  if (id === CHATS_ID) f = { collapsed: f.collapsed, sort: f.sort };
  q.updateProject(id, {
    name: f.name?.trim() || undefined, icon: f.icon || undefined,
    color: f.color && COLORS.includes(f.color) ? f.color : undefined, sort: f.sort,
    collapsed: f.collapsed === undefined ? undefined : f.collapsed ? 1 : 0,
  });
  return q.project(id)!;
}

/** Quita el proyecto de Orquesta; la carpeta no se toca. */
export function removeProject(id: string) {
  if (id === CHATS_ID) throw new Error('El grupo de chats no se puede quitar');
  q.deleteProject(id);
}

/** Proyecto para una sesión: el indicado, o el que contiene la carpeta (registrándola si hace falta). */
export function projectFor(id?: string, cwd?: string): ProjectRow {
  if (id === CHATS_ID) return proyectoChats();
  if (id) { const p = q.project(id); if (p) return p; throw new Error('No existe ese proyecto'); }
  if (!cwd) throw new Error('Elige un proyecto');
  const dir = path.resolve(cwd);
  const all = q.projects();
  const owner = all.find((p) => p.path === dir || inside(dir, p.path));
  if (owner) return owner;
  const row: ProjectRow = { id: crypto.randomUUID(), name: path.basename(dir), path: dir, icon: 'folder', color: COLORS[all.length % COLORS.length], sort: Date.now(), collapsed: 0, created_at: Date.now() };
  q.insertProject(row);
  return row;
}

/** Subcarpetas de una ruta dentro de HOME, para el selector de carpetas. */
export function listDirs(p?: string) {
  const dir = path.resolve((p || HOME).replace(/^~(?=\/|$)/, HOME));
  if (dir !== HOME && !inside(dir, HOME)) throw new Error('Solo carpetas dentro de tu usuario');
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
    .map((e) => {
      const full = path.join(dir, e.name);
      return { name: e.name, path: full, git: fs.existsSync(path.join(full, '.git')), project: !!q.projectByPath(full) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { path: dir, parent: dir === HOME ? null : path.dirname(dir), entries };
}
