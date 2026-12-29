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

export type Dialogo = { tool: string; titulo: string; detalle: string; opciones: string[]; cursor: number; si: number; siempre: number; no: number };

/**
 * Diálogo de permiso de Claude Code en la terminal ("Do you want to proceed?" + opciones). Las opciones suelen ir
 * numeradas con «Yes» primero, pero algunas confirmaciones (la URL de vuelta de un inicio de sesión OAuth) las
 * ponen sin número y con «No» primero y marcado.
 * Normalmente llega a Orquesta por el gancho PermissionRequest; si esa conexión se corta (Orquesta se reinicia
 * al actualizarse), Claude Code lo muestra en su terminal y solo se puede recuperar leyendo la pantalla.
 */
export function dialogoDePermiso(screen: string): Dialogo | null {
  const lines = screen.split('\n').map((l) => l.replace(/\s*│\s*$/, '').replace(/^\s*│\s?/, ' ').trimEnd());
  const qi = lines.findLastIndex((l) => /^\s*(Do you want|Would you like)\b.*\?\s*$/.test(l));
  if (qi < 0) return null;
  const opciones: string[] = []; let cursor = 0;
  for (let i = qi + 1; i < lines.length; i++) {
    // Numerada ("2. Yes, and don't ask again…") o suelta, que entonces solo vale si empieza por Yes o No.
    const m = lines[i].match(/^\s*(❯\s*)?(?:(\d+)\.\s+(.+)|((?:Yes|No)\b.*))$/);
    if (!m) { if (opciones.length) break; continue; }
    if (m[2] && Number(m[2]) !== opciones.length + 1) break;
    if (m[1]) cursor = opciones.length;
    opciones.push((m[3] ?? m[4]).trim());
  }
  const si = opciones.findIndex((o) => /^Yes\b/.test(o));
  const no = opciones.findIndex((o) => /^No\b/.test(o));
  if (opciones.length < 2 || si < 0 || no < 0) return null;
  // Cabecera: la línea justo bajo el último separador continuo (─) antes de la pregunta: "Bash command", "Edit file"…
  const sep = lines.slice(0, qi).findLastIndex((l) => /^\s*─{8,}/.test(l));
  const cuerpo = lines.slice(sep + 1, qi).filter((l) => !/^\s*╌{4,}/.test(l));
  while (cuerpo.length && !cuerpo[0].trim()) cuerpo.shift();
  let cabecera = (cuerpo.shift() || '').trim();
  // «Tool use» es un rótulo genérico: la herramienta va en la línea siguiente ("resend — Complete Authentication Tool: (MCP)").
  if (/^Tool use$/i.test(cabecera) && cuerpo[0]?.trim()) cabecera = cuerpo.shift()!.trim();
  const pregunta = lines[qi].trim();
  const tool = cabecera.split(/\s+/)[0] || 'Permiso';
  const esBash = /^Bash\b/.test(cabecera);
  const titulo = esBash && cuerpo[0]?.trim() ? cuerpo.shift()!.trim() : pregunta;
  const detalle = cuerpo.map((l) => l.replace(/^ {1,2}/, '')).join('\n').trim();
  return { tool, titulo, detalle, opciones, cursor, si, siempre: opciones.findIndex((o) => /^Yes, and don.t ask again/i.test(o)), no };
}

/**
 * Menú o panel de Claude Code abierto en la terminal (/chrome, /model, /resume…). Mientras está abierto se come
 * lo que se pegue: el mensaje se pierde y el chat se queda en «Enviando…». Se reconoce por su pie («esc to close»,
 * «Esc to exit»…). Un diálogo de permiso no cuenta: tiene su propia tarjeta y Escape lo denegaría.
 */
export function menuAbierto(screen: string): boolean {
  if (dialogoDePermiso(screen) || dialogoDeArranque(screen)) return false;
  const pie = screen.split('\n').filter((l) => l.trim()).slice(-3).join('\n');
  return /\besc\s+to\s+(close|cancel|exit|go back)\b/i.test(pie);
}

/**
 * Diálogo del arranque de Claude Code: «¿confías en esta carpeta?» o «Adding a new directory» (--add-dir, que al
 * reanudar se pregunta otra vez). Lo acepta `acceptStartupDialogs`; mientras está, no se pega nada ni se pulsa
 * Escape: en este diálogo Escape no cierra un menú, cierra Claude Code entero.
 */
export const DIALOGO_ARRANQUE_SI = /Yes, I trust this folder|Yes, add it|Yes, continue/;
export const dialogoDeArranque = (screen: string) =>
  DIALOGO_ARRANQUE_SI.test(screen.split('\n').filter((l) => l.trim()).slice(-6).join('\n'));

export type Menu = { texto: string; opciones: string[]; cursor: number };
/** Un menú cualquiera de los que Claude Code puede poner antes de empezar: colores, servidores MCP del proyecto… */
export function menuDeArranque(screen: string): Menu | null {
  const lines = screen.split('\n').map((l) => l.trimEnd()), llenas = lines.filter((l) => l.trim());
  if (!/\benter to (confirm|continue|select)\b/i.test(llenas.slice(-3).join('\n'))) return null;
  const c = lines.findLastIndex((l) => /^\s*❯\s+\S/.test(l));
  if (c < 0) return null;
  // El texto de las opciones empieza en la misma columna; lo que va más adentro es la explicación de la de arriba.
  const col = lines[c].search(/[^\s❯✔]/), sangria = (l: string) => l.search(/[^\s❯✔]/), limpia = (l: string) => l.replace(/^[\s❯✔]+/, '').replace(/^\d+\.\s+/, '').replace(/\s*✔$/, '');
  let a = c, b = c;
  while (a > 0 && lines[a - 1].trim() && sangria(lines[a - 1]) >= col) a--;
  while (b < lines.length - 1 && lines[b + 1].trim() && sangria(lines[b + 1]) >= col && !/─{8,}|╌{8,}/.test(lines[b + 1])) b++;
  const filas = lines.slice(a, b + 1).map((l, i) => ({ l, i: a + i })).filter((x) => sangria(x.l) === col);
  if (filas.length < 2) return null;
  const arriba = lines.slice(0, a), sep = arriba.findLastIndex((l) => /─{8,}|╌{8,}/.test(l));
  const texto = arriba.slice(sep + 1).map((l) => l.trim()).filter((l) => l && !/[█▓▒░]|\.{8,}/.test(l)).slice(-8).join('\n');
  return { texto, opciones: filas.map((x) => limpia(x.l)), cursor: filas.findIndex((x) => x.i === c) };
}

/** Teclas para mover el cursor del menú de `desde` a `hasta` y elegir esa opción. */
export const teclasPara = (desde: number, hasta: number) => [...Array(Math.abs(hasta - desde)).fill(hasta > desde ? 'Down' : 'Up'), 'Enter'];

// ---------- texto en curso: lo que Claude Code va escribiendo antes de que llegue al transcript ----------
// El transcript (.jsonl) solo recibe cada bloque de texto cuando termina; la TUI, en cambio, lo pinta según llega.
// Se lee de la pantalla como borrador y se sustituye por el mensaje de verdad en cuanto aparece en el transcript.
const TABLA = /^\s*[┌│├└]/;
const esSeparador = (l: string) => { const t = l.trim(); return t.length >= 20 && (t.match(/─/g)?.length || 0) >= t.length * 0.7; };
/** Líneas de la conversación (encima de la caja de escribir), sin el borde de un panel dividido, y el ancho útil. */
function conversacion(screen: string): { lineas: string[]; ancho: number } | null {
  const crudas = screen.split('\n').map((l) => l.replace(/\s+$/, ''));
  let caja = -1;
  for (let i = crudas.length - 2; i >= 0; i--) if (esSeparador(crudas[i]) && /^❯/.test(crudas[i + 1])) { caja = i; break; }
  if (caja < 0) return null;
  const arriba = crudas.slice(0, caja).map((l) => [...l]);
  // Panel lateral de Claude Code (cambios, tareas…): una «│» en la misma columna en casi todas las líneas. Se corta ahí.
  const cuenta = new Map<number, number>();
  for (const l of arriba) l.forEach((ch, i) => { if (ch === '│' && i >= 30) cuenta.set(i, (cuenta.get(i) || 0) + 1); });
  const [col, n] = [...cuenta].sort((a, b) => b[1] - a[1])[0] || [0, 0];
  const panel = n >= 3 && n >= arriba.filter((l) => l.length > col).length * 0.6 ? col : 0;
  // Sin panel claro, se quita igualmente un borde «│» suelto al final (pero no el cierre de una fila de tabla).
  const lineas = arriba.map((l) => { const t = (panel ? l.slice(0, panel) : l).join('').replace(/\s+$/, ''); return panel || TABLA.test(t) ? t : t.replace(/\s*│$/, ''); });
  return { lineas, ancho: panel || [...crudas[caja]].length };
}
/** Tabla pintada con caracteres de caja → tabla de markdown (las celdas partidas en varias líneas se juntan). */
function tablaMarkdown(ls: string[]): string[] {
  const filas: string[][] = [];
  let actual: string[] | null = null, cabecera = -1;
  for (const l of ls) {
    const t = l.trim();
    if (/^[┌└]/.test(t)) { actual = null; continue; }
    if (t.startsWith('├')) { if (cabecera < 0) cabecera = filas.length; actual = null; continue; }
    const celdas = t.split('│').slice(1, -1).map((c) => c.trim());
    if (!actual) { actual = celdas; filas.push(actual); } else celdas.forEach((c, i) => { if (c) actual![i] = actual![i] ? actual![i] + ' ' + c : c; });
  }
  if (!filas.length) return [];
  const fila = (cs: string[]) => '|' + cs.map((c) => (c ? ` ${c} ` : ' ')).join('|') + '|';
  return [fila(filas[0]), '|' + filas[0].map(() => ' --- ').join('|') + '|', ...filas.slice(1).map(fila)];
}
/** Junta las líneas que la terminal cortó: una línea siguió en la de abajo si su primera palabra no cabía. */
function desenvolver(lineas: string[], ancho: number): string {
  const out: string[] = [];
  let prevAncho = 0; // ancho de la línea anterior tal cual se pintó (con sangría)
  let tabla: string[] = [];
  const cerrarTabla = () => { if (tabla.length) { out.push(...tablaMarkdown(tabla)); tabla = []; prevAncho = 0; } };
  for (const l of lineas) {
    if (TABLA.test(l)) { tabla.push(l); continue; }
    cerrarTabla();
    if (out.length && out[out.length - 1].startsWith('|') && l.trim()) out.push(''); // la tabla necesita su línea en blanco
    if (/^ {16,}\S/.test(l) && !/^ {16,}\S.{60}/.test(l)) continue; // aviso alineado a la derecha («✔ Update installed…»)
    const texto = l.replace(/^ {2}/, '');
    const primera = texto.trim().split(/\s/)[0] || '';
    // Claude Code corta un par de columnas antes del borde: se deja esa holgura. Una viñeta nueva nunca es continuación.
    const vineta = /^\s*([-*•]|\d+[.)])\s/.test(texto);
    const seguia = out.length && out[out.length - 1] !== '' && texto.trim() && /^ /.test(l) && !vineta && prevAncho + 1 + [...primera].length > ancho - 3;
    if (seguia) out[out.length - 1] += ' ' + texto.trim();
    else out.push(texto.trim() ? texto : '');
    prevAncho = [...l].length;
  }
  cerrarTabla();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// Resumen de herramientas de Claude Code, sin «●» ni «⎿»: «Reading 1 file…», «Read 1 file», «Reading src/app.ts»,
// «Searched for 2 patterns, read 3 files (ctrl+o to expand)». Solo cuenta si es la línea entera.
const ACCION = '(?:read(?:ing)?|search(?:ed|ing) for|list(?:ed|ing)|ran|running|fetch(?:ed|ing)|wr(?:ote|iting)|edit(?:ed|ing)|updat(?:ed|ing)|creat(?:ed|ing))\\s+(?:\\d+\\s+[a-z]+|\\S*[./]\\S*)';
const RESUMEN_HERRAMIENTA = new RegExp(`^ {2}${ACCION}(?:,\\s+${ACCION})*\\s*…?(?:\\s*\\(ctrl\\+o to expand\\))?$`, 'i');
/** Recorta el bloque en la primera señal de que ya no es texto: una herramienta, el indicador de trabajo o un aviso. */
function cuerpo(bloque: string[]): string[] {
  const out: string[] = [];
  for (const l of bloque) {
    if (/^ {2}⎿/.test(l)) { while (out.length && out[out.length - 1].trim()) out.pop(); break; } // la línea de antes era la herramienta
    if (RESUMEN_HERRAMIENTA.test(l)) break;
    if (l && !/^ /.test(l)) break; // ● de otro bloque, ✻ trabajando, ❯ un mensaje en cola…
    out.push(l);
  }
  return out;
}
/** El bloque de texto que se está escribiendo, entero (se ve su «● »). Null si lo último es una herramienta o no hay nada. */
export function textoEnCurso(screen: string): string | null {
  const c = conversacion(screen);
  if (!c) return null;
  const { lineas } = c;
  let usuario = -1;
  for (let i = lineas.length - 1; i >= 0; i--) if (/^❯ /.test(lineas[i])) { usuario = i; break; }
  let ini = -1;
  for (let i = lineas.length - 1; i > usuario; i--) if (/^● /.test(lineas[i])) { ini = i; break; }
  if (ini < 0) return null;
  const resto = lineas.slice(ini + 1);
  // «● Bash(ls)» seguido de «⎿ …» es una herramienta, no texto.
  if (resto.find((l) => l.trim())?.match(/^ {2}⎿/)) return null;
  const t = desenvolver(['  ' + lineas[ini].slice(2), ...cuerpo(resto)], c.ancho);
  return t || null;
}
/** Si el bloque es más alto que la pantalla, su «● » ya no se ve: queda la cola, que se cose a lo que ya se tenía. */
export function colaEnCurso(screen: string): string | null {
  const c = conversacion(screen);
  if (!c || c.lineas.some((l) => /^[●❯] /.test(l))) return null;
  // Si arriba queda media tabla (su cabecera ya se fue), se empieza tras ella: rehecha sin cabecera saldría distinta.
  let desde = c.lineas.findIndex((l) => /^ {2}\S/.test(l));
  if (desde >= 0 && TABLA.test(c.lineas[desde]) && !/^\s*┌/.test(c.lineas[desde])) {
    while (desde < c.lineas.length && (TABLA.test(c.lineas[desde]) || !c.lineas[desde].trim())) desde++;
    if (desde >= c.lineas.length || !/^ {2}\S/.test(c.lineas[desde])) return null;
  }
  if (desde < 0) return null;
  const t = desenvolver(cuerpo(c.lineas.slice(desde)), c.ancho);
  return t || null;
}
export function coserBorrador(antes: string | null, entero: string | null, cola?: string | null): string | null {
  if (entero) return entero;
  if (!antes || !cola) return antes;
  const cabeza = cola.split('\n')[0].slice(0, 60);
  if (cabeza.length < 8) return antes;
  const i = antes.lastIndexOf(cabeza);
  if (i < 0) return antes;
  // La cola solo puede alargar lo leído (o acabar la última línea, que se estaba escribiendo); si contradice algo
  // anterior, se queda lo que había: cambiar lo ya mostrado hace que la web lo vuelva a escribir.
  const viejo = antes.slice(i);
  let k = 0; while (k < viejo.length && k < cola.length && viejo[k] === cola[k]) k++;
  return k > viejo.lastIndexOf('\n') ? antes.slice(0, i) + cola : antes;
}
const plano = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** ¿Este borrador ya está en alguno de estos mensajes del transcript? (Allí lleva markdown; aquí, ya pintado.) */
export function yaEscrito(borrador: string, mensajes: string[]): boolean {
  const b = plano(borrador).slice(0, 120);
  return !!b && mensajes.some((m) => plano(m).includes(b));
}
