import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corteBorrador, seguirBorrador } from '../src/borrador.ts';

test('se desvela por palabras enteras', () => {
  const t = 'Hola mundo, esto es una prueba';
  assert.equal(t.slice(0, corteBorrador(t, 8)), 'Hola');
  assert.equal(t.slice(0, corteBorrador(t, t.length)), t);
});

test('una tabla sale entera de golpe, nunca como texto suelto que luego salta a tabla', () => {
  const t = 'Comparativa\n\n| A | B |\n| --- | --- |\n| uno | dos |\n| tres | cuatro |\n\nY sigue el texto.';
  const ini = t.indexOf('| A');
  // Si de la tabla solo ha llegado la cabecera (sin su línea de separación), aún no se enseña.
  const aMedias = t.slice(0, t.indexOf('| ---'));
  assert.equal(aMedias.slice(0, corteBorrador(aMedias, aMedias.length)).trimEnd(), 'Comparativa');
  // En cuanto el desvelado llega a una tabla completa, sale entera de golpe.
  assert.ok(t.slice(0, corteBorrador(t, ini + 4)).endsWith('| tres | cuatro |'));
});

test('lo ya enseñado no se vuelve a escribir si el texto cambia un poco por el camino', () => {
  const antes = 'Primer párrafo con bastante texto ya visible.\n\nSegundo párrafo también visto.';
  const ahora = 'Primer párrafo con bastante texto ya visible.\n\nSegundo párrafo tambien visto, y sigue.';
  // Se habían enseñado 70 caracteres: se siguen enseñando 70 (corregidos en el sitio), no se vuelve atrás.
  assert.equal(seguirBorrador(antes, 70, ahora), 70);
  // Si solo crece, se sigue donde iba.
  assert.equal(seguirBorrador(antes, 70, antes + ' Más.'), 70);
});

test('un bloque de texto distinto del todo empieza de cero', () => {
  assert.equal(seguirBorrador('Un texto que ya se había enseñado entero aquí.', 46, 'Otra respuesta nueva, que no tiene nada que ver.'), 0);
});

// ---------- markdown a trozos: lo ya escrito no se vuelve a pintar ----------
import { bloques, cerrarMarkdown, contarPlano, posicionEquivalente, velocidad, frescos } from '../src/borrador.ts';

test('el markdown se parte en bloques que, juntos, son el texto entero', () => {
  const t = 'Primer párrafo.\n\nSegundo **párrafo**.\n\n- uno\n- dos\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nFin.';
  const b = bloques(t);
  assert.equal(b.join(''), t);
  assert.equal(b.length, 6);
  assert.ok(b[2].startsWith('- uno') && b[2].includes('- dos'), 'una lista es un solo bloque');
  assert.ok(b[3].includes('const b = 2'), 'un bloque de código con líneas en blanco no se parte');
});

test('con definiciones de enlaces se deja de una pieza (los bloques sueltos no las verían)', () => {
  const t = 'Mira [la guía][g].\n\nOtro párrafo.\n\n[g]: https://ejemplo.com';
  assert.deepEqual(bloques(t), [t]);
});

test('cierra el markdown a medias para que no salgan asteriscos sueltos', () => {
  assert.equal(cerrarMarkdown('Busca por **su ident'), 'Busca por **su ident**');
  assert.equal(cerrarMarkdown('Usa `guardar'), 'Usa `guardar`');
  assert.equal(cerrarMarkdown('Está ~~mal'), 'Está ~~mal~~');
  assert.equal(cerrarMarkdown('```ts\nconst a = 1'), '```ts\nconst a = 1\n```');
  // Dentro de un bloque de código no se toca nada más.
  assert.equal(cerrarMarkdown('```\nx = a ** b'), '```\nx = a ** b\n```');
  // Lo que está bien cerrado se queda igual.
  assert.equal(cerrarMarkdown('Hola **mundo** y `x`.'), 'Hola **mundo** y `x`.');
  assert.equal(cerrarMarkdown('* uno\n* dos'), '* uno\n* dos');
});

test('no enseña marcas que aún no tienen nada dentro', () => {
  assert.equal(cerrarMarkdown('Texto **'), 'Texto ');
  assert.equal(cerrarMarkdown('Lista:\n\n- '), 'Lista:\n\n');
  assert.equal(cerrarMarkdown('Antes\n\n##'), 'Antes\n\n');
  // Un enlace a medias se ve como texto, sin la dirección cortada.
  assert.equal(cerrarMarkdown('Mira [la guía](https://ejem'), 'Mira la guía');
  assert.equal(cerrarMarkdown('Mira [la gu'), 'Mira la gu');
});

test('del borrador (texto plano de la terminal) al mensaje con markdown se sigue en el mismo sitio', () => {
  const borrador = 'Qué pasa\n\nBusca por su identificador, pero';
  const final = '## Qué pasa\n\nBusca por **su identificador**, pero lo guarda con otro prefijo.';
  const n = contarPlano(borrador, borrador.length);
  const p = posicionEquivalente(final, n);
  assert.equal(final.slice(0, p), '## Qué pasa\n\nBusca por **su identificador**, pero');
  assert.equal(posicionEquivalente(final, 0), 0);
  assert.equal(posicionEquivalente(final, 10_000), final.length);
});

test('el ritmo: constante con poco atraso, más rápido cuanto más atraso, y al terminar se acaba enseguida', () => {
  assert.ok(velocidad(5, false) >= 40);
  assert.ok(velocidad(400, false) > velocidad(40, false));
  assert.ok(velocidad(100, true) > velocidad(100, false));
  // Lo que queda al terminar sale en menos de medio segundo.
  assert.ok(100 / velocidad(100, true) < 0.5);
});

test('solo se funde lo que acaba de aparecer, y continúa donde iba en lugar de empezar de nuevo', () => {
  const marcas = [{ len: 0, t: 0 }, { len: 40, t: 1000 }, { len: 52, t: 1900 }, { len: 60, t: 2000 }];
  const f = frescos(marcas, 2050, 250);
  assert.deepEqual(f, [{ desde: 40, hasta: 52, retraso: -150 }, { desde: 52, hasta: 60, retraso: -50 }]);
  assert.deepEqual(frescos(marcas, 9000, 250), []);
});
