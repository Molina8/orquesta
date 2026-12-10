import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const BASE = 'https://volley-unstirred-yoga.ngrok-free.dev';
const b64 = (b: Buffer) => b.toString('base64url');
const pkce = () => { const verifier = b64(crypto.randomBytes(32)); return { verifier, challenge: b64(crypto.createHash('sha256').update(verifier).digest()) }; };

async function nueva(o: { documentos?: Record<string, unknown>; base?: string | null; ahora?: () => number } = {}) {
  const { AutorizacionExterna } = await import('../src/oauth.ts');
  const { db } = await import('../src/db.ts');
  const avisos: any[] = [];
  const a = new AutorizacionExterna({
    db, base: () => (o.base === undefined ? BASE : o.base), avisar: (p) => avisos.push(p), ahora: o.ahora,
    buscarDocumento: async (url) => { const d = o.documentos?.[url]; if (!d) throw new Error('no existe'); return d; },
  });
  db.exec('DELETE FROM externo_clientes; DELETE FROM externo_tokens;'); // cada test empieza de cero
  return { a, avisos };
}

/** Registra un cliente por DCR, pide autorización, la aprueba y canjea el código. */
async function conectar(a: any, opts: { aprobar?: boolean } = {}) {
  const c = a.registrar({ client_name: 'Meta Muse', redirect_uris: ['https://muse.meta.com/oauth/callback'] });
  const { verifier, challenge } = pkce();
  const p = await a.iniciar({ response_type: 'code', client_id: c.client_id, redirect_uri: 'https://muse.meta.com/oauth/callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'st-1', resource: `${BASE}/mcp` });
  a.decidir(p.id, opts.aprobar !== false);
  const e = a.estado(p.id);
  return { c, p, e, verifier };
}

test('oauth: metadatos de descubrimiento según la especificación MCP', async () => {
  const { a } = await nueva();
  const r = a.metadatosRecurso();
  assert.equal(r.resource, `${BASE}/mcp`);
  assert.deepEqual(r.authorization_servers, [BASE]);
  const s = a.metadatosServidor();
  assert.equal(s.issuer, BASE);
  assert.equal(s.authorization_endpoint, `${BASE}/authorize`);
  assert.equal(s.token_endpoint, `${BASE}/token`);
  assert.equal(s.registration_endpoint, `${BASE}/register`);
  assert.deepEqual(s.code_challenge_methods_supported, ['S256']);
  assert.equal(s.client_id_metadata_document_supported, true);
  assert.deepEqual(s.token_endpoint_auth_methods_supported, ['none']);
});

test('oauth: sin dirección pública configurada no hay metadatos', async () => {
  const { a } = await nueva({ base: null });
  assert.throws(() => a.metadatosServidor(), /dirección pública/);
});

test('oauth: registro dinámico valida las direcciones de vuelta', async () => {
  const { a } = await nueva();
  const c = a.registrar({ client_name: 'Meta Muse', redirect_uris: ['https://muse.meta.com/cb'] });
  assert.match(c.client_id, /^[\w-]{20,}$/);
  assert.equal(c.token_endpoint_auth_method, 'none');
  for (const mal of [[], ['http://muse.meta.com/cb'], ['javascript:alert(1)'], ['https://muse.meta.com/cb#x'], 'https://x']) {
    assert.throws(() => a.registrar({ client_name: 'X', redirect_uris: mal as any }), /redirect_uri/, String(mal));
  }
  // Para herramientas locales de prueba (MCP Inspector) se permite localhost por http.
  assert.ok(a.registrar({ client_name: 'Inspector', redirect_uris: ['http://localhost:6274/oauth/callback'] }).client_id);
});

test('oauth: la autorización espera a que la apruebes en Orquesta y te avisa', async () => {
  const { a, avisos } = await nueva();
  const c = a.registrar({ client_name: 'Meta Muse\u0007\n<b>', redirect_uris: ['https://muse.meta.com/cb'] });
  const { challenge } = pkce();
  const p = await a.iniciar({ response_type: 'code', client_id: c.client_id, redirect_uri: 'https://muse.meta.com/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 'abc' });
  assert.match(p.codigo, /^\d{4}$/);
  assert.equal(a.estado(p.id).estado, 'esperando');
  assert.equal(avisos.length, 1);
  const lista = a.pendientes();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].host, 'muse.meta.com');
  assert.doesNotMatch(lista[0].cliente, /[\u0000-\u001f]/);
  a.decidir(p.id, true);
  const e = a.estado(p.id);
  assert.equal(e.estado, 'aprobada');
  const u = new URL(e.redirect!);
  assert.equal(u.origin + u.pathname, 'https://muse.meta.com/cb');
  assert.equal(u.searchParams.get('state'), 'abc');
  assert.equal(u.searchParams.get('iss'), BASE);
  assert.ok(u.searchParams.get('code'));
  assert.equal(a.pendientes().length, 0);
});

test('oauth: si la rechazas, vuelve con access_denied y sin código', async () => {
  const { a } = await nueva();
  const { e } = await conectar(a, { aprobar: false });
  assert.equal(e.estado, 'rechazada');
  const u = new URL(e.redirect!);
  assert.equal(u.searchParams.get('error'), 'access_denied');
  assert.equal(u.searchParams.get('code'), null);
});

test('oauth: peticiones de autorización inválidas', async () => {
  const { a } = await nueva();
  const c = a.registrar({ client_name: 'M', redirect_uris: ['https://muse.meta.com/cb'] });
  const { challenge } = pkce();
  const base = { response_type: 'code', client_id: c.client_id, redirect_uri: 'https://muse.meta.com/cb', code_challenge: challenge, code_challenge_method: 'S256' };
  await assert.rejects(a.iniciar({ ...base, client_id: 'no-existe' }), /client/);
  await assert.rejects(a.iniciar({ ...base, redirect_uri: 'https://malo.com/cb' }), /redirect_uri/);
  await assert.rejects(a.iniciar({ ...base, code_challenge: undefined }), /code_challenge/);
  await assert.rejects(a.iniciar({ ...base, code_challenge_method: 'plain' }), /S256/);
  await assert.rejects(a.iniciar({ ...base, response_type: 'token' }), /response_type/);
  await assert.rejects(a.iniciar({ ...base, resource: 'https://otro.com/mcp' }), /resource/);
});

test('oauth: como mucho 3 pendientes a la vez (nadie puede llenarte el móvil de avisos)', async () => {
  const { a, avisos } = await nueva();
  const c = a.registrar({ client_name: 'M', redirect_uris: ['https://muse.meta.com/cb'] });
  const pedir = () => a.iniciar({ response_type: 'code', client_id: c.client_id, redirect_uri: 'https://muse.meta.com/cb', code_challenge: pkce().challenge, code_challenge_method: 'S256' });
  await pedir(); await pedir(); await pedir();
  await assert.rejects(pedir(), /Demasiadas/);
  assert.equal(avisos.length, 3);
});

test('oauth: canje del código con PKCE, de un solo uso, y la clave abre la puerta', async () => {
  const { a } = await nueva();
  const { c, e, verifier } = await conectar(a);
  const code = new URL(e.redirect!).searchParams.get('code')!;
  const form = { grant_type: 'authorization_code', code, redirect_uri: 'https://muse.meta.com/oauth/callback', client_id: c.client_id, code_verifier: verifier, resource: `${BASE}/mcp` };
  // Con un PKCE que no es el suyo no vale, y ese código queda gastado.
  const otra = await conectar(a);
  const formOtra = { ...form, client_id: otra.c.client_id, code: new URL(otra.e.redirect!).searchParams.get('code')! };
  await assert.rejects(a.canjear({ ...formOtra, code_verifier: 'otro-verificador-que-no-es-el-bueno-1234567890' }), /invalid_grant/);
  await assert.rejects(a.canjear({ ...formOtra, code_verifier: otra.verifier }), /invalid_grant/);
  const t = await a.canjear(form);
  assert.equal(t.token_type, 'Bearer');
  assert.equal(t.expires_in, 3600);
  assert.ok(t.refresh_token);
  assert.equal(a.verificar(t.access_token), c.client_id);
  assert.equal(a.verificar('inventada'), null);
  // El código ya no vale (aunque el primer intento fallara por PKCE, se gasta).
  await assert.rejects(a.canjear(form), /invalid_grant/);
});

test('oauth: las claves se guardan solo como hash', async () => {
  const { a } = await nueva();
  const { c, e, verifier } = await conectar(a);
  const t = await a.canjear({ grant_type: 'authorization_code', code: new URL(e.redirect!).searchParams.get('code')!, redirect_uri: 'https://muse.meta.com/oauth/callback', client_id: c.client_id, code_verifier: verifier });
  const { db } = await import('../src/db.ts');
  const filas = JSON.stringify(db.prepare('SELECT * FROM externo_tokens').all());
  assert.ok(!filas.includes(t.access_token));
  assert.ok(!filas.includes(t.refresh_token));
});

test('oauth: renovar cambia la clave de renovación y la vieja deja de valer', async () => {
  const { a } = await nueva();
  const { c, e, verifier } = await conectar(a);
  const t = await a.canjear({ grant_type: 'authorization_code', code: new URL(e.redirect!).searchParams.get('code')!, redirect_uri: 'https://muse.meta.com/oauth/callback', client_id: c.client_id, code_verifier: verifier });
  const t2 = await a.canjear({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: c.client_id });
  assert.notEqual(t2.refresh_token, t.refresh_token);
  assert.equal(a.verificar(t2.access_token), c.client_id);
  await assert.rejects(a.canjear({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: c.client_id }), /invalid_grant/);
});

test('oauth: las claves caducan', async () => {
  let ahora = Date.now();
  const { a } = await nueva({ ahora: () => ahora });
  const { c, e, verifier } = await conectar(a);
  const t = await a.canjear({ grant_type: 'authorization_code', code: new URL(e.redirect!).searchParams.get('code')!, redirect_uri: 'https://muse.meta.com/oauth/callback', client_id: c.client_id, code_verifier: verifier });
  ahora += 3601e3;
  assert.equal(a.verificar(t.access_token), null);
});

test('oauth: revocar una conexión invalida sus claves', async () => {
  const { a } = await nueva();
  const { c, e, verifier } = await conectar(a);
  const t = await a.canjear({ grant_type: 'authorization_code', code: new URL(e.redirect!).searchParams.get('code')!, redirect_uri: 'https://muse.meta.com/oauth/callback', client_id: c.client_id, code_verifier: verifier });
  const con = a.conexiones();
  assert.equal(con.length, 1);
  assert.equal(con[0].cliente, 'Meta Muse');
  a.revocar(c.client_id);
  assert.equal(a.verificar(t.access_token), null);
  assert.equal(a.conexiones().length, 0);
});

test('oauth: si cambia la dirección pública, las claves antiguas no valen', async () => {
  let base = BASE;
  const { AutorizacionExterna } = await import('../src/oauth.ts');
  const { db } = await import('../src/db.ts');
  const a = new AutorizacionExterna({ db, base: () => base, avisar: () => {}, buscarDocumento: async () => { throw new Error('x'); } });
  const { c, e, verifier } = await conectar(a);
  const t = await a.canjear({ grant_type: 'authorization_code', code: new URL(e.redirect!).searchParams.get('code')!, redirect_uri: 'https://muse.meta.com/oauth/callback', client_id: c.client_id, code_verifier: verifier });
  base = 'https://mcp.otro-dominio.com';
  assert.equal(a.verificar(t.access_token), null);
});

test('oauth: clientes con documento de metadatos (CIMD)', async () => {
  const url = 'https://muse.meta.com/.well-known/mcp-client.json';
  const { a } = await nueva({ documentos: { [url]: { client_id: url, client_name: 'Meta Muse', redirect_uris: ['https://muse.meta.com/cb'] }, 'https://malo.com/c.json': { client_id: 'https://otro.com/c.json', client_name: 'X', redirect_uris: ['https://malo.com/cb'] } } });
  const { challenge } = pkce();
  const p = await a.iniciar({ response_type: 'code', client_id: url, redirect_uri: 'https://muse.meta.com/cb', code_challenge: challenge, code_challenge_method: 'S256' });
  assert.equal(a.pendientes()[0].cliente, 'Meta Muse');
  assert.ok(p.id);
  await assert.rejects(a.iniciar({ response_type: 'code', client_id: url, redirect_uri: 'https://otra.com/cb', code_challenge: challenge, code_challenge_method: 'S256' }), /redirect_uri/);
  // El client_id del documento tiene que coincidir exactamente con su dirección.
  await assert.rejects(a.iniciar({ response_type: 'code', client_id: 'https://malo.com/c.json', redirect_uri: 'https://malo.com/cb', code_challenge: challenge, code_challenge_method: 'S256' }), /client/);
});

test('cimd: solo direcciones públicas por https (sin colarse en tu red ni en Tailscale)', async () => {
  const { ipPublica, urlDocumentoValida } = await import('../src/oauth.ts');
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.10', '172.16.0.1', '169.254.169.254', '100.101.102.103', '0.0.0.0', '::1', 'fd7a:115c:a1e0::1', 'fe80::1', '::ffff:127.0.0.1']) assert.equal(ipPublica(ip), false, ip);
  for (const ip of ['8.8.8.8', '157.240.1.35', '2a03:2880:f10c:83:face:b00c:0:25de']) assert.equal(ipPublica(ip), true, ip);
  assert.equal(urlDocumentoValida('https://muse.meta.com/client.json'), true);
  for (const u of ['http://muse.meta.com/c.json', 'https://muse.meta.com', 'https://muse.meta.com/', 'https://user:pw@muse.meta.com/c.json', 'https://muse.meta.com:8443/c.json', 'https://127.0.0.1/c.json']) assert.equal(urlDocumentoValida(u), false, u);
});
