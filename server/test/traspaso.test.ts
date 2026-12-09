import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Item } from '../src/transcript.ts';

const it = (kind: Item['kind'], o: Partial<Item> = {}, n = 0): Item => ({ id: `${kind}${n}-${Math.random()}`, ts: n, kind, ...o });
const ctx = { de: 'Claude (Opus 5.5)', a: 'Antigravity', proyecto: 'tienda-web', cwd: '/home/u/tienda', rama: 'orq/carrito', cambios: ' M src/carrito.ts\n?? src/nuevo.ts' };

test('relevo: encargo inicial, conversación, herramientas resumidas y cambios de git', async () => {
  const { relevo, MARCA_RELEVO } = await import('../src/traspaso.ts');
  const items = [
    it('user', { text: 'Rediseña el carrito para móvil' }, 1),
    it('assistant', { text: 'Voy a mirar el componente del carrito.' }, 2),
    it('tool', { name: 'Bash', input: { command: 'npm test -- carrito' }, output: 'x'.repeat(50_000) }, 3),
    it('tool', { name: 'Edit', input: { file_path: '/home/u/tienda/src/carrito.ts' } }, 4),
    it('event', { event: 'local' }, 5),
    it('assistant', { text: 'He cambiado el diseño; faltan los tests.' }, 6),
  ];
  const r = relevo(items, ctx, 100_000);
  assert.ok(r.texto.startsWith(MARCA_RELEVO));
  for (const t of ['Claude (Opus 5.5)', 'tienda-web', '/home/u/tienda', 'orq/carrito', 'Rediseña el carrito para móvil',
    'Voy a mirar el componente', 'npm test -- carrito', 'src/carrito.ts', 'faltan los tests', '?? src/nuevo.ts']) assert.ok(r.texto.includes(t), t);
  assert.ok(!r.texto.includes('x'.repeat(100)), 'la salida de las herramientas no se pasa');
  assert.equal(r.recortado, false);
  assert.equal(r.incluidos, r.total);
  assert.ok(r.tokens > 0 && r.tokens < 2000);
});

test('relevo: si no cabe, conserva el encargo y lo más reciente, y dice cuánto se omitió', async () => {
  const { relevo, estimarTokens } = await import('../src/traspaso.ts');
  const items = [it('user', { text: 'OBJETIVO: migrar la base de datos' }, 0)];
  for (let i = 1; i <= 200; i++) items.push(it(i % 2 ? 'assistant' : 'user', { text: `mensaje ${i} ` + 'palabra '.repeat(200) }, i));
  const r = relevo(items, ctx, 8000);
  assert.ok(r.tokens <= 8000, `cabe en el presupuesto (${r.tokens})`);
  assert.equal(r.recortado, true);
  assert.ok(r.texto.includes('OBJETIVO: migrar la base de datos'));
  assert.ok(r.texto.includes('mensaje 200 '), 'el último mensaje va');
  assert.ok(!r.texto.includes('mensaje 1 '), 'los antiguos se omiten');
  assert.match(r.texto, /Se omiten \d+ mensajes anteriores/);
  assert.ok(r.incluidos < r.total);
  assert.equal(estimarTokens('a'.repeat(350)), 100);
});

test('relevo limpio: solo el encargo y los cambios, sin conversación', async () => {
  const { relevo } = await import('../src/traspaso.ts');
  const r = relevo([it('user', { text: 'Encargo' }, 1), it('assistant', { text: 'Respuesta larga' }, 2)], ctx, 100_000, 'limpio');
  assert.ok(r.texto.includes('Encargo'));
  assert.ok(!r.texto.includes('Respuesta larga'));
});

test('ventanas: se aprenden de lo que dice cada agente y se guardan', async () => {
  const { ventanaDe, apuntarVentana, VENTANA_DESCONOCIDA } = await import('../src/traspaso.ts');
  assert.deepEqual(ventanaDe('codex', 'gpt-x'), { tokens: VENTANA_DESCONOCIDA, segura: false });
  apuntarVentana('codex', 'gpt-x', 400_000);
  assert.deepEqual(ventanaDe('codex', 'gpt-x'), { tokens: 400_000, segura: true });
  assert.deepEqual(ventanaDe('codex', null), { tokens: 400_000, segura: false }, 'sin modelo: la del agente, como estimación');
});

test('valoración: cabe, justo o no cabe frente a la ventana de destino', async () => {
  const { valorar } = await import('../src/traspaso.ts');
  assert.equal(valorar(10_000, 200_000), 'cabe');
  assert.equal(valorar(120_000, 200_000), 'justo');
  assert.equal(valorar(190_000, 200_000), 'no-cabe');
});

test('modelos vistos: se apuntan por agente sin repetir y se recuerdan', async () => {
  const { apuntarModelos, modelosVistos } = await import('../src/traspaso.ts');
  assert.deepEqual(modelosVistos('codex'), []);
  apuntarModelos('codex', [{ id: 'gpt-6', label: 'GPT-6' }, { id: 'gpt-6-mini', label: 'GPT-6 mini' }]);
  apuntarModelos('codex', [{ id: 'gpt-6', label: 'GPT-6' }]);
  assert.deepEqual(modelosVistos('codex').map((m) => m.id), ['gpt-6', 'gpt-6-mini']);
});
