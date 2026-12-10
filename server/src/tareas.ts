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

/** El final de lo que lleva escrito una tarea en segundo plano (como mucho `max` caracteres). */
export async function salidaTarea(historialFile: string | null, id: string, max = 16000): Promise<{ ruta: string | null; texto: string; recortada: boolean }> {
  const nada = { ruta: null, texto: '', recortada: false };
  if (!historialFile || !ID_OK.test(id)) return nada;
  let historial = '';
  try { historial = await fs.promises.readFile(historialFile, 'utf8'); } catch { return nada; }
  const ruta = rutaSalida(historial, id);
  if (!ruta || !salidaValida(ruta, id)) return nada;
  let fh: fs.promises.FileHandle | null = null;
  try {
    fh = await fs.promises.open(ruta, 'r');
    const { size } = await fh.stat();
    const desde = Math.max(0, size - max * 4);
    const buf = Buffer.alloc(size - desde);
    await fh.read(buf, 0, buf.length, desde);
    let texto = buf.toString('utf8');
    const recortada = desde > 0 || texto.length > max;
    if (texto.length > max) texto = texto.slice(-max);
    return { ruta, texto, recortada };
  } catch { return { ruta, texto: '', recortada: false }; } finally { await fh?.close(); }
}
