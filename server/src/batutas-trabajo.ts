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

/** ¿Una rutina que se quedó esperándote y de la que ya hay una vez más reciente? */
const esperando = (s: S.Session) => s.pending.size > 0 || s.status === 'needs_you';
const superada = (s: S.Session) => !!s.row.batuta_rutina && esperando(s)
  && [...S.sessions.values()].some((x) => x.row.batuta_rutina === s.row.batuta_rutina && x.row.created_at > s.row.created_at);

/**
 * El modo que eliges dentro de su chat o de una rutina es el de la batuta entera: también el de su ficha, que es con
 * el que nacen las próximas rutinas. «Plan» es cosa de esa sesión. Devuelve si ha valido para toda la batuta.
 */
export async function elegirModo(s: S.Session, mode: string): Promise<boolean> {
  const suyo = mode === 'manual' ? 'default' : mode;
  const toda = !!s.row.batuta_id && !s.row.parent_id && B.MODOS.includes(suyo) && !!B.batuta(s.row.batuta_id);
  if (toda) cambiarPermisos(s.row.batuta_id!, suyo, s.id);
  await S.setMode(s, mode);
  return toda;
}

/**
 * Cambia los permisos de la batuta y los lleva a lo que ya tiene abierto: su chat, sus rutinas y sus hijas.
 * Así «Trabaja sola» vale desde ya y para las próximas rutinas. Las que están en modo plan se quedan en plan, y las rutinas
 * atascadas que ya se han repetido no se ponen en marcha otra vez. `salvo`: una sesión de la que ya se ocupa quien llama.
 */
export function cambiarPermisos(id: string, mode: string, salvo?: string) {
  if (!B.MODOS.includes(mode)) throw new Error('Esos permisos no existen');
  const b = B.batuta(id);
  if (!b) throw new Error('Esa batuta ya no existe');
  const nueva = B.guardarBatuta({ ...b, mode });
  const todas = [...S.sessions.values()];
  const suyas = new Set(todas.filter((s) => s.row.batuta_id === id).map((s) => s.id));
  for (const s of todas) {
    if (!(suyas.has(s.id) || (s.row.parent_id && suyas.has(s.row.parent_id))) || s.row.mode === 'plan' || s.id === salvo || superada(s)) continue;
    S.setMode(s, mode).catch((e) => console.error('permisos de batuta', s.id.slice(0, 8), e.message));
  }
  return nueva;
}

/** Abre la sesión de una rutina con su encargo y la apunta en marcha para saber cómo acaba. */
async function abrirRutina<T extends { id: string }>(b: B.Batuta, t: B.Tarea, lanzar: (o: ReturnType<typeof B.opcionesDeTrabajo>) => Promise<T>) {
  // La vez anterior, si seguía esperándote, ya no pinta nada: se cierra (la conversación se guarda) y no se acumulan.
  for (const x of [...S.sessions.values()]) if (x.row.batuta_rutina === t.id && esperando(x)) await S.kill(x).catch((e) => console.error('rutina atascada', x.id.slice(0, 8), e.message));
  const s = await lanzar(B.opcionesDeTrabajo(b, { encargo: B.encargoDeRutina(t.encargo), nombre: t.nombre, programada: true, rutina: t.id }));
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
  avisar: (titulo: string, cuerpo: string, s: Turno) => void;
};
const resumenDe = (t: string) => (t.match(/\*\*Resumen:?\*\*:?\s*([\s\S]+)/)?.[1] || t).replace(/^[\s*_>#-]*estado\s*[*_]*:.*$/gim, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Una rutina terminó su primer turno: si dijo cómo fue, avisa al móvil solo cuando no fue OK.
 * Devuelve true si se ha ocupado (y el aviso normal de «ha terminado» sobra). Después, la sesión es una más.
 */
export function alTerminarRutina(s: Turno, deps: DepsRutina): boolean {
  if (!s.row.batuta_rutina || !B.enMarcha(s.id)) return false;
  B.acabarMarcha(s.id);
  if (deps.error(s)) return false;
  const texto = deps.texto(s);
  const e = B.estadoDe(texto);
  if (!e) return false;
  if (e !== 'ok') deps.avisar(`${s.row.name}: ${e === 'fallo' ? 'fallo' : 'avisos'}`, resumenDe(texto).slice(0, 180) || (e === 'fallo' ? 'Algo ha fallado' : 'Hay algo que vigilar'), s);
  return true;
}

/** Cada 30 s: las tareas de las batutas que tocan ahora. Si una no se puede lanzar, `alFallar` avisa al usuario. */
export async function tickBatutas(now = new Date(), lanzar: Lanzar = crear, alFallar: (b: B.Batuta, t: B.Tarea, error: string) => void = (b, t, e) => S.bus.emit('rutina-fallo', b, t, e)) {
  for (const t of B.tareas()) {
    if (!B.toca(t, now)) continue;
    B.marcarTarea(t.id, { last_run: now.getTime() });
    const b = B.batuta(t.batuta_id);
    if (!b) continue;
    try {
      await abrirRutina(b, t, lanzar);
      console.log('batuta', b.nombre, '→', t.nombre);
    } catch (e: any) { console.error('batuta', b.nombre, t.nombre, e.message); alFallar(b, t, e.message); }
  }
}

/** Todo lo que la web necesita de las batutas de este servidor. */
export const vista = () => B.batutas().map((b) => ({ ...b, notas: B.notas(b.id), tareas: B.tareas(b.id), skills: B.skills(b.id) }));
