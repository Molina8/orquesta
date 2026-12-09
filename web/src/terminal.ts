// Copiar y pegar en las terminales (xterm), como en cualquier terminal moderna, también dentro de la app de escritorio.
import type { Terminal } from '@xterm/xterm';

/** Qué hacer con una tecla: 'pegar', 'copiar' o null (que la trate la terminal). */
export function accionTecla(e: KeyboardEvent, haySeleccion: boolean): 'copiar' | 'pegar' | null {
  if (e.type !== 'keydown' || e.altKey || !(e.ctrlKey || e.metaKey)) return null;
  const k = e.key.toLowerCase();
  if (k === 'v') return 'pegar';
  // Ctrl+C sin selección es «interrumpir» (^C): se deja pasar. Ctrl+Shift+C y Cmd+C copian siempre que haya algo.
  if (k === 'c' && (haySeleccion || e.shiftKey)) return 'copiar';
  return null;
}

/** Conecta los atajos a una terminal. Pegar usa el pegado nativo del navegador (sin pedir permisos). */
export function portapapeles(term: Terminal) {
  term.attachCustomKeyEventHandler((e) => {
    const a = accionTecla(e, term.hasSelection());
    if (a === 'pegar') return false; // xterm no la procesa: el navegador pega y xterm recibe el texto
    if (a === 'copiar') {
      const t = term.getSelection();
      if (t) navigator.clipboard?.writeText(t).catch(() => document.execCommand('copy'));
      e.preventDefault();
      return false;
    }
    return true;
  });
}
