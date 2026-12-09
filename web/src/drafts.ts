import { useSyncExternalStore } from 'react';

// Borradores del composer por sesión, guardados en el navegador: sobreviven a cambiar de chat, abrir otra
// pantalla o recargar la app. El dictado escribe aquí aunque el composer de esa sesión ya no esté a la vista.

export type DraftAtt = { path: string; url: string; name: string };
export type Draft = { text: string; atts: DraftAtt[]; at: number };

const KEY = 'orq-borradores';
const MAX_AGE = 30 * 864e5;
const EMPTY: Draft = { text: '', atts: [], at: 0 };

let all: Record<string, Draft> = {};
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
  const now = Date.now();
  for (const [k, d] of Object.entries<any>(raw)) {
    if (d && typeof d.text === 'string' && now - (d.at || 0) < MAX_AGE) all[k] = { text: d.text, atts: Array.isArray(d.atts) ? d.atts : [], at: d.at };
  }
} catch { all = {}; }

let timer: ReturnType<typeof setTimeout> | null = null;
const persist = () => {
  if (timer) return;
  timer = setTimeout(() => { timer = null; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {} }, 300);
};
// Si la app se va a segundo plano (iPhone) o se cierra, se guarda ya, sin esperar.
const flush = () => { if (timer) { clearTimeout(timer); timer = null; } try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {} };
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

const listeners = new Map<string, Set<(d: Draft) => void>>();

export const getDraft = (key: string): Draft => all[key] || EMPTY;

/** Guarda lo que hay en el composer. `quiet` evita avisar al propio composer que lo escribe. */
export function setDraft(key: string, d: { text: string; atts: DraftAtt[] }, quiet = true) {
  const had = !!all[key];
  if (!d.text.trim() && !d.atts.length) { if (!had) return; delete all[key]; }
  else all[key] = { text: d.text, atts: d.atts, at: Date.now() };
  persist();
  if (had !== !!all[key]) { keys = Object.keys(all); keyLs.forEach((l) => l()); }
  if (!quiet) listeners.get(key)?.forEach((l) => l(getDraft(key)));
}

/** Añade texto al final del borrador (lo usa el dictado) y avisa al composer si está abierto. */
export function appendDraft(key: string, t: string) {
  const d = getDraft(key);
  setDraft(key, { text: d.text.trim() ? d.text.trimEnd() + ' ' + t : t, atts: d.atts }, false);
}

export function onDraft(key: string, l: (d: Draft) => void) {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key)!.add(l);
  return () => { listeners.get(key)?.delete(l); };
}

// Qué sesiones tienen algo a medio escribir (para marcarlas en la barra lateral).
let keys = Object.keys(all);
const keyLs = new Set<() => void>();
export const useDraftKeys = () => useSyncExternalStore((l) => { keyLs.add(l); return () => keyLs.delete(l); }, () => keys);
