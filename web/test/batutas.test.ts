import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoBatuta, ordenTrabajos } from '../src/batutas-util.ts';
import { munecoSvg } from '../src/munecos.ts';
import type { Session } from '../src/store.ts';

const ses = (o: Partial<Session>): Session => ({
  id: 'x', projectId: null, parentId: null, name: 'n', cwd: '/', status: 'idle', alive: true, createdAt: 0, lastActivity: 1, seenAt: 5,
  stoppedAt: null, mode: null, model: null, bgTasks: 0, sort: 0, statusline: {}, pending: [], batutaId: 'b1', ...o,
} as Session);

test('estadoBatuta: sin trabajos, en reposo', () => {
  assert.deepEqual(estadoBatuta([], {}), { estado: 'reposo', aviso: 0 });
});

test('estadoBatuta: lo que te necesita manda, con cuántos', () => {
  const r = estadoBatuta([ses({ id: 'a', status: 'needs_you' }), ses({ id: 'b', status: 'working' }), ses({ id: 'c', status: 'needs_you' })], {});
  assert.deepEqual(r, { estado: 'necesita', aviso: 2 });
});

test('estadoBatuta: trabajando, luego falló, luego listo por revisar', () => {
  assert.equal(estadoBatuta([ses({ status: 'working' })], {}).estado, 'trabaja');
  assert.equal(estadoBatuta([ses({ status: 'queued' })], {}).estado, 'trabaja');
  const fallo = ses({ id: 'f', lastActivity: 9 });
  assert.equal(estadoBatuta([fallo, ses({ id: 'v', lastActivity: 2 })], { f: [{ id: '1', ts: 1, kind: 'event', event: 'error', text: 'x' }] as any }).estado, 'falla');
  assert.equal(estadoBatuta([ses({ stoppedAt: 10, seenAt: 5 })], {}).estado, 'listo');
  assert.equal(estadoBatuta([ses({ stoppedAt: 4, seenAt: 5 })], {}).estado, 'reposo');
});

test('ordenTrabajos: los de la batuta, lo último primero', () => {
  const l = ordenTrabajos([ses({ id: 'a', lastActivity: 1 }), ses({ id: 'z', batutaId: null }), ses({ id: 'b', lastActivity: 3 })], 'b1');
  assert.deepEqual(l.map((s) => s.id), ['b', 'a']);
});

test('munecoSvg: cada estado tiene su pose y el globo solo sale si te necesita', () => {
  const n = munecoSvg({ forma: 'campana', color: 'azul', estado: 'necesita', s: 40, aviso: 3 });
  assert.match(n, /class="mu necesita"/);
  assert.match(n, /--s:40px/);
  assert.match(n, /mu-aviso">3</);
  assert.doesNotMatch(munecoSvg({ forma: 'campana', color: 'azul', estado: 'trabaja', aviso: 3 }), /mu-aviso/);
  assert.match(munecoSvg({ forma: 'piano', color: 'menta', estado: 'trabaja' }), /class="notas"/);
  // Forma o color desconocidos no rompen: usan los de por defecto.
  assert.match(munecoSvg({ forma: 'tuba' as any, color: 'fucsia' as any, estado: 'reposo' }), /<svg/);
  // Ids únicos para que dos muñecos en la misma página no compartan degradado.
  const a = munecoSvg({ forma: 'timbal', color: 'ambar', estado: 'reposo' }), b = munecoSvg({ forma: 'timbal', color: 'ambar', estado: 'reposo' });
  assert.notEqual(a.match(/id="(mu\w+)g"/)![1], b.match(/id="(mu\w+)g"/)![1]);
});
