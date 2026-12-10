import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tareasFondo, rutaSalida, salidaTarea } from '../src/tareas.ts';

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
    assert.deepEqual(await salidaTarea(historial, 'mala'), { ruta: null, texto: '', recortada: false });
    assert.deepEqual(await salidaTarea(historial, 'nohay'), { ruta: null, texto: '', recortada: false });
    assert.deepEqual(await salidaTarea(null, 'b1'), { ruta: null, texto: '', recortada: false });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
