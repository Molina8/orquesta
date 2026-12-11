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
