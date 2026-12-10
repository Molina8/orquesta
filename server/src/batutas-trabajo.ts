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

/** Lanza ya una tarea programada, sin esperar a su hora. */
export async function lanzarTarea(id: string) {
  const t = B.tareas().find((x) => x.id === id);
  if (!t) throw new Error('Esa tarea ya no existe');
  const b = B.batuta(t.batuta_id);
  if (!b) throw new Error('Esa batuta ya no existe');
  const s = await S.createSession(B.opcionesDeTrabajo(b, { encargo: t.encargo, nombre: t.nombre, programada: true, rutina: t.id }));
  B.marcarTarea(t.id, { last_session: s.id });
  return s;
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
      const s = await lanzar(B.opcionesDeTrabajo(b, { encargo: t.encargo, nombre: t.nombre, programada: true, rutina: t.id }));
      B.marcarTarea(t.id, { last_session: s.id });
      console.log('batuta', b.nombre, '→', t.nombre);
    } catch (e: any) { console.error('batuta', b.nombre, t.nombre, e.message); }
  }
}

/** Todo lo que la web necesita de las batutas de este servidor. */
export const vista = () => B.batutas().map((b) => ({ ...b, notas: B.notas(b.id), tareas: B.tareas(b.id), skills: B.skills(b.id) }));
