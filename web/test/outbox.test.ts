import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asentar, type Pendiente } from '../src/outbox.ts';

const u = (id: string, text = 'x', ts = 0) => ({ id, kind: 'user', ts, text });
const p = (key: string, base: number, text = 'x'): Pendiente => ({ key, sessionId: 's', text, images: [], at: 1000, queued: false, base });

test('el mensaje real retira al provisional aunque el texto no coincida (etiquetas, espacios…)', () => {
  const usados = new Set<string>();
  const out = asentar([p('a', 1, 'Hola\n\nlargo')], 's', [u('viejo'), u('n1', '<pasted_content>Hola largo')], usados);
  assert.deepEqual(out, []);
});

test('los mensajes de antes de enviar no cuentan', () => {
  const out = asentar([p('a', 2)], 's', [u('v1'), u('v2')], new Set());
  assert.equal(out.length, 1);
});

test('dos envíos seguidos: cada mensaje real retira uno, por orden', () => {
  const usados = new Set<string>();
  let out = asentar([p('a', 0), p('b', 0)], 's', [u('n1')], usados);
  assert.deepEqual(out.map((o) => o.key), ['b']);
  // El mismo mensaje vuelve a llegar actualizado: no retira otro.
  out = asentar(out, 's', [u('n1')], usados);
  assert.deepEqual(out.map((o) => o.key), ['b']);
  out = asentar(out, 's', [u('n1'), u('n2')], usados);
  assert.deepEqual(out, []);
});

test('solo toca los de su sesión e ignora lo que no es tuyo', () => {
  const otro = { ...p('z', 0), sessionId: 'otra' };
  const out = asentar([otro, p('a', 0)], 's', [{ id: 'r', kind: 'assistant', ts: 0, text: 'hola' }], new Set());
  assert.deepEqual(out.map((o) => o.key), ['z', 'a']);
});

test('si no se conocía el chat al enviar, se guía por la hora', () => {
  const sin = { ...p('a', 0), at: 100_000, base: null };
  assert.equal(asentar([sin], 's', [u('viejo', 'x', 1)], new Set()).length, 1);
  assert.equal(asentar([sin], 's', [u('nuevo', 'x', 99_000)], new Set()).length, 0);
});
