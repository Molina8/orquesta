import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { arrancarMotor, type Motor } from './motor.ts';
import { Intentos } from '../src/intentos.ts';
import { proxyHttp } from '../src/servidores.ts';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// ---------- límite de intentos (el mismo para la contraseña y para el token de cada dispositivo) ----------
test('intentos: al 5.º fallo hay que esperar, cada vez más, y se olvida al acertar o a los 15 minutos', () => {
  let ahora = 1_000_000;
  const i = new Intentos(() => ahora);
  for (let n = 0; n < 4; n++) i.fallo();
  assert.equal(i.espera(), 0, 'cuatro fallos: aún se puede');
  i.fallo();
  assert.equal(i.espera(), 30e3);
  ahora += 30e3;
  assert.equal(i.espera(), 0);
  i.fallo();
  assert.equal(i.espera(), 60e3, 'el siguiente, el doble');
  for (let n = 0; n < 12; n++) i.fallo();
  assert.equal(i.espera(), 15 * 60e3, 'con tope de 15 minutos');
  i.bien();
  assert.equal(i.espera(), 0);
  for (let n = 0; n < 5; n++) i.fallo();
  ahora += 15 * 60e3 + 1;
  assert.equal(i.espera(), 0);
});

// ---------- token por dispositivo ----------
test('dispositivos: en la base solo está el hash, y el token vale hasta que se revoca', async () => {
  const D = await import('../src/dispositivos.ts');
  const { db } = await import('../src/db.ts');
  const { id, token } = D.crearDispositivo('  iPhone\nde prueba  ');
  assert.ok(token.length >= 40, 'largo');
  const fila = db.prepare('SELECT * FROM dispositivos WHERE id = ?').get(id) as Record<string, unknown>;
  assert.equal(fila.nombre, 'iPhone de prueba');
  const secreto = token.split('_').at(-1)!;
  for (const v of Object.values(fila)) assert.ok(!String(v).includes(secreto), 'el token no se guarda');
  assert.deepEqual(D.verificarToken(token), { ok: true, dispositivo: id });
  assert.deepEqual(D.verificarToken(token + 'x'), { ok: false, espera: 0 });
  assert.deepEqual(D.verificarToken(''), { ok: false, espera: 0 });
  assert.deepEqual(D.verificarToken('orq_nada'), { ok: false, espera: 0 });
  const lista = D.listarDispositivos(id);
  const yo = lista.find((x) => x.id === id)!;
  assert.equal(yo.actual, true);
  assert.ok(yo.ultimoUso && yo.ultimoUso >= yo.creado);
  assert.ok(!('hash' in yo), 'el hash no sale en la lista');
  assert.equal(D.revocarDispositivo(id), true);
  assert.equal(D.revocarDispositivo(id), false);
  assert.deepEqual(D.verificarToken(token), { ok: false, espera: 0 });
});

test('dispositivos: probar tokens de uno lo frena a él, no a los demás', async () => {
  const D = await import('../src/dispositivos.ts');
  const a = D.crearDispositivo('A'), b = D.crearDispositivo('B');
  const malo = a.token.slice(0, -4) + (a.token.endsWith('0000') ? '1111' : '0000');
  for (let n = 0; n < 4; n++) assert.deepEqual(D.verificarToken(malo), { ok: false, espera: 0 });
  const quinto = D.verificarToken(malo);
  assert.ok(!quinto.ok && quinto.espera > 0);
  const bueno = D.verificarToken(a.token);
  assert.ok(!bueno.ok && bueno.espera > 0, 'mientras dura la espera tampoco se comprueba el bueno: si no, no sería un límite');
  assert.equal(D.verificarToken(b.token).ok, true);
});

// ---------- con el motor de verdad ----------
let m: Motor;
before(async () => { m = await arrancarMotor(); });
after(async () => { await m?.parar(); });

const entrar = (password: unknown, nombre = 'Prueba', cab: Record<string, string> = {}) =>
  fetch(`${m.url}/api/dispositivos`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...cab }, body: JSON.stringify({ password, nombre }) });
const con = (token: string) => ({ Authorization: `Bearer ${token}` });
/** Abre un WebSocket y devuelve el código HTTP si lo rechazan, o el primer mensaje. */
const abrir = (ruta: string, headers: Record<string, string>) => new Promise<{ ws?: WebSocket; codigo?: number; primero?: any }>((ok, ko) => {
  const ws = new WebSocket(m.ws + ruta, { headers });
  ws.on('unexpected-response', (_q, r) => { r.resume(); ok({ codigo: r.statusCode }); });
  ws.once('message', (d) => ok({ ws, primero: JSON.parse(String(d)) }));
  ws.on('error', ko);
});

test('GET /api/version: sin entrar solo dice el contrato; dentro, también la versión', async () => {
  const fuera = await fetch(`${m.url}/api/version`);
  assert.equal(fuera.status, 200);
  assert.deepEqual(await fuera.json(), { contrato: 1 });
  const { token } = await (await entrar(m.clave)).json();
  const dentro = await (await fetch(`${m.url}/api/version`, { headers: con(token) })).json();
  assert.equal(dentro.contrato, 1);
  assert.equal(dentro.version, JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', 'package.json'), 'utf8')).version);
});

test('token: se entra con la contraseña y vale para la API y los WebSocket; al revocarlo, se corta todo', async () => {
  const r = await entrar(m.clave, 'iPhone');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('set-cookie'), null, 'las apps no llevan cookie');
  const { id, token, contrato } = await r.json();
  assert.equal(contrato, 1);

  assert.equal((await fetch(`${m.url}/api/state`)).status, 401);
  assert.equal((await fetch(`${m.url}/api/state`, { headers: con('orq_mal_mal') })).status, 401);
  assert.equal((await fetch(`${m.url}/api/state`, { headers: con(token) })).status, 200);
  assert.equal((await fetch(`${m.url}/api/state?token=${token}`)).status, 401, 'nunca en la dirección');

  assert.equal((await abrir('/ws', {})).codigo, 401);
  assert.equal((await abrir('/ws', con('orq_mal_mal'))).codigo, 401);
  assert.equal((await abrir('/pty', con('orq_mal_mal'))).codigo, 401);
  const { ws, primero } = await abrir('/ws', con(token));
  assert.equal(primero.t, 'state');

  const otro = await (await entrar(m.clave, 'Mac')).json();
  const { dispositivos } = await (await fetch(`${m.url}/api/dispositivos`, { headers: con(otro.token) })).json();
  const yo = dispositivos.find((d: any) => d.id === id);
  assert.equal(yo.nombre, 'iPhone'); assert.equal(yo.actual, false); assert.equal(yo.conectado, true);
  assert.equal(dispositivos.find((d: any) => d.id === otro.id).actual, true);

  const cerrado = new Promise<void>((ok) => ws!.once('close', () => ok()));
  assert.equal((await fetch(`${m.url}/api/dispositivos/${id}`, { method: 'DELETE', headers: con(otro.token) })).status, 200);
  await cerrado; // la conexión que ya tenía abierta también se corta
  assert.equal((await fetch(`${m.url}/api/state`, { headers: con(token) })).status, 401);
  assert.equal((await abrir('/ws', con(token))).codigo, 401);

  const base = new DatabaseSync(path.join(m.datos, 'orquesta.db'), { readOnly: true });
  assert.ok(!JSON.stringify(base.prepare('SELECT * FROM dispositivos').all()).includes(otro.token.split('_').at(-1)));
  base.close();
});

test('un token no puede crear ni listar dispositivos sin permiso, ni otra web pedir uno', async () => {
  assert.equal((await fetch(`${m.url}/api/dispositivos`)).status, 401);
  assert.equal((await entrar(m.clave, 'x', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal((await fetch(`${m.url}/api/dispositivos/abc`, { method: 'DELETE' })).status, 401);
});

test('el login de la web sigue igual: contraseña → cookie, para la API y el WebSocket', async () => {
  const r = await fetch(`${m.url}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: m.clave }) });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/');
  const cookie = r.headers.get('set-cookie')!.split(';')[0];
  assert.match(cookie, /^orq=[0-9a-f]{64}$/);
  assert.equal((await fetch(`${m.url}/api/state`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${m.url}/api/state`, { headers: { Cookie: cookie.slice(0, -1) + 'x' } })).status, 401);
  assert.equal((await abrir('/ws', { Cookie: `otra=1; ${cookie}` })).primero.t, 'state');
});

// El último: deja el motor en espera.
test('contraseña mala: el mismo límite para el login y para los dispositivos, y no echa a quien ya está dentro', async () => {
  const { token } = await (await entrar(m.clave, 'Dentro')).json();
  for (const mala of ['no', '', null]) {
    const r = await entrar(mala);
    assert.equal(r.status, 401);
    assert.match((await r.json()).error, /contraseña/i);
  }
  for (let n = 0; n < 2; n++) await fetch(`${m.url}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: 'mala' }) });
  const r = await entrar(m.clave);
  assert.equal(r.status, 429, 'ni con la buena, hasta que pase la espera');
  assert.ok(Number(r.headers.get('retry-after')) > 0);
  const web = await fetch(`${m.url}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: m.clave }) });
  assert.match(web.headers.get('location')!, /e=2/);
  assert.equal((await fetch(`${m.url}/api/state`, { headers: con(token) })).status, 200);
});

test('el token del dispositivo no sale hacia otro servidor al reenviar por /srv', async () => {
  let visto: http.IncomingHttpHeaders = {};
  const remota = http.createServer((q, r) => { visto = q.headers; r.end('{}'); }).listen(0, '127.0.0.1');
  await new Promise((r) => remota.once('listening', r));
  const destino = `http://127.0.0.1:${(remota.address() as AddressInfo).port}`;
  const local = http.createServer((q, r) => proxyHttp(q, r, destino, '/srv/x', 'TOKEN-REMOTO')).listen(0, '127.0.0.1');
  await new Promise((r) => local.once('listening', r));
  await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/srv/x/api/state`, { headers: con('orq_mio_secreto') });
  assert.equal(visto.cookie, 'orq=TOKEN-REMOTO');
  assert.equal(visto.authorization, undefined);
  remota.close(); local.close();
});
