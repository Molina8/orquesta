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
