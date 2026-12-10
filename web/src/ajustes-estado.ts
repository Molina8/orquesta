// Qué apartado de Ajustes está abierto (null: cerrado). En móvil, 'lista' es la pantalla con todos los apartados.
import { useSyncExternalStore } from 'react';

export type Seccion = 'general' | 'avisos' | 'agentes' | 'conectores' | 'agente-personal' | 'boveda' | 'limites' | 'monitor' | 'maquinas' | 'acerca';
export type Abierto = Seccion | 'lista' | null;

let actual: Abierto = null;
const ls = new Set<() => void>();
const set = (v: Abierto) => { actual = v; ls.forEach((l) => l()); };

/** Abre Ajustes en un apartado (o en la lista, en móvil). */
export const abrirAjustes = (s: Seccion | 'lista' = 'lista') => set(s);
export const cerrarAjustes = () => set(null);
export const useAjustes = () => useSyncExternalStore((l) => { ls.add(l); return () => { ls.delete(l); }; }, () => actual);

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Apartados que casan con lo buscado (todas las palabras, sin tildes ni mayúsculas); null si no se busca nada. */
export function filtrarAjustes<T extends { label: string; buscar: string }>(items: T[], q: string): T[] | null {
  const t = norm(q.trim());
  if (!t) return null;
  return items.filter((x) => t.split(/\s+/).every((w) => norm(`${x.label} ${x.buscar}`).includes(w)));
}
