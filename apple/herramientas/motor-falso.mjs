#!/usr/bin/env node
// Un motor de mentira para ver las apps con datos inventados, sin tocar ningún Orquesta de verdad. Contraseña: «demo».
//   (una vez) cd server && npm ci --ignore-scripts
//   node apple/herramientas/motor-falso.mjs [puerto]      → http://127.0.0.1:18990
// Los datos son los ejemplos de api/contrato con las horas puestas al día, y vuelven a empezar cada vez que alguien entra.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const RAIZ = path.resolve(import.meta.dirname, '../..');
const { WebSocketServer } = createRequire(path.join(RAIZ, 'server/package.json'))('ws');
const PUERTO = Number(process.argv[2] || 18990);
const ANTES = 1766000000000; // el «ahora» de los ejemplos
const alDia = (v, d) => typeof v === 'number' && v > 1.7e12 && v < 1.8e12 ? v + d : Array.isArray(v) ? v.map((x) => alDia(x, d)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, alDia(x, d)])) : v;
const leer = (f) => alDia(JSON.parse(fs.readFileSync(path.join(RAIZ, 'api/contrato', f), 'utf8')), Date.now() - ANTES);
const n = (i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');

const CHARLAS = {
  [n(2)]: ['Quiero buscar discos por género y por década. Repártelo si hace falta.', 'Lo divido en dos: el índice de búsqueda y los filtros de la lista. Así queda el reparto:\n\n| Parte | Quién | Estado |\n|---|---|---|\n| Índice por género y década | «Índice de búsqueda» | Terminado |\n| Filtros en el móvil | «Filtros en el móvil» | En marcha |\n\nLa consulta ya funciona así:\n\n```ts\nconst discos = buscar({ genero: \'jazz\', decada: 1960 });\n```\n\n- [x] Índice con **género** y **década**\n- [ ] Filtros que no tapen la lista en pantallas pequeñas\n- [ ] Probar con el catálogo entero'],
  [n(5)]: ['Que cada receta se pueda guardar en PDF.', 'Hay dos formas de hacerlo y cambian cómo queda impreso, así que prefiero que elijas.'],
  [n(7)]: ['El mapa tiene que funcionar en el monte, sin cobertura.', 'He mirado cómo se cargan ahora las teselas. Te propongo un plan antes de tocar nada.'],
  [n(10)]: ['¿Cómo va la semana?', 'Tranquila. He repasado las incidencias de la tienda:\n\n1. **Dos cerradas**: el error al pagar con cupón y las portadas borrosas.\n2. **Una nueva**: el buscador no encuentra acentos. Le he abierto una sesión.\n\n**Resumen:** no hay nada urgente. Queda pendiente que me des permiso para cerrar la incidencia repetida.'],
};
let S; // el estado de la demostración
function empezar() {
  const e = leer('ws/state.json'), items = {};
  e.sessions = leer('ws/sessions.json').list;
  // Lo que ha encargado un bot desde su chat, para ver su panel.
  for (const [i, name, status, activity, hace] of [[31, 'Buscar también con acentos', 'working', 'Ejecutando las pruebas', 40e3], [32, 'Portadas borrosas', 'idle', null, 9 * 60e3], [33, 'Error al pagar con cupón', 'idle', null, 3 * 36e5]])
    e.sessions.push({ ...structuredClone(e.sessions.find((x) => x.id === n(3))), id: n(i), parentId: n(10), name, status, activity, alive: true, pending: [], queue: [], lastActivity: Date.now() - hace, createdAt: Date.now() - 864e5 / 2, stoppedAt: i === 32 ? Date.now() - hace : null, seenAt: i === 33 ? Date.now() : 1 });
 e.projects = leer('ws/projects.json').list;
  items[n(1)] = leer('ws/snapshot.json').items;
  for (const s of e.sessions) items[s.id] ??= (CHARLAS[s.id] || ['Sigue con «' + s.name + '».', 'De acuerdo. Lo miro y te cuento.']).map((text, i) => ({ id: s.id + '-' + i, ts: (s.lastActivity || Date.now()) - 60000 + i * 20000, kind: i ? 'assistant' : 'user', text, ...(i ? {} : { images: [] }) }));
  S = { estado: e, items, bots: leer('batutas.json'), dispositivos: [], cuenta: 0 };
}
empezar();

const conexiones = new Set();
const difundir = (o) => { const t = JSON.stringify(o); for (const c of conexiones) c.send(t); };
const sesiones = () => difundir({ t: 'sessions', list: S.estado.sessions });
const poner = (id, ...items) => { S.items[id].push(...items); difundir({ t: 'items', id, items }); };
const item = (kind, o) => ({ id: 'd' + ++S.cuenta, ts: Date.now(), kind, ...o });
/** El agente «contesta»: lo escribe poco a poco, como de verdad. */
function contestar(s, texto) {
  const estado = S;
  Object.assign(s, { status: 'working', alive: true, activity: 'Pensando', lastActivity: Date.now() }); sesiones();
  const palabras = texto.split(' '); let i = 0;
  const reloj = setInterval(() => {
    if (S !== estado || s.status !== 'working') return clearInterval(reloj);
    i += 3;
    if (i < palabras.length) return difundir({ t: 'borrador', id: s.id, text: palabras.slice(0, i).join(' ') });
    clearInterval(reloj);
    poner(s.id, item('assistant', { text: texto })); difundir({ t: 'borrador', id: s.id, text: null });
    Object.assign(s, { status: 'idle', activity: null, lastActivity: Date.now() }); sesiones();
  }, 150);
}

const subidos = new Map(); // lo que se adjunta, en memoria: ruta → bytes
const enlace = (p) => '/api/file?p=' + encodeURIComponent(p);

const ACCIONES = {
  send(s, b) {
    if (s.status === 'working' && b.how === 'cola') { s.queue.push({ id: 'q' + ++S.cuenta, text: [b.text, ...(b.attachments || []).map((a) => `[Imagen adjunta: ${a}]`)].filter(Boolean).join('\n') }); return sesiones(); }
    s.status = 'idle'; poner(s.id, item('user', { text: b.text, images: (b.attachments || []).map(enlace) }));
    contestar(s, 'Esto es una **demostración**: no hay ningún agente detrás, pero así se vería su respuesta mientras la escribe.');
  },
  decide(s, b) {
    s.pending = s.pending.filter((p) => p.reqId !== b.reqId);
    for (const i of S.items[s.id]) if (i.kind === 'tool' && !i.done) { Object.assign(i, { done: true, error: b.behavior === 'deny', output: '2 pruebas pasadas' }); difundir({ t: 'items', id: s.id, items: [i] }); }
    contestar(s, b.behavior === 'deny' ? 'De acuerdo, no lo hago.' : 'Gracias, sigo con ello.'); },
  queue(s, b) { const q = s.queue.find((x) => x.id === b.id); s.queue = s.queue.filter((x) => x !== q); if (b.action === 'now' && q) return ACCIONES.send(s, { text: q.text }); sesiones(); },
  rename(s, b) { s.name = b.name; sesiones(); }, pin(s, b) { s.pinned = b.pinned; sesiones(); }, mode(s, b) { s.mode = b.mode; if (s.acp) s.acp.mode = b.mode; sesiones(); },
  model(s, b) { if (b.model) { s.model = b.model; if (s.acp) s.acp.model = b.model; if (s.statusline) s.statusline.model = null; } if (b.effort) s.effort = b.effort; sesiones(); },
  stop(s) { s.status = 'idle'; poner(s.id, item('event', { event: 'interrupted' })); sesiones(); },
  kill(s) { Object.assign(s, { status: 'ended', alive: false }); sesiones(); }, resume(s) { Object.assign(s, { status: 'idle', alive: true }); sesiones(); },
  start(s) { const q = s.queue.shift(); if (q) ACCIONES.send(s, { text: q.text }); },
  archive(s) { S.estado.sessions = S.estado.sessions.filter((x) => x !== s); sesiones(); }, descongelar(s) { s.congelada = null; sesiones(); },
};

// ---------- los paneles de la derecha ----------
const CAMBIOS = { 'src/carrito/guardar.ts': ['M', 9, 3], 'src/carrito/Carrito.tsx': ['M', 4, 1], 'test/carrito.test.ts': ['?', 12, 0] };
const DIFF = `diff --git a/x b/x
--- a/x
+++ b/x
@@ -12,9 +12,15 @@ export function guardar(carrito: Carrito) {
   const clave = 'carrito:' + carrito.cliente;
-  localStorage.setItem(clave, JSON.stringify(carrito));
-  return true;
+  try {
+    localStorage.setItem(clave, JSON.stringify({ ...carrito, guardado: Date.now() }));
+    return true;
+  } catch (e) {
+    // Sin sitio o en privado: se queda en memoria hasta que cierre la pestaña, y se lo decimos a quien compra con un aviso discreto.
+    enMemoria.set(clave, carrito);
+    return false;
+  }
 }
 
 export function recuperar(cliente: string): Carrito | null {
@@ -40,3 +46,2 @@ export function vaciar(cliente: string) {
   localStorage.removeItem('carrito:' + cliente);
-  console.log('vacío');
 }
`;
const FICHEROS = {
  'README.md': '# Tienda de discos\n\nVende vinilos de segunda mano.\n\n- `npm run dev` arranca la tienda\n- `npm test` pasa las pruebas\n', 'package.json': '{\n  "name": "tienda",\n  "private": true\n}\n', '.env.example': 'CLAVE=\n',
  'src/carrito/guardar.ts': "export function guardar(carrito: Carrito) {\n  const clave = 'carrito:' + carrito.cliente;\n  localStorage.setItem(clave, JSON.stringify(carrito));\n  return true;\n}\n", 'src/carrito/Carrito.tsx': 'export const Carrito = () => null;\n', 'src/index.ts': "import './carrito/guardar';\n",
};
const carpeta = (dir) => {
  const v = new Map();
  for (const [f, t] of Object.entries(FICHEROS)) if (!dir || f.startsWith(dir + '/')) { const [name, ...mas] = f.slice(dir ? dir.length + 1 : 0).split('/'), rel = dir ? dir + '/' + name : name; v.set(name, { name, rel, dir: mas.length > 0, size: mas.length ? 0 : t.length, mtime: Date.now() }); }
  return [...v.values()].sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
};
function paneles(ruta, q) {
  const s = S.estado.sessions.find((x) => x.id === q.get('session'));
  if (ruta === '/api/git') return { repo: true, branch: s?.rama?.branch || 'main', files: Object.entries(CAMBIOS).map(([path, [status, add, del]]) => ({ path, status, add, del })) };
  if (ruta === '/api/diff') return { diff: DIFF };
  if (ruta === '/api/tree') return carpeta(q.get('dir') || '');
  if (ruta === '/api/text') { const t = FICHEROS[q.get('rel')]; return { text: t ?? null, reason: t == null ? 'No existe' : null, size: t?.length ?? 0 }; }
  if (ruta === '/api/ports') return { ports: [{ port: 5173, proc: 'node', cwd: s?.cwd || '/home/ana/tienda', sessions: S.estado.sessions.map((x) => x.id) }, { port: 5432, proc: 'postgres', cwd: '/', sessions: [] }], publicPort: PUERTO + 1, localPort: PUERTO + 1, mainLocal: PUERTO };
}
/** Una terminal que repite lo que escribes. */
function terminal(c, url) {
  const aviso = () => `\x1b[90m${url.searchParams.get('cols')}×${url.searchParams.get('rows')}\x1b[0m`;
  c.send(`\x1b[1;32mana@taller\x1b[0m:\x1b[1;34m~/tienda\x1b[0m$ npm test   ${aviso()}\r\n\r\n \x1b[32m✓\x1b[0m guarda el carrito\r\n \x1b[32m✓\x1b[0m lo recupera al volver\r\n \x1b[31m✗\x1b[0m avisa si no hay sitio\r\n\r\n\x1b[1;32mana@taller\x1b[0m:\x1b[1;34m~/tienda\x1b[0m$ `);
  c.on('message', (d) => { const t = String(d); if (t[0] !== '\0') c.send(t.replaceAll('\r', '\r\n$ ')); });
}
/** El puente de la vista previa: la primera vez, con el token; después, con su cookie. */
const SELECTOR_JS = new Function('return ' + fs.readFileSync(path.join(RAIZ, 'server/src/selector.ts'), 'utf8').match(/SELECTOR_JS = (`(?:[^`\\]|\\[^])*`)/)[1])(); // sin pasar por TypeScript
http.createServer((req, res) => {
  const puerta = req.url.startsWith('/__orquesta/puerto/');
  if (puerta ? !quien(req) : !/orqv=demo/.test(req.headers.cookie || '')) { res.writeHead(401); return res.end('Entra primero en Orquesta'); }
  if (puerta) { res.writeHead(302, { location: '/', 'set-cookie': 'orqv=demo; Path=/; HttpOnly' }); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><script>${SELECTOR_JS}</script><title>Tienda</title><body style="font:16px system-ui;margin:40px;background:#fffaf0;color:#222"><h1>Vinilos de segunda mano</h1><p>Hoy, tres novedades de jazz.</p><button id="comprar" style="font-size:18px;padding:14px 22px" onclick="document.title='comprado'">Comprar</button>`);
}).listen(PUERTO + 1, '127.0.0.1');

const quien = (req) => S.dispositivos.find((d) => req.headers.authorization === 'Bearer ' + d.token);
const servidor = http.createServer(async (req, res) => {
  const responder = (codigo, o) => { res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
  try {
    const trozos = []; for await (const t of req) trozos.push(t);
    const crudo = Buffer.concat(trozos), url = new URL(req.url, 'http://x'), ruta = url.pathname, b = crudo.length && ruta !== '/api/upload' ? JSON.parse(crudo) : {}, m = req.method, yo = quien(req);
    if (ruta === '/api/dispositivos' && m === 'POST') {
      if (b.password !== 'demo') return responder(401, { error: 'Contraseña incorrecta' });
      empezar();
      const d = { ...leer('dispositivos-crear.json'), id: 'demo' + Date.now().toString(16) }; d.token = `orq_${d.id}_demo`;
      S.dispositivos.push({ id: d.id, nombre: String(b.nombre || 'App'), token: d.token, creado: Date.now(), ultimoUso: Date.now() });
      return responder(200, d);
    }
    if (ruta === '/api/version') return responder(200, leer(yo ? 'version.json' : 'version-sin-entrar.json'));
    if (!yo) return responder(401, { error: 'No autorizado' });
    if (ruta === '/api/dispositivos') return responder(200, { dispositivos: S.dispositivos.map(({ token, ...d }) => ({ ...d, actual: d.id === yo.id, conectado: true })) });
    if (ruta.startsWith('/api/dispositivos/') && m === 'DELETE') { const id = ruta.split('/')[3]; S.dispositivos = S.dispositivos.filter((d) => d.id !== id); for (const c of conexiones) if (c.dispositivo === id) c.close(); return responder(200, { ok: true }); }
    if (ruta === '/api/batutas') return responder(200, S.bots);
    if (ruta === '/api/models') return responder(200, leer('modelos.json'));
    if (ruta === '/api/upload' && m === 'POST') { const p = `/demo/${++S.cuenta}-${url.searchParams.get('name')}`; subidos.set(p, crudo); return responder(200, { path: p, url: enlace(p) }); }
    if (ruta === '/api/file') { const d = subidos.get(url.searchParams.get('p')); if (!d) return responder(404, { error: 'No encontrado' }); res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(d); }
    if (ruta === '/api/agentes') return responder(200, leer('agentes.json'));
    const p = m === 'GET' && paneles(ruta, url.searchParams); if (p) return responder(200, p);
    let x = ruta.match(/^\/api\/batutas\/([^/]+)\/chat$/);
    if (x) { const s = S.estado.sessions.find((y) => y.batutaId === x[1] && S.bots.batutas.some((bot) => bot.chatId === y.id)) ?? S.estado.sessions.find((y) => y.batutaId === x[1]); return s ? responder(200, { id: s.id }) : responder(404, { error: 'En la demostración solo tienen chat Timbal y Corchea' }); }
    x = ruta.match(/^\/api\/projects\/([^/]+)$/);
    if (x && m === 'PATCH') { const p = S.estado.projects.find((y) => y.id === x[1]); p.collapsed = b.collapsed ? 1 : 0; difundir({ t: 'projects', list: S.estado.projects }); return responder(200, { ok: true }); }
    if (ruta === '/api/sessions' && m === 'POST') {
      const s = { ...structuredClone(S.estado.sessions.find((y) => y.id === n(3))), id: n(100 + ++S.cuenta), projectId: b.projectId, parentId: null, name: b.prompt.slice(0, 40) || 'Sin título', model: b.model ?? null, effort: b.effort ?? null, agent: b.agent, queue: [], pending: [], pinned: false };
      S.estado.sessions.push(s); S.items[s.id] = []; ACCIONES.send(s, { text: b.prompt, attachments: b.attachments }); return responder(200, s);
    }
    x = ruta.match(/^\/api\/sessions\/([^/]+)(?:\/(\w+))?$/);
    const s = x && S.estado.sessions.find((y) => y.id === x[1]);
    if (s && x[2] === 'rama') { if (m === 'DELETE') { ACCIONES.archive(s); return responder(200, { ok: true }); } return responder(200, { exists: true, branch: s.rama?.branch || 'main', base: 'main', ahead: 2, behind: 0, dirty: 3, merged: false, cerrable: false, pr: { number: 42, state: 'OPEN', url: 'https://github.com/ana/tienda/pull/42' } }); }
    if (s && m === 'DELETE') { ACCIONES.archive(s); return responder(200, { ok: true }); }
    if (s && x[2] === 'items') return responder(200, { items: [], antes: 0 });
    if (s && m === 'POST' && Object.hasOwn(ACCIONES, x[2])) { ACCIONES[x[2]](s, b); return responder(200, { ok: true }); }
    responder(404, { error: 'La demostración no tiene esto' });
  } catch (e) { responder(500, { error: String(e?.message || e) }); }
});

const wss = new WebSocketServer({ noServer: true });
servidor.on('upgrade', (req, socket, cabeza) => {
  if (!quien(req)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  wss.handleUpgrade(req, socket, cabeza, (c) => {
    const url = new URL(req.url, 'http://x'); if (url.pathname === '/pty') return terminal(c, url);
    conexiones.add(c); c.dispositivo = quien(req)?.id; c.on('close', () => conexiones.delete(c));
    const mandar = (o) => c.send(JSON.stringify(o));
    mandar(S.estado);
    for (const f of ['system', 'cuotas', 'update']) mandar(leer(`ws/${f}.json`));
    c.on('message', (d) => {
      const o = JSON.parse(String(d));
      if (o.t === 'ping') mandar({ t: 'pong' });
      if (o.t === 'sub') for (const id of o.ids) if (S.items[id]) mandar({ t: 'snapshot', id, items: S.items[id], antes: 0 });
    });
  });
});
servidor.listen(PUERTO, '127.0.0.1', () => console.log(`Demostración en http://127.0.0.1:${PUERTO} · contraseña: demo`));
