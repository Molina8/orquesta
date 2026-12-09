import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accionTecla } from '../src/terminal.ts';

const k = (key: string, o: { ctrl?: boolean; meta?: boolean; shift?: boolean; type?: string } = {}) =>
  ({ key, ctrlKey: !!o.ctrl, metaKey: !!o.meta, shiftKey: !!o.shift, altKey: false, type: o.type || 'keydown' }) as KeyboardEvent;

test('Ctrl+V, Cmd+V y Ctrl+Shift+V pegan', () => {
  assert.equal(accionTecla(k('v', { ctrl: true }), false), 'pegar');
  assert.equal(accionTecla(k('v', { meta: true }), false), 'pegar');
  assert.equal(accionTecla(k('V', { ctrl: true, shift: true }), false), 'pegar');
});

test('Ctrl+C copia solo si hay algo seleccionado; si no, llega a la terminal (interrumpir)', () => {
  assert.equal(accionTecla(k('c', { ctrl: true }), true), 'copiar');
  assert.equal(accionTecla(k('c', { ctrl: true }), false), null);
  assert.equal(accionTecla(k('C', { ctrl: true, shift: true }), false), 'copiar');
  assert.equal(accionTecla(k('c', { meta: true }), true), 'copiar');
});

test('el resto de teclas y los keyup no se tocan', () => {
  assert.equal(accionTecla(k('v'), false), null);
  assert.equal(accionTecla(k('a', { ctrl: true }), true), null);
  assert.equal(accionTecla(k('v', { ctrl: true, type: 'keyup' }), false), null);
});
