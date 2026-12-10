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
