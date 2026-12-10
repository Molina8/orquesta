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
