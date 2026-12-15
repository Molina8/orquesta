import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { Tunel, añadirServidor, claveSsh, comandoAutorizar, explicaSsh, loginRemoto, proxyHttp, proxyUpgrade, quitarServidor, servidoresVista, sshArgs, tokenDe } from '../src/servidores.ts';

const cerrar: (() => void)[] = [];
after(() => cerrar.forEach((c) => c()));
const escuchar = (s: http.Server) => new Promise<string>((ok) => s.listen(0, '127.0.0.1', () => { cerrar.push(() => s.close()); ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`); }));

/** Una Orquesta remota de mentira: login con contraseña «buena», y una API que devuelve lo que recibe. */
async function remota() {
  const s = http.createServer((req, res) => {
    if (req.url === '/login' && req.method === 'POST') {
      let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
        if (new URLSearchParams(b).get('password') === 'buena') res.writeHead(302, { Location: '/', 'Set-Cookie': 'orq=TOKEN-REMOTO; Path=/; HttpOnly' });
        else res.writeHead(302, { Location: '/login.html?e=1' });
        res.end();
      });
      return;
    }
    let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
      res.writeHead(201, { 'Content-Type': 'application/json', 'X-Remota': 'si' });
      res.end(JSON.stringify({ url: req.url, method: req.method, cookie: req.headers.cookie, body: b, host: req.headers.host }));
    });
  });
  const wss = new WebSocketServer({ noServer: true });
  s.on('upgrade', (req, sock, head) => wss.handleUpgrade(req, sock, head, (ws) => {
    ws.send(JSON.stringify({ url: req.url, cookie: req.headers.cookie }));
    ws.on('message', (m) => ws.send('eco:' + m));
  }));
  cerrar.push(() => wss.close());
  return escuchar(s);
}

test('loginRemoto entra con la contraseña y devuelve solo la credencial', async () => {
  const url = await remota();
  assert.equal(await loginRemoto(url, 'buena'), 'TOKEN-REMOTO');
  await assert.rejects(loginRemoto(url, 'mala'), /contraseña/i);
});

test('proxyHttp reenvía a la remota con su credencial, sin la cookie local', async () => {
  const destino = await remota();
  const principal = http.createServer((req, res) => proxyHttp(req, res, destino, '/srv/taren', 'TOKEN-REMOTO'));
  const base = await escuchar(principal);
  const r = await fetch(`${base}/srv/taren/api/sessions?x=1`, { method: 'POST', body: 'hola', headers: { Cookie: 'orq=LOCAL; otra=1' } });
  assert.equal(r.status, 201);
  assert.equal(r.headers.get('x-remota'), 'si');
  const j = await r.json();
  assert.equal(j.url, '/api/sessions?x=1');
  assert.equal(j.method, 'POST');
  assert.equal(j.body, 'hola');
  assert.equal(j.cookie, 'orq=TOKEN-REMOTO');
  assert.equal(j.host, new URL(destino).host);
});

test('proxyHttp responde 502 si la remota no está', async () => {
  const principal = http.createServer((req, res) => proxyHttp(req, res, 'http://127.0.0.1:1', '/srv/x', 'T'));
  const base = await escuchar(principal);
  const r = await fetch(`${base}/srv/x/api/state`);
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /no responde/);
});

test('proxyUpgrade lleva los WebSocket (chat en vivo y terminales) hasta la remota', async () => {
  const destino = await remota();
  const principal = http.createServer();
  principal.on('upgrade', (req, sock, head) => proxyUpgrade(req, sock, head, destino, '/srv/taren', 'TOKEN-REMOTO'));
  const base = await escuchar(principal);
  const ws = new WebSocket(base.replace('http', 'ws') + '/srv/taren/pty?session=abc', { headers: { Cookie: 'orq=LOCAL' } });
  const msgs: string[] = [];
  await new Promise<void>((ok, ko) => {
    ws.on('message', (m) => { msgs.push(String(m)); if (msgs.length === 1) ws.send('ping'); else { ws.close(); ok(); } });
    ws.on('error', ko);
  });
  assert.deepEqual(JSON.parse(msgs[0]), { url: '/pty?session=abc', cookie: 'orq=TOKEN-REMOTO' });
  assert.equal(msgs[1], 'eco:ping');
});

test('sshArgs: túnel sin preguntas y sin que el host cuele opciones', () => {
  const a = sshArgs('molina@taren', 40123, 18110);
  assert.deepEqual(a.slice(-2), ['--', 'molina@taren']);
  for (const o of ['-N', 'BatchMode=yes', 'ExitOnForwardFailure=yes', 'ServerAliveInterval=15']) assert.ok(a.includes(o), o);
  assert.ok(a.includes('127.0.0.1:40123:127.0.0.1:18110'));
  assert.throws(() => sshArgs('-oProxyCommand=malo', 1, 2), /host/);
  assert.throws(() => sshArgs('a b', 1, 2), /host/);
});

test('Tunel se reconecta si ssh se cae, y para del todo con stop', async () => {
  const lanzados: EventEmitter[] = [];
  const t = new Tunel('taren', 18110, {
    spawn: () => { const p = Object.assign(new EventEmitter(), { kill: () => p.emit('close', 0) }); lanzados.push(p); return p as any; },
    puerto: async () => 40000 + lanzados.length, espera: () => 5, listo: async () => {},
  });
  await t.start();
  assert.equal(lanzados.length, 1);
  assert.equal(t.url, 'http://127.0.0.1:40000');
  lanzados[0].emit('close', 255);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(lanzados.length, 2, 'vuelve a abrir el túnel');
  assert.equal(t.url, 'http://127.0.0.1:40000', 'en el mismo puerto');
  t.stop();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(lanzados.length, 2, 'tras stop no reconecta');
});

test('los servidores guardan la credencial, nunca la contraseña, y la vista no la enseña', async () => {
  const url = await remota();
  const s = await añadirServidor({ nombre: 'Taren', url, password: 'buena' });
  assert.equal(tokenDe(s.id), 'TOKEN-REMOTO');
  const cfg = JSON.stringify(JSON.parse(await (await import('node:fs')).promises.readFile(process.env.ORQ_DATA + '/config.json', 'utf8')));
  assert.ok(!cfg.includes('buena'), 'la contraseña no se guarda');
  const v = servidoresVista();
  assert.equal(v.length, 1); assert.equal(v[0].nombre, 'Taren');
  assert.ok(!JSON.stringify(v).includes('TOKEN-REMOTO'));
  await assert.rejects(añadirServidor({ nombre: 'Mal', url, password: 'mala' }), /contraseña/i);
  await assert.rejects(añadirServidor({ nombre: 'Nada' } as any), /URL o un host SSH/);
  quitarServidor(s.id);
  assert.equal(servidoresVista().length, 0);
});

test('explicaSsh: dice qué ha fallado de verdad, no siempre «la clave»', () => {
  const clave = explicaSsh('root@1.2.3.4: Permission denied (publickey,password).', 'root@1.2.3.4');
  assert.match(clave.message, /no tiene permiso/i);
  assert.match(clave.autorizar!, /^ssh root@1\.2\.3\.4 /, 'trae el comando para autorizar esta máquina');
  for (const [err, re] of [
    ['Host key verification failed.', /identidad/i],
    ['ssh: connect to host x port 22: Connection refused', /rechaza/i],
    ['ssh: connect to host x port 22: Connection timed out', /no responde/i],
    ['ssh: Could not resolve hostname x: Name or service not known', /no se encuentra/i],
    ['algo raro', /algo raro/],
  ] as const) {
    const e = explicaSsh(err, 'x');
    assert.match(e.message, re);
    assert.equal(e.autorizar, undefined, err);
  }
});

test('claveSsh: Orquesta crea su propia clave una sola vez, privada, y el túnel la usa', async () => {
  const fs = await import('node:fs');
  const a = await claveSsh(), b = await claveSsh();
  assert.equal(a.publica, b.publica);
  assert.match(a.publica, /^ssh-ed25519 [A-Za-z0-9+/=]+ orquesta$/);
  assert.equal(fs.statSync(a.ruta).mode & 0o777, 0o600);
  assert.ok(a.ruta.startsWith(process.env.ORQ_DATA!));
  const args = sshArgs('taren', 1, 2);
  assert.ok(args.includes(a.ruta));
  assert.ok(args.includes('StrictHostKeyChecking=accept-new'), 'un servidor nuevo se acepta; uno que cambia de identidad, no');
  const c = comandoAutorizar('root@taren', a.publica);
  assert.ok(c.includes(a.publica) && c.includes('authorized_keys'));
  assert.ok(!c.includes('PRIVATE'));
});

test('Tunel: si ssh se cierra antes de abrirse, avisa al momento con la causa', async () => {
  const t = new Tunel('taren', 18110, {
    spawn: () => {
      const p = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => {} });
      setTimeout(() => { p.stderr.emit('data', 'x: Permission denied (publickey).'); p.emit('close', 255); }, 5);
      return p as any;
    },
    puerto: async () => 40000, espera: () => 1e6, listo: () => new Promise(() => {}),
  });
  await assert.rejects(t.start(), (e: any) => /no tiene permiso/i.test(e.message) && !!e.autorizar);
  t.stop();
});

test('Tunel: sin ssh instalado da un error, no tumba el servidor', async () => {
  const t = new Tunel('taren', 18110, {
    spawn: () => { const p = Object.assign(new EventEmitter(), { kill: () => {} }); setTimeout(() => p.emit('error', new Error('spawn ssh ENOENT')), 5); return p as any; },
    puerto: async () => 40000, espera: () => 1e6, listo: () => new Promise(() => {}),
  });
  await assert.rejects(t.start(), /ENOENT/);
  t.stop();
});
