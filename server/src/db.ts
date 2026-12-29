// Base de datos local (node:sqlite): proyectos y sesiones.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from './config.ts';

export const db = new DatabaseSync(path.join(DATA, 'orquesta.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,
    icon TEXT NOT NULL DEFAULT '📁', color TEXT NOT NULL DEFAULT 'violet',
    sort INTEGER NOT NULL DEFAULT 0, collapsed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, project_id TEXT, parent_id TEXT, name TEXT NOT NULL, cwd TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE, tmux_name TEXT NOT NULL, created_at INTEGER NOT NULL,
    transcript_path TEXT, status TEXT NOT NULL, model TEXT, mode TEXT, statusline TEXT,
    last_activity INTEGER, seen_at INTEGER, stopped_at INTEGER, effort TEXT, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
  );
`);
db.exec(`CREATE TABLE IF NOT EXISTS status_log (session_id TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS status_log_at ON status_log (at);`);
export const logStatus = (id: string, status: string) => db.prepare('INSERT INTO status_log (session_id, status, at) VALUES (?, ?, ?)').run(id, status, Date.now());
export const statusBefore = (since: number) => db.prepare('SELECT session_id, status, MAX(at) AS at FROM status_log WHERE at < ? GROUP BY session_id').all(since) as { session_id: string; status: string; at: number }[];
export const statusLog = (since: number) => db.prepare('SELECT * FROM status_log WHERE at >= ? ORDER BY at').all(since) as { session_id: string; status: string; at: number }[];
// Migraciones suaves: columnas añadidas después de crear la base.
for (const sql of [
  'ALTER TABLE sessions ADD COLUMN effort TEXT',
  'ALTER TABLE sessions ADD COLUMN name_auto INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE sessions ADD COLUMN role TEXT',
  'ALTER TABLE sessions ADD COLUMN result TEXT',
  'ALTER TABLE sessions ADD COLUMN rama TEXT',
  'ALTER TABLE sessions ADD COLUMN ocultos TEXT',
  'ALTER TABLE sessions ADD COLUMN contexto TEXT',
  'ALTER TABLE sessions ADD COLUMN agent TEXT',
  'ALTER TABLE sessions ADD COLUMN provider TEXT',
  'ALTER TABLE sessions ADD COLUMN acp_session TEXT',
  'ALTER TABLE sessions ADD COLUMN continua_de TEXT',
  'ALTER TABLE sessions ADD COLUMN origin TEXT',
  'ALTER TABLE sessions ADD COLUMN origin_client TEXT',
  'ALTER TABLE sessions ADD COLUMN batuta_id TEXT',
  'ALTER TABLE sessions ADD COLUMN batuta_rutina TEXT',
  'ALTER TABLE sessions ADD COLUMN traslado TEXT',
]) { try { db.exec(sql); } catch { /* ya existe */ } }

export type ProjectRow = { id: string; name: string; path: string; icon: string; color: string; sort: number; collapsed: number; created_at: number };
export type SessionRow = {
  id: string; project_id: string | null; parent_id: string | null; name: string; cwd: string; token: string; tmux_name: string;
  created_at: number; transcript_path: string | null; status: string; model: string | null; mode: string | null;
  statusline: string | null; last_activity: number | null; seen_at: number | null; stopped_at: number | null; effort: string | null; archived: number; sort: number;
  name_auto?: number; pinned?: number; role?: string | null; result?: string | null; rama?: string | null; ocultos?: string | null; contexto?: string | null;
  agent?: string | null; provider?: string | null; acp_session?: string | null; continua_de?: string | null;
  /** 'externo' si llegó por la puerta del agente personal. */
  origin?: string | null;
  /** Qué asistente (client_id OAuth) pidió el encargo externo: solo ese asistente lo ve por la puerta. */
  origin_client?: string | null;
  /** Batuta (bot) de la que es este trabajo. */
  batuta_id?: string | null;
  /** Si es una rutina (tarea programada) de la batuta: el id de la tarea. */
  batuta_rutina?: string | null;
  /** Si se está moviendo a otra máquina, o por dónde ha pasado (traslado.ts). */
  traslado?: string | null;
};

export const q = {
  projects: () => db.prepare('SELECT * FROM projects ORDER BY sort, created_at').all() as ProjectRow[],
  project: (id: string) => db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined,
  projectByPath: (p: string) => db.prepare('SELECT * FROM projects WHERE path = ?').get(p) as ProjectRow | undefined,
  insertProject: (p: ProjectRow) =>
    db.prepare('INSERT INTO projects (id, name, path, icon, color, sort, collapsed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, p.name, p.path, p.icon, p.color, p.sort, p.collapsed, p.created_at),
  updateProject: (id: string, f: Partial<ProjectRow>) => update('projects', id, f),
  /** Todo lo de un proyecto pasa a otro. */
  cambiarProyecto: (de: string, a: string) => {
    for (const t of ['sessions', 'recipes', 'schedules']) db.prepare(`UPDATE ${t} SET project_id = ? WHERE project_id = ?`).run(a, de);
    db.prepare('UPDATE batutas SET proyectos = replace(proyectos, ?, ?)').run(de, a); // una lista en JSON; los identificadores no se repiten
  },
  deleteProject: (id: string) => db.prepare('DELETE FROM projects WHERE id = ?').run(id),
  sessions: () => db.prepare('SELECT * FROM sessions WHERE archived = 0 ORDER BY sort, created_at').all() as SessionRow[],
  sessionsMeta: () => db.prepare('SELECT id, name, project_id, parent_id, role, archived FROM sessions').all(),
  session: (id: string) => db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined,
  archived: () => db.prepare('SELECT * FROM sessions WHERE archived = 1 ORDER BY last_activity DESC LIMIT 300').all() as SessionRow[],
  todas: () => db.prepare('SELECT * FROM sessions').all() as SessionRow[],
  allIds: () => new Map((db.prepare('SELECT id, archived FROM sessions').all() as { id: string; archived: number }[]).map((r) => [r.id, r.archived])),
  insertSession: (s: SessionRow) =>
    db.prepare(`INSERT INTO sessions (id, project_id, parent_id, name, cwd, token, tmux_name, created_at, transcript_path, status,
      model, mode, statusline, last_activity, seen_at, stopped_at, effort, archived, sort, name_auto, role, agent, provider, origin, origin_client, batuta_id, batuta_rutina, rama, continua_de) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(s.id, s.project_id, s.parent_id, s.name, s.cwd, s.token, s.tmux_name, s.created_at, s.transcript_path, s.status,
        s.model, s.mode, s.statusline, s.last_activity, s.seen_at, s.stopped_at, s.effort, s.archived, s.sort, s.name_auto ?? 0, s.role ?? null, s.agent ?? null, s.provider ?? null, s.origin ?? null, s.origin_client ?? null, s.batuta_id ?? null, s.batuta_rutina ?? null, s.rama ?? null, s.continua_de ?? null),
  updateSession: (id: string, f: Partial<SessionRow>) => update('sessions', id, f),
  reparent: (oldParentId: string, newParentId: string) => db.prepare('UPDATE sessions SET parent_id = ? WHERE parent_id = ?').run(newParentId, oldParentId),
  /** Borra la sesión de verdad (y su rastro en la partitura); sus hijas se quedan sin madre. */
  deleteSession: (id: string) => {
    db.prepare('UPDATE sessions SET parent_id = NULL WHERE parent_id = ?').run(id);
    db.prepare('DELETE FROM status_log WHERE session_id = ?').run(id);
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  },
  /** ¿Otra sesión trabaja en la misma rama? (pasa al cambiar de agente: la nueva hereda la rama de la anterior) */
  ramaCompartida: (id: string, rama: string) => ((db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id != ? AND rama = ?').get(id, rama) as { n: number }).n > 0),
};

function update(table: string, id: string, f: Record<string, unknown>) {
  const keys = Object.keys(f).filter((k) => f[k] !== undefined);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...keys.map((k) => f[k] as string | number | null), id);
}
