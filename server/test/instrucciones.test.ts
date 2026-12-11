import { test } from 'node:test';
import assert from 'node:assert/strict';

const textos = { convenciones: 'CONVENCIONES', reparto: 'REPARTO', directora: 'DIRECTORA' };

test('instrucciones: una sesión raíz normal sabe que puede repartir si el encargo crece', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  const t = componerInstrucciones({ role: null, padre: null, rama: null }, textos);
  assert.ok(t.includes('CONVENCIONES'));
  assert.ok(t.includes('REPARTO'));
  assert.ok(!t.includes('DIRECTORA'));
});

test('instrucciones: una directora explícita (recetas) recibe el papel completo y no el de reparto', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  const t = componerInstrucciones({ role: 'directora', padre: null, rama: null }, textos);
  assert.ok(t.includes('DIRECTORA'));
  assert.ok(!t.includes('REPARTO'));
});

test('instrucciones: una hija no reparte; sabe quién la creó', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  const t = componerInstrucciones({ role: null, padre: 'Web nueva', rama: null }, textos);
  assert.ok(!t.includes('REPARTO'));
  assert.ok(!t.includes('DIRECTORA'));
  assert.match(t, /Eres una sesión hija/);
  assert.ok(t.includes('«Web nueva»'));
});

test('instrucciones: el reparto que viene en el repositorio pide encargo grande y divisible', async () => {
  const { leerTextos } = await import('../src/instrucciones.ts');
  const r = leerTextos().reparto;
  assert.match(r, /crear_sesion/);
  assert.match(r, /hazlo tú/i);
});

test('instrucciones: una sesión con rama propia trabaja con pull request y no fusiona sin la validación del usuario', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  const rama = { branch: 'orquesta/arreglo-ab12', base: 'main', root: '/p', dir: '/r/p-ab12' };
  const t = componerInstrucciones({ role: null, padre: null, rama }, textos);
  assert.match(t, /pull request/i);
  assert.match(t, /gh pr create/);
  assert.match(t, /--label/, 'la PR lleva la etiqueta de versión');
  assert.match(t, /sin versión/);
  assert.match(t, /no (la )?fusiones/i);
  assert.match(t, /valid/i);
});

test('instrucciones: las convenciones del repositorio dicen que nada llega a la rama principal sin validación', async () => {
  const { leerTextos } = await import('../src/instrucciones.ts');
  const c = leerTextos().convenciones;
  assert.match(c, /pull request/i);
  assert.match(c, /valid/i);
});

test('instrucciones: el chat de una batuta no recibe el «por defecto, hazlo tú» del reparto: delega el código', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  const t = componerInstrucciones({ role: null, padre: null, rama: null, batuta: 'DELEGA', delega: true }, textos);
  assert.ok(!t.includes('REPARTO'));
  assert.ok(t.includes('DELEGA'));
  assert.ok(t.includes('CONVENCIONES'));
});
