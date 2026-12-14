// Recetas (encargos guardados), tareas programadas que las lanzan solas y el parte de la mañana.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CFG, saveCfg } from './config.ts';
import { db, q } from './db.ts';
import * as S from './sessions.ts';
import { push } from './push.ts';
import { cuotasSnapshot } from './cuotas.ts';
import { tickBatutas } from './batutas-trabajo.ts';

const run = promisify(execFile);

db.exec(`
  CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, prompt TEXT NOT NULL, project_id TEXT, model TEXT, effort TEXT, mode TEXT, role TEXT,
    icon TEXT NOT NULL DEFAULT '📝', created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY, recipe_id TEXT NOT NULL, project_id TEXT, days TEXT NOT NULL, time TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, last_run INTEGER, last_session TEXT, created_at INTEGER NOT NULL
  );
`);
// Agente y cuenta de la receta (antes solo Claude).
for (const c of ['agent', 'provider']) { try { db.exec(`ALTER TABLE recipes ADD COLUMN ${c} TEXT`); } catch {} }

export type Recipe = { id: string; name: string; prompt: string; project_id: string | null; model: string | null; effort: string | null; mode: string | null; role: string | null; icon: string; created_at: number; agent?: string | null; provider?: string | null };
export type Schedule = { id: string; recipe_id: string; project_id: string | null; days: string; time: string; enabled: number; last_run: number | null; last_session: string | null; created_at: number };

export const recipes = () => db.prepare('SELECT * FROM recipes ORDER BY name').all() as Recipe[];
export const recipe = (id: string) => db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as Recipe | undefined;
export function saveRecipe(r: Partial<Recipe>) {
  if (!r.name?.trim() || !r.prompt?.trim()) throw new Error('La tarea necesita nombre y encargo');
  const row = { id: r.id || crypto.randomUUID().slice(0, 8), name: r.name.trim().slice(0, 80), prompt: r.prompt.trim(), project_id: r.project_id || null,
    model: r.model || null, effort: r.effort || null, mode: r.mode || null, role: r.role || null, icon: r.icon || 'timer', created_at: r.created_at || Date.now(),
    agent: r.agent && r.agent !== 'claude' ? r.agent : null, provider: r.provider || null };
  db.prepare(`INSERT OR REPLACE INTO recipes (id, name, prompt, project_id, model, effort, mode, role, icon, created_at, agent, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.name, row.prompt, row.project_id, row.model, row.effort, row.mode, row.role, row.icon, row.created_at, row.agent, row.provider);
  return row;
}
export function deleteRecipe(id: string) {
  db.prepare('DELETE FROM schedules WHERE recipe_id = ?').run(id);
  db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
}

/** Lanza una receta: una sesión nueva con su encargo. */
export async function runRecipe(id: string, projectId?: string, auto = false) {
  const r = recipe(id);
  if (!r) throw new Error('Esa tarea ya no existe');
  const pid = projectId || r.project_id || q.projects()[0]?.id;
  if (!pid) throw new Error('No hay ningún proyecto donde lanzarla');
  return S.createSession(opcionesDeSesion(r, pid, auto));
}

/** Con qué se abre la sesión de una receta: su agente y cuenta (Claude si no tiene), modelo y modo. */
export function opcionesDeSesion(r: Recipe, projectId: string, auto: boolean) {
  const fecha = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return { projectId, name: auto ? `${r.name} · ${fecha}` : r.name, prompt: r.prompt, agent: r.agent || undefined, provider: r.provider || undefined,
    model: r.model || undefined, effort: r.effort || undefined, mode: r.mode || undefined, role: r.role || undefined };
}

// ---------- tareas programadas ----------
export const schedules = () => db.prepare('SELECT * FROM schedules ORDER BY time').all() as Schedule[];
export function saveSchedule(s: Partial<Schedule>) {
  if (!s.recipe_id || !recipe(s.recipe_id)) throw new Error('Elige una receta');
  if (!/^\d{2}:\d{2}$/.test(s.time || '')) throw new Error('Hora no válida');
  const days = String(s.days || '').split(',').filter((d) => /^[0-6]$/.test(d)).join(',');
  if (!days) throw new Error('Elige al menos un día');
  const row = { id: s.id || crypto.randomUUID().slice(0, 8), recipe_id: s.recipe_id, project_id: s.project_id || null, days, time: s.time!, enabled: s.enabled === 0 ? 0 : 1,
    last_run: s.last_run ?? null, last_session: s.last_session ?? null, created_at: s.created_at || Date.now() };
  db.prepare(`INSERT OR REPLACE INTO schedules (id, recipe_id, project_id, days, time, enabled, last_run, last_session, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.recipe_id, row.project_id, row.days, row.time, row.enabled, row.last_run, row.last_session, row.created_at);
  return row;
}
export const deleteSchedule = (id: string) => db.prepare('DELETE FROM schedules WHERE id = ?').run(id);

const today = (d = new Date()) => d.toDateString();
const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

async function tick() {
  const now = new Date();
  for (const s of schedules()) {
    if (!s.enabled || !s.days.split(',').includes(String(now.getDay())) || hhmm(now) < s.time) continue;
    if (s.last_run && today(new Date(s.last_run)) === today(now)) continue;
    // Si el servidor estaba apagado a esa hora, solo se recupera si han pasado menos de 2 horas.
    const [h, m] = s.time.split(':').map(Number);
    const due = new Date(now); due.setHours(h, m, 0, 0);
    db.prepare('UPDATE schedules SET last_run = ? WHERE id = ?').run(Date.now(), s.id);
    if (now.getTime() - due.getTime() > 2 * 3600e3) continue;
    try {
      const sess = await runRecipe(s.recipe_id, s.project_id || undefined, true);
      db.prepare('UPDATE schedules SET last_session = ? WHERE id = ?').run(sess.id, s.id);
      console.log('tarea programada', s.id, '→', sess.row.name);
    } catch (e: any) { console.error('tarea programada', s.id, e.message); }
  }
  await tickBatutas(now).catch((e) => console.error('batutas', e.message));
  // Parte de la mañana al móvil.
  const at = CFG.parteHora;
  if (at && hhmm(now) >= at && CFG.parteEnviado !== today(now)) {
    saveCfg({ parteEnviado: today(now) });
    const b = await brief(12).catch(() => null);
    if (b) push({ title: 'Parte de la mañana', body: b.line, url: '/', tag: 'parte' });
  }
}
export function startScheduler() { setInterval(() => tick().catch((e) => console.error('programadas', e.message)), 30000); }

// ---------- parte de la mañana ----------
export async function brief(hours = 12) {
  const since = Date.now() - hours * 3600e3;
  const live = [...S.sessions.values()];
  const lastText = (s: S.Session) => [...s.transcript.items].reverse().find((i) => i.kind === 'assistant')?.text || '';
  const summary = (t: string) => (t.match(/\*\*Resumen:?\*\*:?\s*([\s\S]+)/)?.[1] || t.match(/(?:^|\n)Resumen:\s*([\s\S]+)/)?.[1] || t)
    .replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const finished = live.filter((s) => s.row.stopped_at && s.row.stopped_at >= since && s.status !== 'working' && !s.pending.size && !s.row.parent_id)
    .sort((a, b) => b.row.stopped_at! - a.row.stopped_at!)
    .map((s) => ({ id: s.id, name: s.row.name, at: s.row.stopped_at, summary: summary(lastText(s)), unseen: !s.row.seen_at || s.row.stopped_at! > s.row.seen_at }));
  const needs = live.filter((s) => s.pending.size).map((s) => ({ id: s.id, name: s.row.name }));
  const working = live.filter((s) => s.status === 'working').map((s) => ({ id: s.id, name: s.row.name }));
  const queued = live.filter((s) => s.status === 'queued').length;
  // Proyectos con cambios sin guardar en git.
  const dirty: { id: string; name: string; icon: string; color: string; files: number }[] = [];
  await Promise.all(q.projects().filter((p) => p.id !== 'chats').map(async (p) => {
    try {
      const { stdout } = await run('git', ['-C', p.path, 'status', '--porcelain'], { timeout: 4000 });
      const n = stdout.split('\n').filter(Boolean).length;
      if (n) dirty.push({ id: p.id, name: p.name, icon: p.icon, color: p.color, files: n });
    } catch { /* no es repositorio */ }
  }));
  const upcoming = schedules().filter((s) => s.enabled && s.days.split(',').includes(String(new Date().getDay())) && s.time > hhmm())
    .map((s) => ({ time: s.time, name: recipe(s.recipe_id)?.name || '?' }));
  const sl = cuotasSnapshot().claude;
  const vigente = (v?: number, r?: number) => (v === undefined ? null : r && r <= Date.now() ? 0 : v);
  const parts = [
    finished.length ? `${finished.length} ${finished.length === 1 ? 'sesión terminó' : 'sesiones terminaron'}` : '',
    needs.length ? `${needs.length} te ${needs.length === 1 ? 'necesita' : 'necesitan'}` : '',
    working.length ? `${working.length} ${working.length === 1 ? 'sigue' : 'siguen'} trabajando` : '',
    dirty.length ? `${dirty.length} ${dirty.length === 1 ? 'proyecto' : 'proyectos'} con cambios sin commit` : '',
  ].filter(Boolean);
  return {
    hours, finished, needs, working, queued, dirty: dirty.sort((a, b) => b.files - a.files), upcoming,
    usage: sl ? { h5: vigente(sl.h5, sl.r5), d7: vigente(sl.d7, sl.r7) } : null,
    line: parts.length ? parts.join(', ') + '.' : 'Todo tranquilo: nada nuevo en las últimas horas.',
  };
}
