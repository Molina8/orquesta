import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabeceraDescarga } from '../src/descarga.ts';

test('pide al navegador que descargue el archivo con su nombre, también con tildes y espacios', () => {
  assert.equal(cabeceraDescarga('/home/x/Informe final ñ.pdf'),
    `attachment; filename="Informe final _.pdf"; filename*=UTF-8''Informe%20final%20%C3%B1.pdf`);
});

test('no deja colar comillas ni saltos de línea en la cabecera', () => {
  const c = cabeceraDescarga('/tmp/a"b\r\nc.pdf');
  assert.ok(!/[\r\n]/.test(c));
  assert.match(c, /^attachment; filename="a_b__c\.pdf"/);
});
