// Estado de una batuta a partir de sus trabajos (sesiones), sin tocar el DOM: se prueba sin navegador.
import type { Item, Session } from './store';
import type { Estado } from './munecos';
import { indicator } from './util';

/** Los trabajos de una batuta, lo último primero. */
export const ordenTrabajos = (sessions: Session[], batutaId: string) =>
  sessions.filter((s) => s.batutaId === batutaId).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));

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
