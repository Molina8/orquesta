import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { leerGasto } from '../src/gasto.ts';

test('leerGasto: suma el coste por proveedor, hoy, 30 días y total', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE message (id text, session_id text, time_created integer, time_updated integer, data text)');
  const ahora = new Date(2026, 11, 14, 15).getTime();
  const m = (t: number, d: object) => db.prepare('INSERT INTO message VALUES (?,?,?,?,?)').run(String(Math.random()), 's', t, t, JSON.stringify(d));
  m(ahora - 3600e3, { role: 'assistant', providerID: 'anthropic', cost: 0.5 });
  m(ahora - 5 * 864e5, { role: 'assistant', providerID: 'anthropic', cost: 1 });
  m(ahora - 90 * 864e5, { role: 'assistant', providerID: 'anthropic', cost: 2 });
  m(ahora, { role: 'user', providerID: 'anthropic', cost: 9 });
  m(ahora, { role: 'assistant', providerID: 'opencode', cost: 0 });
  assert.deepEqual(leerGasto(db, ahora), { anthropic: { hoy: 0.5, mes: 1.5, total: 3.5 } });
});
