import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAgyUsage } from '../src/cuotas.ts';

test('parseAgyUsage: interpreta cuota semanal de `agy usage --json`', () => {
  const now = 1_700_000_000_000;
  const raw = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [{
          name: 'Gemini Models',
          buckets: [{
            id: 'gemini-weekly',
            name: 'Weekly Limit Remaining',
            window: 'weekly',
            remaining_fraction: 0.9058,
            reset_time: '2026-12-16T18:47:52Z',
          }],
        }],
      },
    },
  });
  const c = parseAgyUsage(raw, now)!;
  assert.equal(c.h5, undefined);
  assert.equal(c.d7, 9.4);
  assert.equal(c.r7, Date.parse('2026-12-16T18:47:52Z'));
  assert.equal(c.at, now);
});

test('parseAgyUsage: interpreta ventanas de 5 horas y semanal juntas', () => {
  const raw = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [{
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-5h', window: 'five_hour', remaining_fraction: 0.75, reset_time: '2026-12-11T21:00:00Z' },
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.4, reset_time: '2026-12-16T18:00:00Z' },
          ],
        }],
      },
    },
  });
  const c = parseAgyUsage(raw, 123)!;
  assert.equal(c.h5, 25);
  assert.equal(c.d7, 60);
  assert.equal(c.r5, Date.parse('2026-12-11T21:00:00Z'));
  assert.equal(c.r7, Date.parse('2026-12-16T18:00:00Z'));
});

test('parseAgyUsage: devuelve null si el JSON no es válido o falló', () => {
  assert.equal(parseAgyUsage('no es json'), null);
  assert.equal(parseAgyUsage(JSON.stringify({ status: 'ERROR' })), null);
});
