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
