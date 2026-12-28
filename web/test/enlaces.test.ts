import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinoEnlace, detalleTarea, etiquetaTarea, lleva } from '../src/util.ts';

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

test('detalleTarea: lo último que ha escrito o, si no hay nada, qué es', () => {
  const r = { ruta: '/t/b1.output', texto: '', recortada: false };
  assert.equal(detalleTarea('Comando', null), 'Comando');
  assert.equal(detalleTarea('Comando', { ...r, ultima: '12 de 40 pruebas' }), '12 de 40 pruebas');
  assert.equal(detalleTarea('Comando', { ...r, ultima: '' }), 'Comando · aún no ha escrito nada');
  assert.equal(detalleTarea('Subagente', { ...r, ruta: null }), 'Subagente');
});

test('lleva: cuánto lleva en marcha, sin segundos que bailen', () => {
  assert.deepEqual([0, 40e3, 60e3, 12 * 60e3 + 59e3, 3600e3, 65 * 60e3].map(lleva), ['1 s', '40 s', '1 min', '12 min', '1 h', '1 h 5 min']);
});
