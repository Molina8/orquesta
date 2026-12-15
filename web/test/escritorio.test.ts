import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseVistaPrevia } from '../src/servidor.ts';

(globalThis as any).window ??= {}; // native.ts lo mira al cargarse
const { irAInicio, servidoresApp } = await import('../src/native.ts');

test('la vista previa va por el puerto que toca según por dónde se entra', () => {
  const d = { publicPort: 8451, localPort: 18111, mainLocal: 18110 };
  assert.equal(baseVistaPrevia({ protocol: 'https:', hostname: 'mini.red.ts.net', port: '8450' }, d), 'https://mini.red.ts.net:8451');
  assert.equal(baseVistaPrevia({ protocol: 'http:', hostname: '127.0.0.1', port: '18110' }, d), 'http://127.0.0.1:18111');
  // Por el túnel SSH de la app de escritorio: el puerto siguiente al de entrada.
  assert.equal(baseVistaPrevia({ protocol: 'http:', hostname: '127.0.0.1', port: '28112' }, d), 'http://127.0.0.1:28113');
});

test('los servidores de la app de escritorio: su lista, y nada en el navegador o en una app antigua', async () => {
  const g = globalThis as any;
  delete g.window.__TAURI_INTERNALS__;
  assert.equal(await servidoresApp(), null);
  const pedido: any[] = [];
  g.window.__TAURI_INTERNALS__ = { invoke: async (c: string, a: any) => { pedido.push([c, a]); return c === 'mis_servidores' ? [{ id: 'a', nombre: 'A', actual: true }] : null; } };
  assert.deepEqual(await servidoresApp(), [{ id: 'a', nombre: 'A', actual: true }]);
  await irAInicio({ entrar: 'a' });
  assert.deepEqual(pedido.at(-1), ['ir_a_inicio', { entrar: 'a' }]);
  g.window.__TAURI_INTERNALS__ = { invoke: async () => { throw new Error('no existe'); } };
  assert.equal(await servidoresApp(), null);
});
