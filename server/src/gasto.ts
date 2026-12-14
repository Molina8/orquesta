// Dólares gastados con claves de API a través de OpenCode: lee, solo en lectura, la base local de OpenCode
// (`~/.local/share/opencode/opencode.db`), donde cada mensaje del asistente guarda su `cost` en USD.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type GastoProveedor = { hoy: number; mes: number; total: number };
export type GastoMap = Record<string, GastoProveedor>;

const DB = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'opencode', 'opencode.db');
const PERIOD_MS = 30_000;
let cache: GastoMap = {};
let timer: NodeJS.Timeout | null = null;
const listeners: ((g: GastoMap) => void)[] = [];

/** Suma el coste por proveedor. `ahora` se pasa para poder probarlo. */
export function leerGasto(db: DatabaseSync, ahora = Date.now()): GastoMap {
  const medianoche = new Date(ahora); medianoche.setHours(0, 0, 0, 0);
  const rows = db.prepare(
    `SELECT json_extract(data,'$.providerID') AS p,
            SUM(json_extract(data,'$.cost')) AS total,
            SUM(CASE WHEN time_created >= ? THEN json_extract(data,'$.cost') ELSE 0 END) AS mes,
            SUM(CASE WHEN time_created >= ? THEN json_extract(data,'$.cost') ELSE 0 END) AS hoy
       FROM message WHERE json_extract(data,'$.role')='assistant' AND json_extract(data,'$.cost') > 0 GROUP BY p`,
  ).all(ahora - 30 * 864e5, medianoche.getTime()) as { p: string | null; total: number; mes: number; hoy: number }[];
  const out: GastoMap = {};
  for (const r of rows) if (r.p) out[r.p] = { hoy: r.hoy || 0, mes: r.mes || 0, total: r.total || 0 };
  return out;
}

function refrescar() {
  if (!fs.existsSync(DB)) return;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(DB, { readOnly: true });
    const g = leerGasto(db);
    if (JSON.stringify(g) !== JSON.stringify(cache)) { cache = g; for (const fn of listeners) fn(g); }
  } catch { /* base ocupada o con otro esquema: se reintenta en el siguiente ciclo */ }
  finally { try { db?.close(); } catch { /* nada */ } }
}

export const gastoSnapshot = (): GastoMap => cache;
export const onGasto = (fn: (g: GastoMap) => void) => { listeners.push(fn); };
export function iniciarGasto() {
  if (timer) return;
  refrescar();
  timer = setInterval(refrescar, PERIOD_MS);
  timer.unref();
}
