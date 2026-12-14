// Trabajo de las batutas: su chat, sus rutinas (tareas programadas) y la vista que usa la web.
import * as S from './sessions.ts';
import * as B from './batutas.ts';

type Lanzar = (o: ReturnType<typeof B.opcionesDeTrabajo>) => Promise<{ id: string }>;
const crear: Lanzar = (o) => S.createSession(o);

/** El chat de la batuta: el que tiene si sigue existiendo; si no, abre uno nuevo. Devuelve el id de la sesión. */
export async function chatDe(id: string, deps: { crear?: (o: any) => Promise<{ id: string }>; existe?: (id: string) => boolean } = {}) {
  const crearla = deps.crear || ((o) => S.createSession(o));
  const existe = deps.existe || ((sid) => S.sessions.has(sid));
  const b = B.batuta(id);
  if (!b) throw new Error('Esa batuta ya no existe');
  if (b.chat_id && existe(b.chat_id)) return b.chat_id;
  const s = await crearla(B.opcionesDeChat(b));
  B.marcarChat(b.id, s.id);
  return s.id;
}

/** Abre la sesión de una rutina con su primer encargo y la apunta en marcha para encadenar sus pasos. */
async function abrirRutina<T extends { id: string }>(b: B.Batuta, t: B.Tarea, lanzar: (o: ReturnType<typeof B.opcionesDeTrabajo>) => Promise<T>) {
  const s = await lanzar(B.opcionesDeTrabajo(b, { encargo: B.encargoDePaso(t.encargo), nombre: t.nombre, programada: true, rutina: t.id }));
  B.marcarTarea(t.id, { last_session: s.id });
  B.empezarMarcha(s.id, t.id);
  return s;
}

/** Lanza ya una tarea programada, sin esperar a su hora. */
export async function lanzarTarea(id: string): Promise<S.Session>;
export async function lanzarTarea<T extends { id: string }>(id: string, lanzar: (o: ReturnType<typeof B.opcionesDeTrabajo>) => Promise<T>): Promise<T>;
export async function lanzarTarea(id: string, lanzar: (o: ReturnType<typeof B.opcionesDeTrabajo>) => Promise<{ id: string }> = (o) => S.createSession(o)) {
  const t = B.tarea(id);
  if (!t) throw new Error('Esa tarea ya no existe');
  const b = B.batuta(t.batuta_id);
  if (!b) throw new Error('Esa batuta ya no existe');
  return abrirRutina(b, t, lanzar);
}

type Turno = { id: string; row: { name: string; batuta_rutina?: string | null } };
export type DepsRutina = {
  /** Último mensaje del agente. */ texto: (s: Turno) => string;
  /** ¿Acabó el turno con un error del agente? */ error: (s: Turno) => boolean;
  enviar: (s: Turno, mensaje: string) => Promise<unknown>;
  avisar: (titulo: string, cuerpo: string, s: Turno) => void;
};
const ESTADO_AVISO = { avisos: 'avisos', fallo: 'fallo' } as const;
const resumenDe = (t: string) => (t.match(/\*\*Resumen:?\*\*:?\s*([\s\S]+)/)?.[1] || t).replace(/^[\s*_>#-]*estado\s*[*_]*:.*$/gim, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Una rutina terminó un turno: si le queda un paso que toca, se lo envía en la misma sesión; si no, la da por acabada
 * y avisa al móvil cuando no fue bien. Devuelve true si se ha ocupado (y el aviso normal de «ha terminado» sobra).
 */
export function alTerminarRutina(s: Turno, deps: DepsRutina): boolean {
  if (!s.row.batuta_rutina) return false;
  const m = B.marcha(s.id);
  if (!m) return false;
  if (deps.error(s)) { B.acabarMarcha(s.id); return false; }
  const texto = deps.texto(s);
  const e = B.estadoDe(texto);
  const acum = B.peor(m.estado, e);
  const t = B.tarea(m.tarea_id);
  const i = t ? B.siguientePaso(t.pasos, m.paso, acum) : -1;
  if (i >= 0) {
    B.avanzarMarcha(s.id, i, acum);
    deps.enviar(s, `[Orquesta] Siguiente paso de la rutina «${t!.nombre}»:\n\n${B.encargoDePaso(t!.pasos[i].encargo)}`)
      .catch((err: any) => console.error('rutina', s.id, err?.message));
    return true;
  }
  B.acabarMarcha(s.id);
  if (!acum) return false;
  if (acum !== 'ok') deps.avisar(`${s.row.name}: ${ESTADO_AVISO[acum]}`, resumenDe(texto).slice(0, 180) || (acum === 'fallo' ? 'Algo ha fallado' : 'Hay algo que vigilar'), s);
  return true;
}

/** Cada 30 s: las tareas de las batutas que tocan ahora. */
export async function tickBatutas(now = new Date(), lanzar: Lanzar = crear) {
  for (const t of B.tareas()) {
    const v = B.toca(t, now);
    if (v === 'no') continue;
    B.marcarTarea(t.id, { last_run: now.getTime() });
    if (v === 'tarde') continue;
    const b = B.batuta(t.batuta_id);
    if (!b) continue;
    try {
      await abrirRutina(b, t, lanzar);
      console.log('batuta', b.nombre, '→', t.nombre);
    } catch (e: any) { console.error('batuta', b.nombre, t.nombre, e.message); }
  }
}

/** Todo lo que la web necesita de las batutas de este servidor. */
export const vista = () => B.batutas().map((b) => ({ ...b, notas: B.notas(b.id), tareas: B.tareas(b.id), skills: B.skills(b.id) }));
