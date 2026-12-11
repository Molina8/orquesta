import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arbolSesiones } from '../src/arbol.ts';
import type { Session } from '../src/store.ts';

const ses = (id: string, o: Partial<Session> = {}): Session => ({
  id, projectId: 'p1', parentId: null, name: id, cwd: '/', status: 'idle', alive: true, createdAt: 0, lastActivity: 1, seenAt: 1,
  stoppedAt: null, mode: null, model: null, bgTasks: 0, sort: 0, statusline: {}, pending: [], ...o,
} as Session);

test('arbolSesiones: las hijas cuelgan de su directora en su proyecto', () => {
  const a = arbolSesiones([ses('dir'), ses('hija', { parentId: 'dir' })]);
  assert.deepEqual(a.roots('p1').map((s) => s.id), ['dir']);
  assert.deepEqual(a.kids('dir').map((s) => s.id), ['hija']);
});

test('arbolSesiones: una hija cuya directora no está en la lista (el chat de una batuta) sale suelta en su proyecto', () => {
  const a = arbolSesiones([ses('hija-de-batuta', { parentId: 'chat-batuta', projectId: 'p2' })]);
  assert.deepEqual(a.roots('p2').map((s) => s.id), ['hija-de-batuta']);
});

test('arbolSesiones: una hija lanzada en otro proyecto se ve en ese proyecto y no colgando de la directora', () => {
  const a = arbolSesiones([ses('dir'), ses('fuera', { parentId: 'dir', projectId: 'p2' })]);
  assert.deepEqual(a.roots('p2').map((s) => s.id), ['fuera']);
  assert.deepEqual(a.kids('dir').map((s) => s.id), []);
});
