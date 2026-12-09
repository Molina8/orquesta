import { test } from 'node:test';
import assert from 'node:assert/strict';

test('recetas: guardan el agente y la cuenta, y opcionesDeSesion los pasa a la sesión', async () => {
  const { saveRecipe, recipe, opcionesDeSesion } = await import('../src/rutinas.ts');
  const r = saveRecipe({ name: 'Resumen diario', prompt: 'Resume los commits de ayer', agent: 'antigravity', provider: null, model: 'gemini-4-pro' });
  const g = recipe(r.id)!;
  assert.equal(g.agent, 'antigravity');
  assert.equal(g.model, 'gemini-4-pro');
  const o = opcionesDeSesion(g, 'p1', true);
  assert.equal(o.agent, 'antigravity');
  assert.equal(o.model, 'gemini-4-pro');
  assert.equal(o.projectId, 'p1');
  assert.match(o.name, /^Resumen diario · /);
});

test('recetas: sin agente siguen siendo de Claude', async () => {
  const { saveRecipe, recipe, opcionesDeSesion } = await import('../src/rutinas.ts');
  const r = saveRecipe({ name: 'Vieja', prompt: 'Algo', model: 'opus' });
  const o = opcionesDeSesion(recipe(r.id)!, 'p1', false);
  assert.equal(o.agent, undefined);
  assert.equal(o.name, 'Vieja');
});
