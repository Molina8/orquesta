import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rutaEn } from '../src/servidor.ts';

test('en el servidor principal las rutas no cambian', () => {
  assert.equal(rutaEn('', '/api/state'), '/api/state');
  assert.equal(rutaEn('', '/ws'), '/ws');
});

test('en otro servidor, la API, el chat en vivo y las terminales pasan por /srv/<id>', () => {
  assert.equal(rutaEn('taren-1a2b3c', '/api/state'), '/srv/taren-1a2b3c/api/state');
  assert.equal(rutaEn('taren-1a2b3c', '/api/file?p=%2Fa'), '/srv/taren-1a2b3c/api/file?p=%2Fa');
  assert.equal(rutaEn('taren-1a2b3c', '/ws'), '/srv/taren-1a2b3c/ws');
  assert.equal(rutaEn('taren-1a2b3c', '/pty?session=x'), '/srv/taren-1a2b3c/pty?session=x');
});

test('la lista de servidores, los avisos y la propia web siempre son del principal', () => {
  assert.equal(rutaEn('taren-1a2b3c', '/api/servidores'), '/api/servidores');
  assert.equal(rutaEn('taren-1a2b3c', '/api/servidores/x'), '/api/servidores/x');
  assert.equal(rutaEn('taren-1a2b3c', '/api/push/subscribe'), '/api/push/subscribe');
  assert.equal(rutaEn('taren-1a2b3c', '/logout'), '/logout');
  assert.equal(rutaEn('taren-1a2b3c', '/assets/x.js'), '/assets/x.js');
});
