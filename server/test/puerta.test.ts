import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const TOKEN = 'clave-buena-de-prueba';
const servidores: http.Server[] = [];
after(() => servidores.forEach((s) => s.close()));

async function abrir(limite = 20) {
  const { manejadorPuerta } = await import('../src/puerta.ts');
  const creadas: any[] = [];
  const deps = {
    proyectos: () => [{ id: 'p1', name: 'Sella', path: '/home/u/sella' }],
    permitidos: () => ['p1'],
    sesiones: () => [],
    crear: async (o: any) => { creadas.push(o); return { id: 'id-' + creadas.length, nombre: o.name, estado: 'starting' }; },
    enviar: async () => {},
  };
  const srv = http.createServer(manejadorPuerta({ deps, verificarToken: (t) => t === TOKEN, limitePorHora: limite }));
  servidores.push(srv);
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const pedir = async (ruta: string, o: { method?: string; token?: string | null; body?: unknown; raw?: string } = {}) => {
    const r = await fetch(url + ruta, {
      method: o.method || 'POST',
      headers: { 'Content-Type': 'application/json', ...(o.token === null ? {} : { Authorization: `Bearer ${o.token ?? TOKEN}` }) },
      body: (o.method || 'POST') === 'POST' ? (o.raw ?? JSON.stringify(o.body ?? {})) : undefined,
    });
    const t = await r.text();
    let j: any = null; try { j = JSON.parse(t); } catch { /* no es JSON */ }
    return { status: r.status, json: j, headers: r.headers };
  };
  const rpc = (method: string, params: unknown = {}, id = 1) => pedir('/mcp', { body: { jsonrpc: '2.0', id, method, params } });
  return { pedir, rpc, creadas };
}

test('puerta: solo existe POST /mcp, sin datos en la URL', async () => {
  const { pedir } = await abrir();
  assert.equal((await pedir('/')).status, 404);
  assert.equal((await pedir('/api/sessions')).status, 404);
  assert.equal((await pedir('/mcp?tarea=algo')).status, 400);
  assert.equal((await pedir('/mcp', { method: 'GET' })).status, 405);
});

test('puerta: sin clave o con una mala, 401 y no se hace nada', async () => {
  const { pedir, creadas } = await abrir();
  const sin = await pedir('/mcp', { token: null, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'proponer_tarea', arguments: { proyecto: 'Sella', tarea: 'x' } } } });
  assert.equal(sin.status, 401);
  assert.match(sin.headers.get('www-authenticate') || '', /^Bearer/);
  assert.equal((await pedir('/mcp', { token: 'mala', body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status, 401);
  assert.equal(creadas.length, 0);
});

test('puerta: rechaza cuerpos enormes', async () => {
  const { pedir } = await abrir();
  assert.equal((await pedir('/mcp', { raw: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { x: 'a'.repeat(100_000) } }) })).status, 413);
});

test('puerta: con clave habla MCP (initialize, tools/list, tools/call)', async () => {
  const { rpc, pedir, creadas } = await abrir();
  const ini = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'muse' } });
  assert.equal(ini.json.result.serverInfo.name, 'orquesta');
  assert.equal(ini.json.result.protocolVersion, '2025-06-18');
  assert.equal((await pedir('/mcp', { body: { jsonrpc: '2.0', method: 'notifications/initialized' } })).status, 202);
  const tools = await rpc('tools/list');
  assert.equal(tools.json.result.tools.length, 6);
  const r = await rpc('tools/call', { name: 'proponer_tarea', arguments: { proyecto: 'Sella', tarea: 'Modo oscuro', modo: 'auto' } });
  assert.equal(r.json.result.isError, undefined);
  assert.notEqual(creadas[0].mode, 'auto');
  const mal = await rpc('tools/call', { name: 'proponer_tarea', arguments: { proyecto: 'Banco', tarea: 'x' } });
  assert.equal(mal.json.result.isError, true);
  assert.equal((await rpc('nada/raro')).json.error.code, -32601);
  assert.equal((await pedir('/mcp', { raw: '{no es json' })).status, 400);
});

test('puerta: límite de encargos por hora', async () => {
  const { rpc, creadas } = await abrir(2);
  const pedir = () => rpc('tools/call', { name: 'proponer_tarea', arguments: { proyecto: 'Sella', tarea: 'x' } });
  await pedir(); await pedir();
  const tercera = await pedir();
  assert.equal(tercera.json.result.isError, true);
  assert.match(tercera.json.result.content[0].text, /por hora/);
  assert.equal(creadas.length, 2);
});

test('puerta: no escribe en los registros nada de lo que llega', async () => {
  const { rpc, pedir } = await abrir();
  const vistos: string[] = [];
  const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(orig) as (keyof typeof orig)[]) console[k] = (...a: unknown[]) => { vistos.push(a.map(String).join(' ')); };
  try {
    await rpc('tools/call', { name: 'proponer_tarea', arguments: { proyecto: 'Sella', tarea: 'SECRETO-TAREA' } });
    await rpc('tools/call', { name: 'proponer_tarea', arguments: { proyecto: 'SECRETO-PROYECTO', tarea: 'x' } });
    await pedir('/mcp', { raw: '{"SECRETO-ROTO"' });
    await pedir('/mcp', { token: 'SECRETO-CLAVE', body: {} });
  } finally { Object.assign(console, orig); }
  assert.ok(!vistos.some((v) => v.includes('SECRETO')), vistos.join('\n'));
});

// ---------- con el inicio de sesión OAuth ----------

const PUBLICA = 'https://volley-unstirred-yoga.ngrok-free.dev';
async function abrirConOAuth() {
  const { manejadorPuerta } = await import('../src/puerta.ts');
  const { AutorizacionExterna } = await import('../src/oauth.ts');
  const { db } = await import('../src/db.ts');
  const oauth = new AutorizacionExterna({ db, base: () => PUBLICA, avisar: () => {}, buscarDocumento: async () => { throw new Error('x'); } });
  db.exec('DELETE FROM externo_clientes; DELETE FROM externo_tokens;');
  const creadas: any[] = [];
  const deps = {
    proyectos: () => [{ id: 'p1', name: 'Sella', path: '/home/u/sella' }], permitidos: () => ['p1'], sesiones: () => [],
    crear: async (o: any) => { creadas.push(o); return { id: 'id-1', nombre: o.name, estado: 'starting' }; }, enviar: async () => {},
  };
  const srv = http.createServer(manejadorPuerta({ deps, oauth }));
  servidores.push(srv);
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, oauth, creadas };
}

test('puerta + OAuth: recorrido completo como lo haría Meta Muse', async () => {
  const crypto = await import('node:crypto');
  const { url, oauth, creadas } = await abrirConOAuth();

  // 1. Sin clave: 401 que dice dónde están los metadatos.
  const r401 = await fetch(`${url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
  assert.equal(r401.status, 401);
  assert.equal(r401.headers.get('www-authenticate'), `Bearer resource_metadata="${PUBLICA}/.well-known/oauth-protected-resource"`);

  // 2. Descubrimiento.
  for (const ruta of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const m = await (await fetch(url + ruta)).json();
    assert.equal(m.resource, `${PUBLICA}/mcp`);
  }
  for (const ruta of ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']) {
    const s = await (await fetch(url + ruta)).json();
    assert.equal(s.token_endpoint, `${PUBLICA}/token`);
  }

  // 3. Registro dinámico.
  const reg = await fetch(`${url}/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Meta Muse', redirect_uris: ['https://muse.meta.com/cb'] }) });
  assert.equal(reg.status, 201);
  const { client_id } = await reg.json();

  // 4. La página de /authorize enseña el código y no pide contraseña.
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: 'https://muse.meta.com/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', resource: `${PUBLICA}/mcp` });
  const pag = await fetch(`${url}/authorize?${q}`);
  assert.equal(pag.status, 200);
  assert.match(pag.headers.get('content-type') || '', /text\/html/);
  assert.match(pag.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  const html = await pag.text();
  const p = oauth.pendientes()[0];
  assert.ok(html.includes(p.codigo));
  assert.doesNotMatch(html, /type="password"/);
  const idPend = html.match(/data-id="([\w-]+)"/)![1];
  // El script de la página lee el id del elemento que lo lleva (no de <main>).
  assert.match(html, /querySelector\('\[data-id\]'\)\.dataset\.id/);
  assert.equal(idPend, p.id);

  // 5. Mientras no apruebes, espera. Aprobada (desde la app), devuelve a dónde volver.
  const estado = async () => (await fetch(`${url}/authorize/estado`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: idPend }) })).json();
  assert.equal((await estado()).estado, 'esperando');
  oauth.decidir(p.id, true);
  const e = await estado();
  const code = new URL(e.redirect).searchParams.get('code')!;

  // 6. Canje en /token (formulario).
  const tok = await fetch(`${url}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: 'https://muse.meta.com/cb', client_id, code_verifier: verifier, resource: `${PUBLICA}/mcp` }) });
  assert.equal(tok.status, 200);
  assert.equal(tok.headers.get('cache-control'), 'no-store');
  const t = await tok.json();
  const mal = await fetch(`${url}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: 'https://muse.meta.com/cb', client_id, code_verifier: verifier }) });
  assert.equal(mal.status, 400);
  assert.equal((await mal.json()).error, 'invalid_grant');

  // 7. Con la clave, MCP.
  const call = await fetch(`${url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.access_token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'proponer_tarea', arguments: { proyecto: 'Sella', tarea: 'Modo oscuro' } } }) });
  assert.equal(call.status, 200);
  assert.notEqual(creadas[0].mode, 'auto');

  // 8. Revocada desde la app, deja de valer.
  oauth.revocar(client_id);
  const tras = await fetch(`${url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t.access_token}` }, body: '{"jsonrpc":"2.0","id":3,"method":"tools/list"}' });
  assert.equal(tras.status, 401);
});

test('puerta + OAuth: errores de /authorize se enseñan en una página, sin volver a ningún sitio', async () => {
  const { url } = await abrirConOAuth();
  const r = await fetch(`${url}/authorize?response_type=code&client_id=inventado&redirect_uri=https%3A%2F%2Fmalo.com%2Fcb&code_challenge=x&code_challenge_method=S256`, { redirect: 'manual' });
  assert.equal(r.status, 400);
  assert.equal(r.headers.get('location'), null);
  assert.match(await r.text(), /client_id/);
  // Solo /authorize admite parámetros en la URL.
  assert.equal((await fetch(`${url}/token?code=x`, { method: 'POST' })).status, 400);
  assert.equal((await fetch(`${url}/.well-known/oauth-authorization-server?x=1`)).status, 400);
});

test('puerta: cada asistente ve y usa solo sus proyectos', async () => {
  const { manejadorPuerta } = await import('../src/puerta.ts');
  const creadas: any[] = [];
  const deps = {
    proyectos: () => [{ id: 'p1', name: 'Sella', path: '/home/u/sella' }, { id: 'p2', name: 'Banco', path: '/home/u/banco' }],
    permitidos: (c?: string) => (c === 'muse' ? ['p1'] : c === 'instinct' ? ['p2'] : []),
    sesiones: () => [],
    crear: async (o: any) => { creadas.push(o); return { id: 'x', nombre: o.name, estado: 'starting' }; },
    enviar: async () => {},
  };
  const claves: Record<string, string> = { 'clave-muse': 'muse', 'clave-instinct': 'instinct' };
  const srv = http.createServer(manejadorPuerta({ deps, verificarToken: (t) => claves[t] || null }));
  servidores.push(srv);
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/mcp`;
  const llamar = async (token: string, name: string, args: unknown = {}) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    return (await r.json()).result;
  };
  assert.equal((await llamar('clave-muse', 'proyectos')).content[0].text, '["Sella"]');
  assert.equal((await llamar('clave-instinct', 'proyectos')).content[0].text, '["Banco"]');
  const r = await llamar('clave-instinct', 'proponer_tarea', { proyecto: 'Sella', tarea: 'x' });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /no está permitido/);
  assert.equal(creadas.length, 0);
});

test('puerta: cada asistente solo ve y escribe en sus encargos, aunque compartan proyecto', async () => {
  const { manejadorPuerta } = await import('../src/puerta.ts');
  const ses: any[] = [];
  const recibidos: string[] = [];
  let n = 0;
  const deps = {
    proyectos: () => [{ id: 'p1', name: 'Sella', path: '/home/u/sella' }],
    permitidos: () => ['p1'],
    sesiones: () => ses.map((s) => ({ ...s, ultimoTexto: () => 'texto de ' + s.cliente, pendientes: () => [], fallo: () => null })),
    crear: async (o: any) => { const s = { id: `enc${++n}-0000`, nombre: o.name, estado: 'working', origin: o.origin, cliente: o.originClient, proyecto: o.projectId }; ses.push(s); return s; },
    enviar: async (id: string) => { recibidos.push(id); },
  };
  const claves: Record<string, string> = { 'clave-muse': 'muse', 'clave-instinct': 'instinct' };
  const srv = http.createServer(manejadorPuerta({ deps, verificarToken: (t) => claves[t] || null }));
  servidores.push(srv);
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/mcp`;
  const llamar = async (token: string, name: string, args: unknown = {}) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    return (await r.json()).result;
  };
  const deMuse = JSON.parse((await llamar('clave-muse', 'proponer_tarea', { proyecto: 'Sella', tarea: 'x' })).content[0].text).id;
  const deInstinct = JSON.parse((await llamar('clave-instinct', 'proponer_tarea', { proyecto: 'Sella', tarea: 'y' })).content[0].text).id;
  assert.deepEqual(JSON.parse((await llamar('clave-muse', 'mis_encargos')).content[0].text).map((x: any) => x.id), [deMuse]);
  assert.deepEqual(JSON.parse((await llamar('clave-instinct', 'mis_encargos')).content[0].text).map((x: any) => x.id), [deInstinct]);
  for (const h of ['estado', 'resultado']) assert.equal((await llamar('clave-muse', h, { id: deInstinct })).isError, true);
  assert.equal((await llamar('clave-muse', 'enviar', { id: deInstinct, mensaje: 'hola' })).isError, true);
  assert.deepEqual(recibidos, []);
  assert.match((await llamar('clave-instinct', 'resultado', { id: deInstinct })).content[0].text, /texto de instinct/);
});
