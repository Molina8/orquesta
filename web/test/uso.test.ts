import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acpModes, normalizarUso, resetWhen, untilText, usoPorCuenta } from '../src/util.ts';

const H = 3600e3;

test('normalizarUso: una ventana ya reiniciada vale 0 y sin hora', () => {
  const now = Date.now();
  const u = normalizarUso({ h5: 90, d7: 41, r5: now - 60e3, r7: now + H, at: now - 3 * H })!;
  assert.equal(u.h5, 0); assert.equal(u.r5, undefined); assert.equal(u.d7, 41);
});

test('normalizarUso: lecturas antiguas sin hora de reinicio caducan a las 5 horas', () => {
  const now = Date.now();
  assert.equal(normalizarUso({ h5: 50, d7: 20, at: now - 6 * H })!.h5, undefined);
  assert.equal(normalizarUso({ h5: 50, d7: 20, at: now - H })!.h5, 50);
  assert.equal(normalizarUso(undefined), null);
});

test('usoPorCuenta: la cuota de Claude es la de la cuenta, no la de las sesiones que haya en la lista', () => {
  const now = Date.now();
  const vieja = { agent: 'claude', provider: null, status: 'idle', statusline: { rate7d: 24, reset7d: now + 48 * H, at: now } } as any;
  const claude = usoPorCuenta([vieja], { claude: { d7: 41, r7: now + 48 * H, at: now - 10e3 } }).find((c) => c.clave === 'claude')!;
  assert.equal(claude.uso?.d7, 41);
  assert.equal(usoPorCuenta([], { claude: { d7: 41, r7: now + 48 * H, at: now } })[0].uso?.d7, 41);
});

test('resetWhen dice hoy, mañana o el día de la semana', () => {
  const hoy = new Date(); hoy.setHours(23, 50, 0, 0);
  assert.equal(resetWhen(hoy.getTime()), 'hoy a las 23:50');
  assert.equal(resetWhen(hoy.getTime(), true), '23:50');
  const man = new Date(hoy); man.setDate(man.getDate() + 1); man.setHours(9, 0);
  assert.equal(resetWhen(man.getTime()), 'mañana a las 09:00');
  assert.equal(resetWhen(man.getTime(), true), 'mañ.');
  const lejos = new Date(hoy); lejos.setDate(lejos.getDate() + 3);
  assert.match(resetWhen(lejos.getTime()), /^el (domingo|lunes|martes|miércoles|jueves|viernes|sábado) a las 23:50$/);
  assert.equal(resetWhen(lejos.getTime(), true).length, 3);
});

test('untilText resume lo que falta', () => {
  const now = Date.now();
  assert.equal(untilText(now + 35 * 60e3), '35 min');
  assert.equal(untilText(now + (2 * 60 + 10) * 60e3), '2 h 10 min');
  assert.equal(untilText(now + 3 * H), '3 h');
  assert.equal(untilText(now + 26 * H), '1 día');
  assert.equal(untilText(now + 60 * H), '3 días');
});

test('usoPorCuenta incluye la cuota de Antigravity cuando hay lectura', () => {
  const now = Date.now();
  const list = usoPorCuenta([], { antigravity: { d7: 12.5, r7: now + 48 * H, at: now - 10e3 } });
  const agy = list.find((c) => c.clave === 'antigravity');
  assert.ok(agy);
  assert.equal(agy.tipo, 'ventanas');
  assert.equal(agy.uso?.h5, undefined);
  assert.equal(agy.uso?.d7, 12.5);
  assert.equal(agy.uso?.r7, now + 48 * H);
});

test('acpModes añade Auto de Orquesta si el agente ACP no lo ofrece', () => {
  const list = acpModes([{ id: 'default', label: 'Default' }, { id: 'accept-edits', label: 'Accept edits' }, { id: 'plan', label: 'Plan' }]);
  assert.deepEqual(list.map((m) => m.id), ['default', 'accept-edits', 'plan', 'auto']);
  const conAuto = acpModes([{ id: 'default', label: 'Default' }, { id: 'auto', label: 'Auto' }]);
  assert.deepEqual(conAuto.map((m) => m.id), ['default', 'auto']);
});

