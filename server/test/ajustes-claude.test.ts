import { test } from 'node:test';
import assert from 'node:assert/strict';

const fila = (o: object) => ({ id: 'aj', token: 't', name: 'x', status: 'idle', batuta_id: null, batuta_rutina: null, parent_id: null, provider: null, agent: null, statusline: null, ...o }) as any;

test('ajustes de Claude Code: las PR no llevan la firma «Generated with…»; la coautoría de los commits no se toca', async () => {
  const S = await import('../src/sessions.ts');
  const a: any = S.hookSettings(new S.Session(fila({})));
  assert.deepEqual(a.attribution, { pr: '' });
  assert.equal(a.permissions.deny, undefined, 'una sesión normal conserva todas sus herramientas');
});

test('ajustes de Claude Code: una batuta solo puede programar con las rutinas de Orquesta', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ nombre: 'Reloj', proyectos: ['p1'] });
  const a: any = S.hookSettings(new S.Session(fila({ id: 'aj2', batuta_id: b.id })));
  for (const n of ['CronCreate', 'ScheduleWakeup', 'RemoteTrigger']) assert.ok(a.permissions.deny.includes(n), n);
});

test('instrucciones: las pull requests van sin firmas de herramientas', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  assert.match(componerInstrucciones({ role: null, padre: null, rama: null }), /Generated with/);
});
