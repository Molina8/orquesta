import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cuentaSesion, lineaSesion, usoPorCuenta } from '../src/util.ts';
import type { Session } from '../src/store.ts';

const ses = (o: Partial<Session>): Session => ({
  id: 'x', projectId: null, parentId: null, name: 'n', cwd: '/', status: 'idle', alive: true, createdAt: 0, lastActivity: null, seenAt: null,
  stoppedAt: null, mode: null, model: null, bgTasks: 0, sort: 0, statusline: {}, pending: [], ...o,
} as Session);

test('cuentaSesion: qué agente y con qué cuenta trabaja cada sesión', () => {
  assert.deepEqual(cuentaSesion(ses({})), { agente: 'claude', nombre: 'Claude', cuenta: 'Tu suscripción', clave: 'claude' });
  assert.deepEqual(cuentaSesion(ses({ agent: 'claude', provider: 'openrouter' })), { agente: 'claude', nombre: 'Claude', cuenta: 'OpenRouter', clave: 'openrouter' });
  assert.deepEqual(cuentaSesion(ses({ agent: 'antigravity' })), { agente: 'antigravity', nombre: 'Antigravity', cuenta: 'Cuenta de Google', clave: 'antigravity' });
  assert.deepEqual(cuentaSesion(ses({ agent: 'codex' })), { agente: 'codex', nombre: 'Codex', cuenta: 'Cuenta de ChatGPT', clave: 'codex' });
  assert.deepEqual(cuentaSesion(ses({ agent: 'opencode', provider: 'xai' })), { agente: 'opencode', nombre: 'OpenCode', cuenta: 'xAI', clave: 'xai' });
});

test('lineaSesion: el modelo y, si hace falta, la cuenta; nunca la rama principal', () => {
  assert.equal(lineaSesion(ses({ model: 'opus', statusline: { model: 'Opus 5.5' }, branch: 'master' })), 'Opus 5.5');
  assert.equal(lineaSesion(ses({ agent: 'antigravity', model: 'gemini-4-hydrogen', branch: 'main' })), 'Gemini 4');
  assert.equal(lineaSesion(ses({ agent: 'claude', provider: 'openrouter', model: 'claude-sonnet-5-5' })), 'Sonnet 5.5 · OpenRouter');
  assert.equal(lineaSesion(ses({ model: 'haiku', statusline: { model: 'Haiku 5.5' }, rama: { branch: 'orq/arreglo', base: 'main' }, branch: 'orq/arreglo' })), 'Haiku 5.5 · orq/arreglo');
  assert.equal(lineaSesion(ses({ agent: 'codex' })), 'Codex');
});

test('usoPorCuenta: Claude con sus ventanas; el resto dice qué se sabe de su cuota', () => {
  const now = Date.now();
  const l = usoPorCuenta([
    ses({ id: 'a', statusline: { rate5h: 40, rate7d: 10, reset5h: now + 3600e3, reset7d: now + 864e5, at: now } }),
    ses({ id: 'b', agent: 'antigravity' }), ses({ id: 'c', agent: 'antigravity', status: 'ended' }),
    ses({ id: 'd', agent: 'opencode', provider: 'openrouter' }),
  ], { claude: { h5: 40, d7: 10, r5: now + 3600e3, r7: now + 864e5, at: now } });
  assert.deepEqual(l.map((c) => [c.clave, c.sesiones, c.tipo]), [['claude', 1, 'ventanas'], ['antigravity', 1, 'sin-datos'], ['openrouter', 1, 'pago-por-uso']]);
  assert.equal(l[0].uso?.h5, 40);
  assert.equal(usoPorCuenta([])[0].clave, 'claude', 'Claude aparece siempre');
});

test('modelName: los GPT se escriben como OpenAI (GPT-6 Codex), no «Gpt 6»', async () => {
  const { modelName } = await import('../src/util.ts');
  assert.equal(modelName('gpt-6-codex'), 'GPT-6 Codex');
  assert.equal(modelName('gpt-6'), 'GPT-6');
  assert.equal(modelName('claude-opus-5-5'), 'Opus 5.5');
});

test('puntoEstado: amarillo trabajando, azul si espera respuesta, verde si terminó sin leer', async () => {
  const { puntoEstado } = await import('../src/util.ts');
  assert.equal(puntoEstado('working'), 'trabaja');
  assert.equal(puntoEstado('starting'), 'trabaja');
  assert.equal(puntoEstado('needs'), 'pregunta');
  assert.equal(puntoEstado('done'), 'listo');
  assert.equal(puntoEstado('fail'), 'falla');
  assert.equal(puntoEstado('queued'), 'cola');
  assert.equal(puntoEstado(''), null);
  assert.equal(puntoEstado('ended'), null);
});
