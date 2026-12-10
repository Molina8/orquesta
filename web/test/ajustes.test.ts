import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrarAjustes } from '../src/ajustes-estado.ts';

const items = [
  { id: 'general', label: 'General', buscar: 'tema oscuro claro' },
  { id: 'agente-personal', label: 'Agente personal', buscar: 'túnel ngrok proyectos permitidos' },
  { id: 'limites', label: 'Recursos y límites', buscar: 'freno memoria ram' },
];

test('el buscador de ajustes encuentra por nombre y por palabras, sin mirar tildes ni mayúsculas', () => {
  assert.deepEqual(filtrarAjustes(items, 'NGROK')!.map((x) => x.id), ['agente-personal']);
  assert.deepEqual(filtrarAjustes(items, 'tunel')!.map((x) => x.id), ['agente-personal']);
  assert.deepEqual(filtrarAjustes(items, 'limites')!.map((x) => x.id), ['limites']);
  assert.deepEqual(filtrarAjustes(items, 'freno ram')!.map((x) => x.id), ['limites']);
  assert.deepEqual(filtrarAjustes(items, 'freno tema'), []);
  assert.equal(filtrarAjustes(items, '  '), null);
});
