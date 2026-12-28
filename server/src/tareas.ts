// Tareas en segundo plano de una sesión de Claude Code: cuáles son (las manda el aviso «Stop») y qué van escribiendo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type TareaFondo = { id: string; tipo: string; estado: string; descripcion: string; comando?: string; agente?: string; herramienta?: string };

const txt = (v: unknown, max = 1000) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Normaliza `background_tasks` del aviso Stop: solo lo que sirve para enseñar cada tarea. */
export function tareasFondo(raw: unknown): TareaFondo[] {
  if (!Array.isArray(raw)) return [];
  const out: TareaFondo[] = [];
  for (const t of raw) {
    if (!t || typeof t !== 'object' || typeof (t as any).id !== 'string' || !(t as any).id) continue;
    const r = t as Record<string, unknown>;
    const x: TareaFondo = { id: txt(r.id, 100), tipo: txt(r.type, 40) || 'tarea', estado: txt(r.status, 40), descripcion: txt(r.description) };
    if (r.command) x.comando = txt(r.command);
    if (r.agent_type) x.agente = txt(r.agent_type, 100);
    if (r.tool || r.server) x.herramienta = [txt(r.server, 100), txt(r.tool, 100)].filter(Boolean).join(' · ');
    out.push(x);
  }
  return out;
}

const ID_OK = /^[\w-]{1,100}$/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Dónde escribe su salida la tarea `id`, según el historial (.jsonl) de la conversación. */
export function rutaSalida(historial: string, id: string): string | null {
  if (!ID_OK.test(id)) return null;
  const e = esc(id);
  const m = historial.match(new RegExp(`"backgroundTaskId":"${e}","backgroundOutputPath":"([^"]+)"`))
    || historial.match(new RegExp(`with ID: ${e}\\. Output is being written to: (\\S+?\\.output)`));
  return m ? m[1] : null;
}

/** Solo se leen ficheros de salida de tareas de Claude Code: …/tasks/<id>.output dentro de la carpeta temporal. */
function salidaValida(ruta: string, id: string) {
  const r = path.resolve(ruta), tmp = path.resolve(os.tmpdir());
  return r.startsWith(tmp + path.sep) && path.basename(r) === `${id}.output` && path.basename(path.dirname(r)) === 'tasks';
}

/** Cuándo se lanzó la tarea `id` (la hora de la línea del historial que lo cuenta). */
function lanzada(historial: string, id: string): number | null {
  const m = historial.match(new RegExp(`"(?:backgroundTaskId|agentId|taskId)":"${esc(id)}"`));
  if (!m || m.index === undefined) return null;
  const fin = historial.indexOf('\n', m.index);
  try { return Date.parse(JSON.parse(historial.slice(historial.lastIndexOf('\n', m.index) + 1, fin < 0 ? undefined : fin)).timestamp) || null; } catch { return null; }
}

/** Lo que se vería en la terminal: sin colores, y de lo que se reescribe en la misma línea (barras de progreso), lo último. */
export function limpiarSalida(t: string) {
  return t.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .split('\n').map((l) => l.replace(/\r+$/, '').split('\r').pop()).join('\n');
}

export type SalidaTarea = { ruta: string | null; texto: string; recortada: boolean; desde: number | null; ultima: string };
/** De cada tarea ya encontrada, dónde escribe y cuándo empezó: no cambia, y así no se relee el historial entero cada vez. */
const encontradas = new Map<string, { ruta: string | null; desde: number | null }>();

async function encontrar(historialFile: string, id: string) {
  const clave = historialFile + '\n' + id, ya = encontradas.get(clave);
  if (ya) return ya;
  let historial = '';
  try { historial = await fs.promises.readFile(historialFile, 'utf8'); } catch { return { ruta: null, desde: null }; }
  const ruta = rutaSalida(historial, id);
  const x = { ruta: ruta && salidaValida(ruta, id) ? ruta : null, desde: lanzada(historial, id) };
  if (x.ruta || x.desde) { if (encontradas.size > 500) encontradas.clear(); encontradas.set(clave, x); }
  return x;
}

/** El final de lo que lleva escrito una tarea en segundo plano (como mucho `max` caracteres), lo último y desde cuándo corre. */
export async function salidaTarea(historialFile: string | null, id: string, max = 16000): Promise<SalidaTarea> {
  const nada = { ruta: null, texto: '', recortada: false, desde: null, ultima: '' };
  if (!historialFile || !ID_OK.test(id)) return nada;
  const { ruta, desde } = await encontrar(historialFile, id);
  if (!ruta) return { ...nada, desde };
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(ruta, 'r');
    const { size } = await fh.stat();
    const inicio = Math.max(0, size - max * 4);
    const buf = Buffer.alloc(size - inicio);
    await fh.read(buf, 0, buf.length, inicio);
    let texto = limpiarSalida(buf.toString('utf8'));
    const recortada = inicio > 0 || texto.length > max;
    if (texto.length > max) texto = texto.slice(-max);
    return { ruta, texto, recortada, desde, ultima: (texto.trimEnd().split('\n').pop() || '').trim().slice(-300) };
  } catch { return { ...nada, ruta, desde }; } finally { await fh?.close(); }
}
