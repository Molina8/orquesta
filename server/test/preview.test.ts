import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { AUTH_TOKEN } from '../src/config.ts';
import { crearPreview, inyectarSelector } from '../src/preview.ts';

const TAG = '<script src="/__orquesta/selector.js"></script>';

test('inyecta el selector de elementos en el <head>, una sola vez', () => {
  assert.equal(inyectarSelector('<html><head><title>x</title></head><body></body></html>'), `<html><head>${TAG}<title>x</title></head><body></body></html>`);
  assert.equal(inyectarSelector('<!doctype html><HEAD lang="es"><body>hola'), `<!doctype html><HEAD lang="es">${TAG}<body>hola`);
  assert.equal(inyectarSelector('<p>sin head</p>'), `${TAG}<p>sin head</p>`);
  const una = inyectarSelector('<head></head>');
  assert.equal(inyectarSelector(una), una);
});

async function escuchar(s: http.Server) { await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); return (s.address() as AddressInfo).port; }

test('el puente sirve la página del proyecto con el selector dentro, y lo demás tal cual', async () => {
  let vioEncoding: string | undefined = 'sin mirar';
  const app = http.createServer((req, res) => {
    vioEncoding = req.headers['accept-encoding'];
    if (req.url === '/app.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end('console.log(1)'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': '45' });
    res.end('<html><head></head><body>Hola</body></html>\n\n');
  });
  const appPort = await escuchar(app);
  const puente = crearPreview();
  const port = await escuchar(puente);
  const pedir = (ruta: string) => fetch(`http://127.0.0.1:${port}${ruta}`, { headers: { Authorization: `Bearer ${AUTH_TOKEN}`, Cookie: `orqp=${appPort}`, 'Accept-Encoding': 'gzip' } });
  try {
    const html = await pedir('/');
    assert.equal(vioEncoding, undefined, 'a la app se le pide sin comprimir para poder inyectar');
    const body = await html.text();
    assert.ok(body.includes(TAG), body);
    assert.ok(body.includes('Hola'));
    assert.equal(Number(html.headers.get('content-length')), Buffer.byteLength(body));
    assert.equal(await (await pedir('/app.js')).text(), 'console.log(1)');
    const js = await pedir('/__orquesta/selector.js');
    assert.match(js.headers.get('content-type') || '', /javascript/);
    assert.match(await js.text(), /postMessage/);
  } finally { app.close(); puente.close(); }
});

test('si la app responde comprimida igualmente, se pasa sin tocar', async () => {
  const gz = zlib.gzipSync('<html><head></head></html>');
  const app = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' }); res.end(gz); });
  const appPort = await escuchar(app);
  const puente = crearPreview();
  const port = await escuchar(puente);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { headers: { Authorization: `Bearer ${AUTH_TOKEN}`, Cookie: `orqp=${appPort}` } });
    assert.equal(await r.text(), '<html><head></head></html>'); // fetch la descomprime: llegó intacta
  } finally { app.close(); puente.close(); }
});

test('una app nativa entra con su token y sigue con un pase propio, que nunca llega a la página y muere al revocarla', async () => {
  const D = await import('../src/dispositivos.ts');
  const { id, token } = D.crearDispositivo('Mac');
  let visto: http.IncomingHttpHeaders = {};
  const app = http.createServer((req, res) => { visto = req.headers; res.end('hola'); });
  const appPort = await escuchar(app);
  const puente = crearPreview();
  const base = `http://127.0.0.1:${await escuchar(puente)}`;
  try {
    assert.equal((await fetch(`${base}/__orquesta/puerto/${appPort}`, { redirect: 'manual' })).status, 401);
    assert.equal((await fetch(`${base}/__orquesta/puerto/${appPort}`, { redirect: 'manual', headers: { Authorization: 'Bearer orq_000000000000_x' } })).status, 401);
    const r = await fetch(`${base}/__orquesta/puerto/${appPort}`, { redirect: 'manual', headers: { Authorization: `Bearer ${token}` } });
    assert.equal(r.status, 302);
    const galletas = r.headers.getSetCookie();
    assert.ok(galletas.every((c) => /HttpOnly/.test(c)), String(galletas));
    assert.ok(!galletas.join().includes(token), 'el token no viaja en la cookie');
    const cookie = galletas.map((c) => c.split(';')[0]).join('; ');
    // Lo demás de la página (imágenes, scripts) llega sin la cabecera: basta el pase.
    assert.equal(await (await fetch(base, { headers: { Cookie: cookie + '; suya=1' } })).text(), 'hola');
    assert.equal(visto.cookie, 'suya=1');
    // Al redirigir, el visor puede repetir la cabecera: tampoco debe llegar.
    await fetch(base, { headers: { Cookie: cookie, Authorization: `Bearer ${token}` } });
    assert.equal(visto.authorization, undefined);
    await fetch(base, { headers: { Cookie: cookie, Authorization: 'Bearer de-la-app' } });
    assert.equal(visto.authorization, 'Bearer de-la-app', 'la de la propia página sí');
    D.revocarDispositivo(id);
    assert.equal((await fetch(base, { headers: { Cookie: cookie } })).status, 401);
  } finally { app.close(); puente.close(); }
});

test('el selector de elementos también habla con la app nativa, y sin ella no hace nada fuera del visor', async () => {
  const { SELECTOR_JS } = await import('../src/selector.ts');
  const vm = await import('node:vm');
  const montar = (webkit?: object) => {
    const oyentes: Record<string, ((e: any) => void)[]> = {};
    const el = { nodeType: 1, id: 'comprar', tagName: 'BUTTON', classList: [], outerHTML: '<button id="comprar">Comprar</button>' };
    const w: any = { webkit, CSS: { escape: (s: string) => s }, location: { pathname: '/tienda', search: '' }, document: { querySelectorAll: () => [el], documentElement: { style: {} } }, addEventListener: (t: string, f: any) => { (oyentes[t] ||= []).push(f); } };
    w.window = w; w.parent = w;
    vm.runInNewContext(SELECTOR_JS, w);
    return { w, el, disparar: (t: string, e: object) => oyentes[t]?.forEach((f) => f({ preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...e })) };
  };
  assert.equal(montar().w.__orqElegir, undefined);
  const dicho: any[] = [];
  const { w, el, disparar } = montar({ messageHandlers: { orquesta: { postMessage: (m: any) => dicho.push(m) } } });
  disparar('click', { target: el });
  assert.equal(dicho.filter((m) => m.orq === 'picked').length, 0, 'apagado no elige');
  w.__orqElegir(true);
  disparar('click', { target: el });
  assert.deepEqual({ ...dicho.at(-1) }, { orq: 'picked', selector: '#comprar', html: '<button id="comprar">Comprar</button>', path: '/tienda' });
  w.__orqElegir(true);
  disparar('keydown', { key: 'Escape' });
  assert.equal(dicho.at(-1).orq, 'pick-off');
});
