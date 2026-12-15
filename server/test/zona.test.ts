import { test } from 'node:test';
import assert from 'node:assert/strict';

test('zona horaria: las horas son las del usuario aunque el servidor vaya en UTC', async () => {
  process.env.TZ = 'UTC';
  const { ponerZona, zona } = await import('../src/zona.ts');
  const B = await import('../src/batutas.ts');
  const { CFG } = await import('../src/config.ts');
  assert.equal(ponerZona('Europe/Madrid'), true);
  assert.equal(zona(), 'Europe/Madrid');
  assert.equal(CFG.zona, 'Europe/Madrid', 'se recuerda al reiniciar');
  const t = { ...B.guardarTarea({ batuta_id: B.guardarBatuta({ nombre: 'Z', proyectos: ['p'] }).id, nombre: 'n', encargo: 'e', days: '1', time: '09:00' }), desde: 0 };
  assert.equal(B.toca(t, new Date('2035-12-03T08:00:00Z')), true, 'las 9:00 de Madrid son las 8:00 UTC');
  assert.equal(B.toca(t, new Date('2035-12-03T07:59:00Z')), false);
  // Un navegador automático del propio servidor (UTC) o un valor inventado no la cambian.
  for (const x of ['UTC', 'Etc/UTC', 'No/Existe', '', null, 7]) assert.equal(ponerZona(x), false);
  assert.equal(zona(), 'Europe/Madrid');
});
