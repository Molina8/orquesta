import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinoEnlace, etiquetaTarea } from '../src/util.ts';

test('destinoEnlace: lo de internet sale al navegador; una web local del servidor, a la vista previa', () => {
  assert.deepEqual(destinoEnlace('https://github.com/x/y/pull/3'), { tipo: 'fuera', url: 'https://github.com/x/y/pull/3' });
  assert.deepEqual(destinoEnlace('mailto:a@b.c'), { tipo: 'fuera', url: 'mailto:a@b.c' });
  assert.deepEqual(destinoEnlace('http://127.0.0.1:5173/'), { tipo: 'vista', puerto: 5173 });
  assert.deepEqual(destinoEnlace('http://localhost:3000/admin'), { tipo: 'vista', puerto: 3000 });
  assert.deepEqual(destinoEnlace('http://0.0.0.0:8080'), { tipo: 'vista', puerto: 8080 });
  assert.deepEqual(destinoEnlace('http://localhost/'), { tipo: 'fuera', url: 'http://localhost/' });
  // Lo que no es una web no se abre.
  assert.equal(destinoEnlace('javascript:alert(1)'), null);
  assert.equal(destinoEnlace('file:///etc/passwd'), null);
  assert.equal(destinoEnlace('#arriba'), null);
  assert.equal(destinoEnlace('no es un enlace'), null);
});

test('etiquetaTarea: qué es cada tarea en segundo plano, dicho en llano', () => {
  assert.deepEqual(etiquetaTarea({ id: 'b1', tipo: 'shell', estado: 'running', descripcion: 'Servidor de desarrollo', comando: 'npm run dev' }),
    { titulo: 'Servidor de desarrollo', clase: 'Comando', detalle: 'npm run dev' });
  assert.deepEqual(etiquetaTarea({ id: 'b2', tipo: 'shell', estado: 'running', descripcion: '', comando: 'npm test' }),
    { titulo: 'npm test', clase: 'Comando', detalle: '' });
  assert.deepEqual(etiquetaTarea({ id: 'a1', tipo: 'subagent', estado: 'running', descripcion: 'Revisar tests', agente: 'Explore' }),
    { titulo: 'Revisar tests', clase: 'Subagente · Explore', detalle: '' });
  assert.deepEqual(etiquetaTarea({ id: 'm1', tipo: 'MCP task', estado: 'running', descripcion: '', herramienta: 'orquesta · crear_sesion' }),
    { titulo: 'orquesta · crear_sesion', clase: 'Herramienta', detalle: '' });
  assert.deepEqual(etiquetaTarea({ id: 'x', tipo: 'rarísima', estado: '', descripcion: '' }), { titulo: 'Tarea x', clase: 'rarísima', detalle: '' });
});
