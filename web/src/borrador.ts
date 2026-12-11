// Cómo se desvela el borrador (lo que Claude está escribiendo y aún no es un mensaje). Sin React, para poder probarlo.

/** Hasta dónde enseñar del texto cuando el desvelado va por el carácter `n`: palabras enteras y tablas enteras
 *  (una tabla a medias se pinta como texto suelto y luego salta a tabla, y parece que se reescribe). */
export function corteBorrador(t: string, n: number): number {
  n = Math.floor(n);
  let c = n >= t.length ? t.length : Math.max(0, t.slice(0, n).search(/\s\S*$/));
  let j = c; while (j > 0 && t[j - 1] === '\n') j--;
  const ini = t.lastIndexOf('\n', j - 1) + 1; // principio de la última línea con algo que enseñar
  if (!t.startsWith('|', ini)) return c;
  let ts = ini; // primera línea de la tabla
  while (ts > 0) { const p = t.lastIndexOf('\n', ts - 2) + 1; if (!t.startsWith('|', p)) break; ts = p; }
  const lineas: string[] = [];
  let te = ts;
  while (te < t.length && t.startsWith('|', te)) { const f = t.indexOf('\n', te); const fin = f < 0 ? t.length : f; lineas.push(t.slice(te, fin)); te = fin + 1; }
  te = Math.min(t.length, te - 1 < ts ? ts : te - 1);
  const completa = lineas.length >= 2 && /^\|[\s:|-]+\|?\s*$/.test(lineas[1]);
  // Una fila que aún se está escribiendo (la última, sin salto detrás) se deja fuera.
  if (completa && te === t.length && !t.endsWith('\n') && lineas.length > 2) te = t.lastIndexOf('\n', te - 1);
  return completa ? te : ts;
}

/** Cuánto seguir enseñando cuando llega una versión nueva del texto. Lo ya enseñado no se vuelve a escribir: si
 *  ha cambiado algo por el camino se corrige en el sitio. Solo un texto distinto del todo empieza de cero. */
export function seguirBorrador(antes: string, enseñado: number, ahora: string): number {
  let k = 0; while (k < antes.length && k < ahora.length && antes[k] === ahora[k]) k++;
  if (k >= enseñado || k >= enseñado * 0.5) return Math.min(enseñado, ahora.length);
  return 0;
}

// ---------- markdown en vivo ----------
// Ideas de streamdown (Vercel): el texto se parte en bloques y solo se vuelve a pintar el último, que es el que
// crece; y la cola se «cierra» antes de pintarla (remend) para que no salgan asteriscos o comillas sueltas.
import { marked } from 'marked';

/** Bloques de primer nivel (párrafos, listas, tablas, código…) que, juntos, son el texto entero. */
export function bloques(t: string): string[] {
  if (/^\s{0,3}\[[^\]\n]+\]:\s/m.test(t)) return [t]; // definiciones de enlaces: hacen falta todas juntas
  let tokens: { type: string; raw: string }[];
  try { tokens = marked.lexer(t) as any; } catch { return [t]; }
  const out: string[] = [];
  for (const k of tokens) {
    if (k.type === 'space' && out.length) out[out.length - 1] += k.raw;
    else out.push(k.raw);
  }
  return out.join('') === t ? out : [t];
}

/** Cierra lo que la cola deja abierto (negrita, código, tachado, bloque de código) y quita marcas aún vacías. */
export function cerrarMarkdown(t: string): string {
  // Una línea que de momento solo es una marca (una viñeta, un título, una cita) no se enseña aún.
  t = t.replace(/(^|\n)[ \t]*([-*+]|\d+[.)]|#{1,6}|>)[ \t]*$/, '$1');
  const vallas = (t.match(/^[ \t]{0,3}(```|~~~)/gm) || []).length;
  if (vallas % 2) return t + (t.endsWith('\n') ? '' : '\n') + '```';
  // Solo el último párrafo: la negrita o el código no cruzan una línea en blanco.
  const ini = t.lastIndexOf('\n\n') + 1;
  let p = t.slice(ini);
  const cola = p.match(/\s*$/)![0];
  p = p.slice(0, p.length - cola.length);
  // Enlaces e imágenes a medias: se ve el texto, nunca una dirección cortada.
  p = p.replace(/!\[[^\]\n]*(\]\([^)\s]*)?$/, '').replace(/\[([^\]\n]*)\]\([^)\s]*$/, '$1').replace(/\[([^\]\n]*)$/, '$1');
  const comillas = (p.match(/`/g) || []).length;
  const sinCodigo = p.replace(/`[^`]*`/g, '').replace(/`[^`]*$/, '');
  let cierre = comillas % 2 ? '`' : '';
  for (const m of ['~~', '**']) {
    const n = sinCodigo.split(m).length - 1;
    if (!(n % 2)) continue;
    if (p.endsWith(m)) { p = p.slice(0, -m.length); continue; } // aún no hay nada dentro
    cierre += m;
  }
  return t.slice(0, ini) + p + cierre + cola;
}

const LETRA = /[\p{L}\p{N}]/u;
/** Letras y números que hay en los `n` primeros caracteres (lo que se ve igual con markdown o sin él). */
export function contarPlano(t: string, n: number): number {
  let c = 0;
  for (const ch of t.slice(0, n)) if (LETRA.test(ch)) c++;
  return c;
}
/** Dónde, en `t`, se llega a haber visto `plano` letras y números. */
export function posicionEquivalente(t: string, plano: number): number {
  if (plano <= 0) return 0;
  let c = 0, i = 0;
  for (const ch of t) { i += ch.length; if (LETRA.test(ch) && ++c >= plano) return i; }
  return t.length;
}

/** Caracteres por segundo: constante con poco atraso, más deprisa cuanto más se queda atrás, y si ya no va a
 *  llegar más (el mensaje está entero), lo que falta sale enseguida en lugar de seguir goteando. */
export const velocidad = (falta: number, terminado: boolean) => (terminado ? Math.max(260, falta * 5) : Math.max(45, falta * 2.5));

/** Tramos que acaban de aparecer y aún se están fundiendo. `retraso` es negativo: al repintar, la animación
 *  sigue donde iba en vez de volver a empezar. */
export function frescos(marcas: { len: number; t: number }[], ahora: number, dur: number) {
  const out: { desde: number; hasta: number; retraso: number }[] = [];
  for (let i = 1; i < marcas.length; i++) {
    const m = marcas[i];
    if (ahora - m.t < dur && m.len > marcas[i - 1].len) out.push({ desde: marcas[i - 1].len, hasta: m.len, retraso: m.t - ahora });
  }
  return out;
}
