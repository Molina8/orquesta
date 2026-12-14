import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proyectosReales, proyectosVisibles } from '../src/util.ts';

const p = (id: string) => ({ id }) as any;

test('el grupo «Chats» no es un proyecto para elegir, y en la lista solo sale si tiene sesiones, al final', () => {
  const ps = [p('chats'), p('a'), p('b')];
  assert.deepEqual(proyectosReales(ps).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(proyectosVisibles(ps, []).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(proyectosVisibles(ps, [{ projectId: 'chats' } as any]).map((x) => x.id), ['a', 'b', 'chats']);
});
