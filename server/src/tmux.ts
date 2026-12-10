// tmux propio (socket "orquesta"), separado del de Remote Control.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const TMUX_ARGS = ['-L', 'orquesta'];
export const tmux = (...args: string[]) => run('tmux', [...TMUX_ARGS, ...args], { maxBuffer: 8e6 });
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function capture(name: string) {
  return (await tmux('capture-pane', '-p', '-t', name)).stdout;
}
export async function liveSessions(): Promise<Set<string>> {
  try { return new Set((await tmux('list-sessions', '-F', '#{session_name}')).stdout.split('\n').filter(Boolean)); }
  catch { return new Set(); }
}
/** Pega texto como un bloque (paste-buffer -p = bracketed paste) y pulsa Enter. */
export async function paste(name: string, text: string) {
  const buf = `orqbuf-${name}`;
  await new Promise<void>((ok, ko) => {
    const p = execFile('tmux', [...TMUX_ARGS, 'load-buffer', '-b', buf, '-'], (e) => (e ? ko(e) : ok()));
    p.stdin!.end(text);
  });
  await tmux('paste-buffer', '-p', '-d', '-b', buf, '-t', name);
  await sleep(250);
  await tmux('send-keys', '-t', name, 'Enter');
}
export const keys = (name: string, ...k: string[]) => tmux('send-keys', '-t', name, ...k);

// Pie de la TUI: "⏸ manual mode on", "⏵⏵ accept edits on", "⏸ plan mode on", "⏵⏵ auto mode on"…
export function modeFromScreen(screen: string): string | null {
  const tail = screen.split('\n').slice(-4).join('\n');
  if (/accept edits on/i.test(tail)) return 'acceptEdits';
  if (/plan mode on/i.test(tail)) return 'plan';
  if (/auto mode on/i.test(tail)) return 'auto';
  if (/bypass permissions on/i.test(tail)) return 'bypassPermissions';
  if (/don.t ask mode on/i.test(tail)) return 'dontAsk';
  if (/manual mode on/i.test(tail)) return 'manual';
  return null;
}
export const isBusy = (screen: string) => /esc to interrupt/i.test(screen);

export type Dialogo = { tool: string; titulo: string; detalle: string; opciones: string[]; cursor: number; siempre: number; no: number };

/**
 * Diálogo de permiso de Claude Code en la terminal ("Do you want to proceed?" + opciones numeradas).
 * Normalmente llega a Orquesta por el gancho PermissionRequest; si esa conexión se corta (Orquesta se reinicia
 * al actualizarse), Claude Code lo muestra en su terminal y solo se puede recuperar leyendo la pantalla.
 */
export function dialogoDePermiso(screen: string): Dialogo | null {
  const lines = screen.split('\n').map((l) => l.replace(/\s*│\s*$/, '').replace(/^\s*│\s?/, ' ').trimEnd());
  const qi = lines.findLastIndex((l) => /^\s*(Do you want|Would you like)\b.*\?\s*$/.test(l));
  if (qi < 0) return null;
  const opciones: string[] = []; let cursor = 0;
  for (let i = qi + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(❯\s*)?(\d+)\.\s+(.+)$/);
    if (!m) { if (opciones.length) break; continue; }
    if (Number(m[2]) !== opciones.length + 1) break;
    if (m[1]) cursor = opciones.length;
    opciones.push(m[3].trim());
  }
  const no = opciones.findIndex((o) => /^No\b/.test(o));
  if (opciones.length < 2 || !/^Yes\b/.test(opciones[0]) || no < 0) return null;
  // Cabecera: la línea justo bajo el último separador continuo (─) antes de la pregunta: "Bash command", "Edit file"…
  const si = lines.slice(0, qi).findLastIndex((l) => /^\s*─{8,}/.test(l));
  const cuerpo = lines.slice(si + 1, qi).filter((l) => !/^\s*╌{4,}/.test(l));
  while (cuerpo.length && !cuerpo[0].trim()) cuerpo.shift();
  const cabecera = (cuerpo.shift() || '').trim();
  const pregunta = lines[qi].trim();
  const tool = cabecera.split(/\s+/)[0] || 'Permiso';
  const esBash = /^Bash\b/.test(cabecera);
  const titulo = esBash && cuerpo[0]?.trim() ? cuerpo.shift()!.trim() : pregunta;
  const detalle = cuerpo.map((l) => l.replace(/^ {1,2}/, '')).join('\n').trim();
  return { tool, titulo, detalle, opciones, cursor, siempre: opciones.findIndex((o) => /^Yes, and don.t ask again/i.test(o)), no };
}

/**
 * Menú o panel de Claude Code abierto en la terminal (/chrome, /model, /resume…). Mientras está abierto se come
 * lo que se pegue: el mensaje se pierde y el chat se queda en «Enviando…». Se reconoce por su pie («esc to close»,
 * «Esc to exit»…). Un diálogo de permiso no cuenta: tiene su propia tarjeta y Escape lo denegaría.
 */
export function menuAbierto(screen: string): boolean {
  if (dialogoDePermiso(screen)) return false;
  const pie = screen.split('\n').filter((l) => l.trim()).slice(-3).join('\n');
  return /\besc\s+to\s+(close|cancel|exit|go back)\b/i.test(pie);
}

/** Teclas para mover el cursor del menú de `desde` a `hasta` y elegir esa opción. */
export const teclasPara = (desde: number, hasta: number) => [...Array(Math.abs(hasta - desde)).fill(hasta > desde ? 'Down' : 'Up'), 'Enter'];
