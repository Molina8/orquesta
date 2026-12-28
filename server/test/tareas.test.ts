import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tareasFondo, rutaSalida, salidaTarea, limpiarSalida } from '../src/tareas.ts';

test('tareasFondo: deja de cada tarea lo que sirve para enseñarla, y descarta lo que no es una tarea', () => {
  assert.deepEqual(tareasFondo(undefined), []);
  assert.deepEqual(tareasFondo('nada'), []);
  assert.deepEqual(tareasFondo([
    { id: 'b1', type: 'shell', status: 'running', description: 'Servidor de desarrollo', command: 'npm run dev' },
    { id: 'a2', type: 'subagent', status: 'running', description: 'Revisar tests', agent_type: 'Explore' },
    { id: 'm3', type: 'MCP task', status: 'running', description: '', server: 'orquesta', tool: 'crear_sesion' },
    { type: 'shell' },
    null,
  ]), [
    { id: 'b1', tipo: 'shell', estado: 'running', descripcion: 'Servidor de desarrollo', comando: 'npm run dev' },
    { id: 'a2', tipo: 'subagent', estado: 'running', descripcion: 'Revisar tests', agente: 'Explore' },
    { id: 'm3', tipo: 'MCP task', estado: 'running', descripcion: '', herramienta: 'orquesta · crear_sesion' },
  ]);
});

test('rutaSalida: encuentra en el historial dónde escribe su salida cada comando en segundo plano', () => {
  const t = [
    JSON.stringify({ toolUseResult: { backgroundTaskId: 'b1', backgroundOutputPath: '/tmp/claude-1000/p/s/tasks/b1.output' } }),
    JSON.stringify({ message: { content: [{ type: 'tool_result', content: 'Command running in background with ID: b2. Output is being written to: /tmp/claude-1000/p/s/tasks/b2.output. You will be notified' }] } }),
  ].join('\n');
  assert.equal(rutaSalida(t, 'b1'), '/tmp/claude-1000/p/s/tasks/b1.output');
  assert.equal(rutaSalida(t, 'b2'), '/tmp/claude-1000/p/s/tasks/b2.output');
  assert.equal(rutaSalida(t, 'b3'), null);
  // Un id con caracteres raros no se cuela en la búsqueda.
  assert.equal(rutaSalida(t, 'b.'), null);
});

test('salidaTarea: lee el final de la salida, y solo de un fichero de tareas de Claude Code', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-prueba-'));
  const tareas = path.join(dir, 'tasks'); fs.mkdirSync(tareas);
  const salida = path.join(tareas, 'b1.output');
  fs.writeFileSync(salida, 'x'.repeat(20000) + '\nlisto en http://127.0.0.1:5173\n');
  const historial = path.join(dir, 'h.jsonl');
  fs.writeFileSync(historial, JSON.stringify({ toolUseResult: { backgroundTaskId: 'b1', backgroundOutputPath: salida } }) + '\n'
    + JSON.stringify({ toolUseResult: { backgroundTaskId: 'mala', backgroundOutputPath: '/etc/passwd' } }) + '\n');
  try {
    const r = await salidaTarea(historial, 'b1', 1000);
    assert.equal(r.ruta, salida);
    assert.ok(r.texto.endsWith('listo en http://127.0.0.1:5173\n'));
    assert.ok(r.texto.length <= 1000);
    assert.equal(r.recortada, true);
    assert.deepEqual(await salidaTarea(historial, 'mala'), { ruta: null, texto: '', recortada: false, desde: null, ultima: '' });
    assert.deepEqual(await salidaTarea(historial, 'nohay'), { ruta: null, texto: '', recortada: false, desde: null, ultima: '' });
    assert.deepEqual(await salidaTarea(null, 'b1'), { ruta: null, texto: '', recortada: false, desde: null, ultima: '' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('salidaTarea: dice desde cuándo corre y qué es lo último que ha escrito', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-prueba-'));
  const tareas = path.join(dir, 'tasks'); fs.mkdirSync(tareas);
  const salida = path.join(tareas, 'b1.output'), historial = path.join(dir, 'h.jsonl');
  fs.writeFileSync(salida, '');
  fs.writeFileSync(historial, [
    JSON.stringify({ type: 'user', message: { content: 'la b1 de antes' }, timestamp: '2026-12-28T18:00:00.000Z' }),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: `Command running in background with ID: b1. Output is being written to: ${salida}. You will be notified` }] }, toolUseResult: { stdout: '', backgroundTaskId: 'b1' }, timestamp: '2026-12-28T19:00:00.000Z' }),
    JSON.stringify({ type: 'user', message: { content: [] }, toolUseResult: { isAsync: true, status: 'async_launched', agentId: 'a7', outputFile: '/no/es/tuyo.output' }, timestamp: '2026-12-28T19:05:00.000Z' }),
  ].join('\n') + '\n');
  try {
    assert.deepEqual(await salidaTarea(historial, 'b1'), { ruta: salida, texto: '', recortada: false, desde: Date.parse('2026-12-28T19:00:00Z'), ultima: '' });
    fs.writeFileSync(salida, 'uno\n\u001b[32m✔ dos\u001b[0m\n\n');
    const r = await salidaTarea(historial, 'b1');
    assert.equal(r.texto, 'uno\n✔ dos\n\n'); assert.equal(r.ultima, '✔ dos');
    // De un subagente se sabe cuándo empezó, aunque su salida no se enseñe.
    assert.deepEqual(await salidaTarea(historial, 'a7'), { ruta: null, texto: '', recortada: false, desde: Date.parse('2026-12-28T19:05:00Z'), ultima: '' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('limpiarSalida: sin colores, y de una barra de progreso solo queda cómo va', () => {
  assert.equal(limpiarSalida('\u001b[1;31mmal\u001b[0m\r\n10 %\r50 %\r90 %\nfin'), 'mal\n90 %\nfin');
  assert.equal(limpiarSalida('10 %\r'), '10 %');
  assert.equal(limpiarSalida('\u001b]0;título\u0007hola'), 'hola');
});
