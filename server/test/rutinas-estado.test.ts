import { test } from 'node:test';
import assert from 'node:assert/strict';

const base = { nombre: 'Corchea', rol: 'Vigila n8n', proyectos: ['p1'] };

test('rutinas: se lee la línea Estado del último mensaje, con o sin negrita', async () => {
  const B = await import('../src/batutas.ts');
  assert.equal(B.estadoDe('Todo revisado.\n\nEstado: OK'), 'ok');
  assert.equal(B.estadoDe('**Estado:** Avisos'), 'avisos');
  assert.equal(B.estadoDe('Hay dos workflows caídos.\n**Estado: FALLO**\n'), 'fallo');
  assert.equal(B.estadoDe('estado: aviso'), 'avisos');
  // Si aparece varias veces, manda la última.
  assert.equal(B.estadoDe('Estado: OK (ayer)\n…\nEstado: FALLO'), 'fallo');
  assert.equal(B.estadoDe('Sin línea de estado'), null);
  assert.equal(B.estadoDe(''), null);
});

test('rutinas: el encargo pide cerrar con la línea Estado', async () => {
  const B = await import('../src/batutas.ts');
  const e = B.encargoDeRutina('Revisa n8n');
  assert.ok(e.startsWith('Revisa n8n'));
  assert.match(e, /Estado: OK/);
  assert.match(e, /Estado: FALLO/);
});

const deps = (texto: string, avisos: { titulo: string; cuerpo: string }[], error = false) =>
  ({ texto: () => texto, error: () => error, avisar: (titulo: string, cuerpo: string) => { avisos.push({ titulo, cuerpo }); } });

test('rutinas: al terminar avisa solo si no fue OK, y una sola vez', async () => {
  const B = await import('../src/batutas.ts');
  const { tickBatutas, alTerminarRutina } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Triángulo' });
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'Revisa n8n', days: '2', time: '09:00' });
  await tickBatutas(new Date(2026, 11, 8, 9, 0), async (o) => (o.rutina === t.id ? { id: 'ses-f' } : { id: 'otra' }));
  const s = { id: 'ses-f', row: { name: 'Ensayo · 8 dic', batuta_rutina: t.id } };
  const avisos: { titulo: string; cuerpo: string }[] = [];
  assert.equal(alTerminarRutina(s, deps('**Resumen:** n8n caído desde las 3:00.\nEstado: FALLO', avisos)), true);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].titulo, /fallo/i);
  assert.match(avisos[0].cuerpo, /n8n caído/);
  assert.doesNotMatch(avisos[0].cuerpo, /Estado/);
  // Si el usuario sigue hablando en esa sesión, ya es una sesión más.
  assert.equal(alTerminarRutina(s, deps('Estado: FALLO', avisos)), false);
  assert.equal(avisos.length, 1);
});

test('rutinas: si acaba en OK no se avisa; sin línea de estado o con error queda el aviso normal', async () => {
  const B = await import('../src/batutas.ts');
  const { lanzarTarea, alTerminarRutina } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Piano' });
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Copia', encargo: 'Haz la copia', days: '1', time: '03:00' });
  const avisos: { titulo: string; cuerpo: string }[] = [];
  const fila = (id: string) => ({ id, row: { name: 'Copia', batuta_rutina: t.id } });

  const s1 = await lanzarTarea(t.id, async (o) => { assert.match(o.prompt!, /Estado: OK/); return { id: 'ses-ok' }; });
  assert.equal(alTerminarRutina(fila(s1.id), deps('Copia hecha.\nEstado: OK', avisos)), true);
  const s2 = await lanzarTarea(t.id, async () => ({ id: 'ses-nada' }));
  assert.equal(alTerminarRutina(fila(s2.id), deps('Copia hecha.', avisos)), false);
  const s3 = await lanzarTarea(t.id, async () => ({ id: 'ses-err' }));
  assert.equal(alTerminarRutina(fila(s3.id), deps('Estado: FALLO', avisos, true)), false);
  assert.equal(avisos.length, 0);
});

test('rutinas: una sesión que no es rutina no se toca', async () => {
  const { alTerminarRutina } = await import('../src/batutas-trabajo.ts');
  assert.equal(alTerminarRutina({ id: 'chat', row: { name: 'Chat', batuta_rutina: null } }, { texto: () => 'Estado: FALLO', error: () => false, avisar: () => { throw new Error('no debe avisar'); } }), false);
});
