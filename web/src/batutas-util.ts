// Estado de una batuta a partir de sus trabajos (sesiones), sin tocar el DOM: se prueba sin navegador.
import type { Item, Pending, Session } from './store';
import type { Estado } from './munecos';
import { indicator, type Indicator, type Punto } from './util';

/** Los trabajos de una batuta, lo último primero. */
export const ordenTrabajos = (sessions: Session[], batutaId: string) =>
  sessions.filter((s) => s.batutaId === batutaId).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));

/** Sus trabajos y, además, las sesiones hijas que lanzó desde su chat (el código lo delega en ellas). */
export function trabajosDeBatuta(sessions: Session[], batutaId: string) {
  const suyas = new Set(sessions.filter((s) => s.batutaId === batutaId).map((s) => s.id));
  return sessions.filter((s) => suyas.has(s.id) || (!!s.parentId && suyas.has(s.parentId)));
}

/**
 * Hijas del chat de una batuta que siguen en marcha o tienen algo para ti (te necesitan, fallaron o terminaron sin
 * que las hayas visto), lo urgente primero. Las que ya viste y descansan, o están cerradas, no salen.
 */
export function hijasEnMarcha(sessions: Session[], chatId: string, items: Record<string, Item[]>) {
  const RANGO: Record<string, number> = { needs: 0, fail: 1, working: 2, starting: 2, queued: 3, done: 4 };
  return sessions
    .filter((s) => s.parentId === chatId && s.status !== 'ended')
    .map((s) => ({ s, ind: indicator(s, items[s.id]) }))
    .filter(({ s, ind }) => ind in RANGO && (ind !== 'fail' || !s.seenAt || (s.lastActivity || 0) > s.seenAt))
    .sort((a, b) => RANGO[a.ind] - RANGO[b.ind] || (b.s.lastActivity || 0) - (a.s.lastActivity || 0));
}

/** Qué pose pone el muñeco: te necesita (con cuántos), trabaja, falló su último trabajo, tiene algo listo por revisar o reposa. */
export function estadoBatuta(trabajos: Session[], items: Record<string, Item[]>): { estado: Estado; aviso: number } {
  const ind = trabajos.map((s) => indicator(s, items[s.id]));
  const necesita = ind.filter((i) => i === 'needs').length;
  if (necesita) return { estado: 'necesita', aviso: necesita };
  if (ind.some((i) => i === 'working' || i === 'starting' || i === 'queued')) return { estado: 'trabaja', aviso: 0 };
  const ultimo = [...trabajos].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))[0];
  if (ultimo && indicator(ultimo, items[ultimo.id]) === 'fail') return { estado: 'falla', aviso: 0 };
  if (ind.includes('done')) return { estado: 'listo', aviso: 0 };
  return { estado: 'reposo', aviso: 0 };
}

/** Su circulito, como el de las sesiones: azul te necesita, amarillo trabaja, rojo falló, verde terminó sin que lo veas; en reposo, ninguno. */
export function puntoBatuta(trabajos: Session[], items: Record<string, Item[]>): Punto | null {
  const { estado } = estadoBatuta(trabajos, items);
  if (estado === 'trabaja' && trabajos.every((s) => !['working', 'starting'].includes(s.status))) return 'cola';
  return ({ necesita: 'pregunta', trabaja: 'trabaja', falla: 'falla', listo: 'listo', reposo: null } as const)[estado];
}

type EnLista = { nombre: string; sort: number; grupo: string | null; fijada: number };
/** La lista de la izquierda: fijadas arriba, luego las que no tienen grupo y después cada grupo por nombre. */
export function seccionesLista<T extends EnLista>(bs: T[]) {
  const orden = (a: T, b: T) => a.sort - b.sort || a.nombre.localeCompare(b.nombre);
  const resto = bs.filter((b) => !b.fijada);
  const nombres = [...new Set(resto.map((b) => b.grupo).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
  return {
    fijadas: bs.filter((b) => b.fijada).sort(orden),
    sueltas: resto.filter((b) => !b.grupo).sort(orden),
    grupos: nombres.map((nombre) => ({ nombre, batutas: resto.filter((b) => b.grupo === nombre).sort(orden) })),
  };
}

/** Orden para colocar algo entre dos vecinos (arrastrar y soltar). */
export const ordenEntre = (antes?: number, despues?: number) =>
  antes !== undefined && despues !== undefined ? (antes + despues) / 2 : antes !== undefined ? antes + 1 : despues !== undefined ? despues - 1 : Date.now();

const DIA = 24 * 3600e3;
const GRUPOS: [string, string[]][] = [['Te necesita', ['needs']], ['Falló', ['fail']], ['Trabajando', ['working', 'starting']], ['En pausa', ['queued']], ['Por revisar', ['done']]];
/**
 * El panel «Encargos» del chat de una batuta: sus hijas agrupadas por estado (como la pestaña Estado de la barra
 * izquierda). Las que ya terminaron y viste se quedan en «Terminadas», en gris, durante un día.
 */
export function encargosBatuta(sessions: Session[], chatId: string, items: Record<string, Item[]>, ahora = Date.now()) {
  const vivas = hijasEnMarcha(sessions, chatId, items);
  const ya = new Set(vivas.map((h) => h.s.id));
  const terminadas = sessions
    .filter((s) => s.parentId === chatId && !ya.has(s.id) && (s.lastActivity || 0) >= ahora - DIA)
    .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))
    .map((s) => ({ s, ind: 'ended' as Indicator }));
  return [
    ...GRUPOS.map(([titulo, inds]) => ({ titulo, hijas: vivas.filter((h) => inds.includes(h.ind)) })),
    { titulo: 'Terminadas', hijas: terminadas },
  ].filter((g) => g.hijas.length);
}

/** El panel se abre solo la primera vez que la batuta lanza hijas (en escritorio); después manda lo que elegiste. */
export const autoAbrirEncargos = (o: { hijas: number; decidido: boolean; movil: boolean }) => o.hijas > 0 && !o.decidido && !o.movil;

/** Vista dividida con la hija al lado del chat: sin repetirla y como mucho tres a la vez (se va la más antigua). */
export const abrirAlLado = (split: string[], id: string) => (split.includes(id) ? split : [...split, id].slice(-3));

/** Qué panel de la derecha se ve en esta sesión: el de encargos, solo en el chat de una batuta. */
export const panelPara = <P extends string>(panel: P | null, s: { batutaId?: string | null; rutina?: string | null }): P | null =>
  panel === 'encargos' && (!s.batutaId || s.rutina) ? null : panel;

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
/** Cuándo toca la próxima vez una rutina (null si está en pausa o sin días), con un texto corto: «hoy 09:00», «mañana 09:00», «vie 09:00». */
export function proximaRutina(t: { days: string; time: string; enabled: number; last_run: number | null }, ahora = new Date()) {
  const dias = t.days.split(',').filter(Boolean).map(Number);
  if (!t.enabled || !dias.length) return null;
  const [h, m] = t.time.split(':').map(Number);
  for (let i = 0; i < 8; i++) {
    const d = new Date(ahora); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
    if (!dias.includes(d.getDay())) continue;
    if (i === 0 && d.getTime() <= ahora.getTime()) continue;
    return { at: d.getTime(), texto: `${i === 0 ? 'hoy' : i === 1 ? 'mañana' : DIAS_CORTOS[d.getDay()]} ${t.time}` };
  }
  return null;
}
/** Las rutinas de todas las batutas, por cuándo les toca; las que están en pausa, al final. */
export function rutinasProgramadas<T extends Parameters<typeof proximaRutina>[0], B extends { tareas: T[] }>(bs: B[], ahora = new Date()) {
  const at = (t: T) => proximaRutina(t, ahora)?.at ?? Infinity;
  return bs.flatMap((b) => b.tareas.map((t) => ({ b, t: t as B['tareas'][number] }))).sort((x, y) => { const a = at(x.t), c = at(y.t); return a === c ? 0 : a - c; });
}
/** Días de una rutina en corto, de lunes a domingo: «lun, mié, vie», «laborables», «cada día». */
export function diasCortos(days: string) {
  const d = [...new Set(days.split(',').filter(Boolean).map(Number))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const k = [...d].sort().join(',');
  if (k === '0,1,2,3,4,5,6') return 'cada día';
  if (k === '1,2,3,4,5') return 'laborables';
  if (k === '0,6') return 'fin de semana';
  return d.map((x) => DIAS_CORTOS[x]).join(', ');
}

/**
 * Todo lo que espera tu respuesta en los trabajos de una batuta (sus rutinas y sus hijas), lo más antiguo primero para
 * que lo nuevo entre por detrás y no te cambie la tarjeta que estás leyendo. Lo del propio chat ya sale en el chat.
 * `p` es null si la sesión te necesita pero no hay tarjeta (espera en su terminal).
 */
export function atencionBatuta(sessions: Session[], batutaId: string, chatId: string) {
  type Espera = { s: Session; p: Pending | null; at: number };
  return trabajosDeBatuta(sessions, batutaId)
    .filter((s) => s.id !== chatId && s.status !== 'ended')
    .flatMap((s): Espera[] => s.pending.length ? s.pending.map((p) => ({ s, p, at: p.at })) : s.status === 'needs_you' ? [{ s, p: null, at: s.lastActivity || s.createdAt }] : [])
    .sort((a, b) => a.at - b.at);
}

/** Una línea para la lista: qué te espera, o cuántas cosas. */
export function lineaEspera(cola: { titular: string | null }[]): string {
  if (cola.length > 1) return `${cola.length} cosas te esperan`;
  if (!cola.length) return '';
  const t = cola[0].titular;
  return t ? `Te espera: ${/^\p{Lu}\p{Lu}/u.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1)}` : 'Te espera en su terminal';
}

/** Rutinas que se quedaron esperándote y ya tienen una vez más reciente: contestarlas suele sobrar. */
export const rutinasSuperadas = (sessions: Session[], batutaId: string) =>
  sessions.filter((s) => s.batutaId === batutaId && s.rutina && s.status !== 'ended' && (s.pending.length || s.status === 'needs_you')
    && sessions.some((x) => x.rutina === s.rutina && x.createdAt > s.createdAt));

/** A dónde lleva «Atrás» en el móvil: a Rutinas o a la ficha si venías de ahí; si no, al chat de su batuta; las demás, a la lista. */
export function rutaDeVuelta(s: Session, sessions: Session[], previa = ''): string {
  const padre = s.parentId ? sessions.find((x) => x.id === s.parentId && x.batutaId) : undefined;
  if (!s.rutina && !padre) return '';
  if (/^#\/(rutinas$|b\/)/.test(previa)) return previa.slice(2);
  const chat = padre || sessions.find((x) => x.batutaId === s.batutaId && !x.rutina && !x.parentId);
  return chat ? `s/${chat.id}` : '';
}
