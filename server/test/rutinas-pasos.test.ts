import { test } from 'node:test';
import assert from 'node:assert/strict';

const base = { nombre: 'Corchea', rol: 'Vigila n8n', proyectos: ['p1'] };

test('rutinas con pasos: se lee la línea Estado del último mensaje, con o sin negrita ni tildes', async () => {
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

test('rutinas con pasos: el peor estado manda y el siguiente paso es el primero cuya condición se cumple', async () => {
  const B = await import('../src/batutas.ts');
  assert.equal(B.peor(null, 'ok'), 'ok');
  assert.equal(B.peor('fallo', 'ok'), 'fallo');
  assert.equal(B.peor('ok', 'avisos'), 'avisos');
  const pasos = [
    { encargo: 'Mira el repositorio', si: 'fallo' as const },
    { encargo: 'Prepara el informe', si: 'no_ok' as const },
    { encargo: 'Apunta en el cuaderno', si: 'siempre' as const },
  ];
  // -1 = acaba de terminar el encargo principal.
  assert.equal(B.siguientePaso(pasos, -1, 'fallo'), 0);
  assert.equal(B.siguientePaso(pasos, -1, 'avisos'), 1);
  assert.equal(B.siguientePaso(pasos, -1, 'ok'), 2);
  assert.equal(B.siguientePaso(pasos, 0, 'fallo'), 1);
  assert.equal(B.siguientePaso(pasos, 2, 'fallo'), -1);
  // Sin estado conocido solo valen los pasos de «siempre».
  assert.equal(B.siguientePaso(pasos, -1, null), 2);
  assert.equal(B.siguientePaso([], -1, 'ok'), -1);
});

test('rutinas con pasos: se guardan, se validan y las de antes quedan sin pasos', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  const simple = B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'Revisa', days: '1', time: '08:00' });
  assert.deepEqual(B.tarea(simple.id)!.pasos, []);
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo largo', encargo: 'Revisa n8n', days: '1', time: '08:00',
    pasos: [{ encargo: ' Mira el repo ', si: 'fallo' }, { encargo: '   ', si: 'ok' }, { encargo: 'Informe', si: 'rarísimo' as any }] });
  // Los vacíos se quitan y una condición rara pasa a «siempre».
  assert.deepEqual(B.tarea(t.id)!.pasos, [{ encargo: 'Mira el repo', si: 'fallo' }, { encargo: 'Informe', si: 'siempre' }]);
  assert.deepEqual(B.tareas(b.id).find((x) => x.id === t.id)!.pasos.length, 2);
  // También llegan como texto JSON desde la API.
  const j = B.guardarTarea({ ...t, pasos: JSON.stringify([{ encargo: 'Uno', si: 'avisos' }]) as any });
  assert.deepEqual(B.tarea(j.id)!.pasos, [{ encargo: 'Uno', si: 'avisos' }]);
  assert.throws(() => B.guardarTarea({ ...t, pasos: Array.from({ length: 9 }, (_, i) => ({ encargo: `p${i}`, si: 'siempre' })) }), /pasos/i);
});

test('rutinas con pasos: el encargo pide cerrar con la línea Estado', async () => {
  const B = await import('../src/batutas.ts');
  const e = B.encargoDePaso('Revisa n8n');
  assert.ok(e.startsWith('Revisa n8n'));
  assert.match(e, /Estado: OK/);
  assert.match(e, /Estado: FALLO/);
});

test('rutinas con pasos: al terminar cada turno se envía el paso que toca y al final se avisa si no es OK', async () => {
  const B = await import('../src/batutas.ts');
  const { tickBatutas, alTerminarRutina } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Triángulo' });
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'Revisa n8n', days: '2', time: '09:00',
    pasos: [{ encargo: 'Mira el repositorio de leads', si: 'fallo' }, { encargo: 'Celebra', si: 'ok' }, { encargo: 'Redacta el aviso sin datos personales', si: 'no_ok' }] });
  await tickBatutas(new Date(2026, 11, 8, 9, 0), async (o) => (o.rutina === t.id ? { id: 'ses-p' } : { id: 'otra' }));

  const s = { id: 'ses-p', row: { name: 'Ensayo · 8 dic', batuta_rutina: t.id } };
  let ultimo = 'Dos workflows fallan.\nEstado: FALLO';
  const enviados: string[] = [];
  const avisos: { titulo: string; cuerpo: string }[] = [];
  const deps = { texto: () => ultimo, error: () => false, enviar: async (_s: any, m: string) => { enviados.push(m); }, avisar: (titulo: string, cuerpo: string) => { avisos.push({ titulo, cuerpo }); } };

  assert.equal(alTerminarRutina(s, deps), true);
  assert.equal(enviados.length, 1);
  assert.match(enviados[0], /Mira el repositorio de leads/);
  assert.match(enviados[0], /Estado: OK/);
  assert.equal(avisos.length, 0);

  // El repositorio está bien, pero el peor estado sigue siendo FALLO: se salta «Celebra» y toca el aviso.
  ultimo = 'El repo está bien.\nEstado: OK';
  assert.equal(alTerminarRutina(s, deps), true);
  assert.equal(enviados.length, 2);
  assert.match(enviados[1], /Redacta el aviso/);

  ultimo = '**Resumen:** n8n caído desde las 3:00.\nEstado: FALLO';
  assert.equal(alTerminarRutina(s, deps), true);
  assert.equal(enviados.length, 2);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].titulo, /fallo/i);
  assert.match(avisos[0].cuerpo, /n8n caído/);

  // Ya terminó: si el usuario sigue hablando en esa sesión, la rutina no se mete.
  assert.equal(alTerminarRutina(s, deps), false);
});

test('rutinas con pasos: si acaba en OK no se avisa; sin línea de estado se deja el aviso normal', async () => {
  const B = await import('../src/batutas.ts');
  const { lanzarTarea, alTerminarRutina } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Piano' });
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Copia', encargo: 'Haz la copia', days: '1', time: '03:00' });
  const enviados: string[] = [];
  const avisos: string[] = [];
  const mk = (texto: string) => ({ texto: () => texto, error: () => false, enviar: async (_s: any, m: string) => { enviados.push(m); }, avisar: (ti: string) => { avisos.push(ti); } });

  const s1 = await lanzarTarea(t.id, async (o) => { assert.match(o.prompt!, /Estado: OK/); return { id: 'ses-ok' }; });
  assert.equal(alTerminarRutina({ id: s1.id, row: { name: 'Copia', batuta_rutina: t.id } }, mk('Copia hecha.\nEstado: OK')), true);
  assert.equal(avisos.length, 0);

  const s2 = await lanzarTarea(t.id, async () => ({ id: 'ses-nada' }));
  // No dijo cómo fue: que se ocupe el aviso normal de «ha terminado».
  assert.equal(alTerminarRutina({ id: s2.id, row: { name: 'Copia', batuta_rutina: t.id } }, mk('Copia hecha.')), false);

  const s3 = await lanzarTarea(t.id, async () => ({ id: 'ses-err' }));
  // Un error del agente corta la cadena: también lo avisa el aviso normal de fallo.
  assert.equal(alTerminarRutina({ id: s3.id, row: { name: 'Copia', batuta_rutina: t.id } }, { ...mk('x'), error: () => true }), false);
  assert.equal(alTerminarRutina({ id: s3.id, row: { name: 'Copia', batuta_rutina: t.id } }, mk('Estado: FALLO')), false);
  assert.equal(enviados.length, 0);
});

test('rutinas con pasos: una sesión que no es rutina no se toca', async () => {
  const { alTerminarRutina } = await import('../src/batutas-trabajo.ts');
  const deps = { texto: () => 'Estado: FALLO', error: () => false, enviar: async () => {}, avisar: () => { throw new Error('no debe avisar'); } };
  assert.equal(alTerminarRutina({ id: 'chat', row: { name: 'Chat', batuta_rutina: null } }, deps), false);
});
