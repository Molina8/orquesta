import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuentaAtras } from '../src/util.ts';

const en = (min: number) => Date.now() + min * 60e3 + 30e3;

test('cuenta atrás corta, como en la barra inferior', () => {
  assert.equal(cuentaAtras(en(35)), '35m');
  assert.equal(cuentaAtras(en(2 * 60 + 48)), '2h 48m');
  assert.equal(cuentaAtras(en(3 * 60)), '3h');
  assert.equal(cuentaAtras(en((4 * 24 + 6) * 60 + 10)), '4d 6h');
  assert.equal(cuentaAtras(en(3 * 24 * 60)), '3d');
  assert.equal(cuentaAtras(Date.now() - 1000), '0m');
});

test('referencia de un elemento de la vista previa, lista para el mensaje', async () => {
  const { referenciaElemento } = await import('../src/util.ts');
  assert.equal(referenciaElemento({ port: 5173, path: '/precios', selector: 'main > a.btn', html: '<a class="btn">Crear</a>' }),
    'Elemento de la vista previa (localhost:5173/precios), selector `main > a.btn`:\n```html\n<a class="btn">Crear</a>\n```');
});
