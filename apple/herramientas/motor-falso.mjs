#!/usr/bin/env node
// Un motor de mentira para ver las apps con datos inventados, sin tocar ningún Orquesta de verdad. Contraseña: «demo».
//   (una vez) cd server && npm ci --ignore-scripts
//   node apple/herramientas/motor-falso.mjs [puerto]      → http://127.0.0.1:18990
//   node apple/herramientas/motor-falso.mjs 18991 mac     → otro que hace de «Este Mac»: empieza vacío y recibe lo que se le lleve
// Los datos son los ejemplos de api/contrato con las horas puestas al día, y vuelven a empezar cada vez que alguien entra.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const RAIZ = path.resolve(import.meta.dirname, '../..');
const { WebSocketServer } = createRequire(path.join(RAIZ, 'server/package.json'))('ws');
const PUERTO = Number(process.argv[2] || 18990);
const MAC = process.argv[3] === 'mac';
const ANTES = 1766000000000; // el «ahora» de los ejemplos
const alDia = (v, d) => typeof v === 'number' && v > 1.7e12 && v < 1.8e12 ? v + d : Array.isArray(v) ? v.map((x) => alDia(x, d)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, alDia(x, d)])) : v;
const leer = (f) => alDia(JSON.parse(fs.readFileSync(path.join(RAIZ, 'api/contrato', f), 'utf8')), Date.now() - ANTES);
const n = (i) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');

const CHARLAS = {
  [n(2)]: ['Quiero buscar discos por género y por década. Repártelo si hace falta.', 'Lo divido en dos: el índice de búsqueda y los filtros de la lista. Así queda el reparto:\n\n| Parte | Quién | Estado |\n|---|---|---|\n| Índice por género y década | «Índice de búsqueda» | Terminado |\n| Filtros en el móvil | «Filtros en el móvil» | En marcha: falta que se puedan cerrar con el pulgar y que recuerden lo último que elegiste |\n\nLa consulta ya funciona así:\n\n```ts\nconst discos = buscar({ genero: \'jazz\', decada: 1960 });\n```\n\n- [x] Índice con **género** y **década**\n- [ ] Filtros que no tapen la lista en pantallas pequeñas\n- [ ] Probar con el catálogo entero'],
  [n(5)]: ['Que cada receta se pueda guardar en PDF.', 'Hay dos formas de hacerlo y cambian cómo queda impreso, así que prefiero que elijas.'],
  [n(7)]: ['El mapa tiene que funcionar en el monte, sin cobertura.', 'He mirado cómo se cargan ahora las teselas. Te propongo un plan antes de tocar nada.'],
  [n(10)]: ['¿Cómo va la semana?', 'Tranquila. He repasado las incidencias de la tienda:\n\n1. **Dos cerradas**: el error al pagar con cupón y las portadas borrosas.\n2. **Una nueva**: el buscador no encuentra acentos. Le he abierto una sesión.\n\n**Resumen:** no hay nada urgente. Queda pendiente que me des permiso para cerrar la incidencia repetida.'],
};
let S; // el estado de la demostración
function empezar() {
  const e = leer('ws/state.json'), items = {};
  e.sessions = leer('ws/sessions.json').list; e.projects = leer('ws/projects.json').list;
  items[n(1)] = leer('ws/snapshot.json').items;
  for (const s of e.sessions) items[s.id] ??= (CHARLAS[s.id] || ['Sigue con «' + s.name + '».', 'De acuerdo. Lo miro y te cuento.']).map((text, i) => ({ id: s.id + '-' + i, ts: (s.lastActivity || Date.now()) - 60000 + i * 20000, kind: i ? 'assistant' : 'user', text, ...(i ? {} : { images: [] }) }));
  // Una sesión que ha contestado y tiene dos tareas en segundo plano.
  Object.assign(e.sessions.find((s) => s.id === n(6)), { bgTasks: 2, tareas: [
    { id: 'b7x2', tipo: 'shell', estado: 'running', descripcion: 'Comprobar que ninguna receta se corta', comando: 'npm run comprobar -- --todas' },
    { id: 'b9k4', tipo: 'shell', estado: 'running', descripcion: 'Esperar a las pruebas en el móvil', comando: 'gh run watch --exit-status' }] });
  if (MAC) Object.assign(e, { machine: 'mac-de-ana', sessions: [], projects: e.projects.filter((p) => p.id === 'chats') });
  S = { traslados: new Map(), carpeta: MAC ? { ruta: '~/Projects', elegida: false } : { ruta: '~/proyectos', elegida: false }, estado: e, items, desde: Date.now(), bots: leer('batutas.json'), dispositivos: [], cuenta: 0, version: { ...leer('ws/update.json').update, latest: '2.0.0', newer: true } };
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

const quien = (req) => S.dispositivos.find((d) => req.headers.authorization === 'Bearer ' + d.token);
const servidor = http.createServer(async (req, res) => {
  const responder = (codigo, o) => { res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
  try {
    const trozos = []; for await (const t of req) trozos.push(t);
    const crudo = Buffer.concat(trozos), url = new URL(req.url, 'http://x'), ruta = url.pathname, b = crudo.length && ruta !== '/api/upload' && req.method !== 'PUT' ? JSON.parse(crudo) : {}, m = req.method, yo = quien(req);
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
    if (ruta === '/api/actualizaciones') return responder(200, S.version);
    // «Se reinicia»: corta las conexiones y vuelve con la versión nueva.
    if (ruta === '/api/actualizaciones/instalar' && m === 'POST') { const e = S; setTimeout(() => { Object.assign(e.version, { current: e.version.latest, newer: false }); for (const c of conexiones) c.terminate(); }, 3000); return responder(200, { log: '/demo/actualizacion.log' }); }
    // Llevar cosas de un sitio a otro, con los mismos pasos que el motor de verdad (server/src/traslado.ts).
    const COMMIT = 'a'.repeat(40);
    if (ruta === '/api/traslados' && m === 'GET') return responder(200, { formato: 1, so: MAC ? 'darwin' : 'linux', claude: { sesion: true, cuenta: 'demo' }, carpeta: S.carpeta, proyectos: S.estado.projects.filter((p) => p.id !== 'chats').map((p) => ({ id: p.id, nombre: p.name, ruta: p.path.replace(/^\/(home|Users)\/ana/, '~'), commit: COMMIT, rama: 'main', refs: [COMMIT] })) });
    if (ruta === '/api/traslados/carpeta') {
      S.carpeta = { ruta: b.ruta, elegida: true };
      for (const p of S.estado.projects) if (p.id !== 'chats') p.path = b.ruta.replace(/^~/, '/Users/ana') + '/' + p.path.split('/').pop();
      difundir({ t: 'projects', list: S.estado.projects }); return responder(200, { ...S.carpeta, quedan: [] });
    }
    if (ruta === '/api/traslados' && m === 'POST') {
      const s = S.estado.sessions.find((y) => y.id === b.sesion), p = S.estado.projects.find((y) => y.id === b.proyecto), id = crypto.randomUUID();
      if (s) { s.moviendo = true; sesiones(); }
      const datos = Buffer.from(JSON.stringify(s ? { sesion: { ...s, moviendo: false }, items: S.items[s.id] } : { proyecto: p }).padEnd(s ? 9e6 : 1000)); // lo bastante grande para que se vea avanzar
      S.traslados.set(id, { datos, sesion: s?.id });
      return responder(200, { id, bytes: datos.length, sha256: crypto.createHash('sha256').update(datos).digest('hex') });
    }
    if (ruta === '/api/traslados/entrada') { const id = crypto.randomUUID(); S.traslados.set(id, { datos: Buffer.alloc(0) }); return responder(200, { id }); }
    const tr = ruta.match(/^\/api\/traslados\/([^/]+)(?:\/(\w+))?$/), t = tr && S.traslados.get(tr[1]);
    if (tr && !t) return responder(404, { error: 'Ese traslado no existe' });
    if (t) {
      const mia = S.estado.sessions.find((y) => y.id === t.sesion);
      if (tr[2] === 'archivo') { const [, i, j] = req.headers.range.match(/bytes=(\d+)-(\d+)/).map(Number); await new Promise((r) => setTimeout(r, 700)); res.writeHead(206); return res.end(t.datos.subarray(i, j + 1)); }
      if (m === 'PUT') { t.datos = Buffer.concat([t.datos.subarray(0, Number(url.searchParams.get('desde'))), crudo]); return responder(200, { bytes: t.datos.length }); }
      if (m === 'DELETE') { if (mia) { mia.moviendo = false; sesiones(); } S.traslados.delete(tr[1]); return responder(200, { ok: true }); }
      if (tr[2] === 'confirmar') { S.estado.sessions = S.estado.sessions.filter((y) => y !== mia); sesiones(); return responder(200, { ok: true }); }
      const casa = (r) => r.replace(/^\/(home|Users)\/ana/, MAC ? '/Users/ana' : '/home/ana');
      if (tr[2] === 'recibir') {
        Object.assign(t, JSON.parse(t.datos), { datos: null, nombres: b });
        if (!t.proyecto) return responder(200, { sesion: t.sesion.id });
        const p = { ...t.proyecto, path: S.carpeta.ruta.replace(/^~/, MAC ? '/Users/ana' : '/home/ana') + '/' + t.proyecto.path.split('/').pop() };
        if (!S.estado.projects.some((y) => y.id === p.id)) { S.estado.projects.unshift(p); difundir({ t: 'projects', list: S.estado.projects }); }
        return responder(200, { proyecto: p, como: 'nuevo' });
      }
      if (tr[2] === 'activar') {
        const s = t.sesion; Object.assign(s, { cwd: casa(s.cwd), mudanzas: [...(s.mudanzas || []), { ...t.nombres, at: Date.now() }], status: 'idle', bgTasks: 0, tareas: [] });
        S.items[s.id] = t.items; if (!S.estado.sessions.includes(s)) S.estado.sessions.push(s); sesiones(); return responder(200, s);
      }
    }
    if (ruta === '/api/agentes') return responder(200, leer('agentes.json'));
    let x = ruta.match(/^\/api\/batutas\/([^/]+)\/chat$/);
    if (x) { const s = S.estado.sessions.find((y) => y.batutaId === x[1] && S.bots.batutas.some((bot) => bot.chatId === y.id)) ?? S.estado.sessions.find((y) => y.batutaId === x[1]); return s ? responder(200, { id: s.id }) : responder(404, { error: 'En la demostración solo tienen chat Timbal y Corchea' }); }
    x = ruta.match(/^\/api\/projects\/([^/]+)$/);
    if (x && m === 'PATCH') { const p = S.estado.projects.find((y) => y.id === x[1]); p.collapsed = b.collapsed ? 1 : 0; difundir({ t: 'projects', list: S.estado.projects }); return responder(200, { ok: true }); }
    if (ruta === '/api/sessions' && m === 'POST') {
      const s = { ...structuredClone(leer('ws/sessions.json').list.find((y) => y.id === n(3))), id: crypto.randomUUID(), projectId: b.projectId, parentId: null, name: b.prompt.slice(0, 40) || 'Sin título', model: b.model ?? null, effort: b.effort ?? null, agent: b.agent, queue: [], pending: [], pinned: false };
      S.estado.sessions.push(s); S.items[s.id] = []; ACCIONES.send(s, { text: b.prompt, attachments: b.attachments }); return responder(200, s);
    }
    x = ruta.match(/^\/api\/sessions\/([^/]+)(?:\/(\w+))?$/);
    const s = x && S.estado.sessions.find((y) => y.id === x[1]);
    if (s && m === 'DELETE') { ACCIONES.archive(s); return responder(200, { ok: true }); }
    if (s && x[2] === 'tarea') {
      const id = url.searchParams.get('id'), van = 212 + Math.floor((Date.now() - S.desde) / 1000), l = [...Array(12)].map((_, i) => `${van - 11 + i} de 640 fichas`);
      return responder(200, id === 'b7x2' ? { ...leer('sesiones-tarea.json'), texto: ['Comprobando las fichas…', ...l].join('\n'), ultima: l.at(-1), desde: S.desde - 12 * 60e3 } : { ruta: '/tmp/x.output', texto: '', recortada: false, ultima: '', desde: S.desde - 40e3 });
    }
    if (s && x[2] === 'items') return responder(200, { items: [], antes: 0 });
    if (s && m === 'POST' && Object.hasOwn(ACCIONES, x[2])) { ACCIONES[x[2]](s, b); return responder(200, { ok: true }); }
    responder(404, { error: 'La demostración no tiene esto' });
  } catch (e) { responder(500, { error: String(e?.message || e) }); }
});

const wss = new WebSocketServer({ noServer: true });
servidor.on('upgrade', (req, socket, cabeza) => {
  if (!quien(req)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  wss.handleUpgrade(req, socket, cabeza, (c) => {
    conexiones.add(c); c.dispositivo = quien(req)?.id; c.on('close', () => conexiones.delete(c));
    const mandar = (o) => c.send(JSON.stringify(o));
    mandar(S.estado);
    for (const f of ['system', 'cuotas']) mandar(leer(`ws/${f}.json`));
    mandar({ t: 'update', update: S.version });
    c.on('message', (d) => {
      const o = JSON.parse(String(d));
      if (o.t === 'ping') mandar({ t: 'pong' });
      if (o.t === 'sub') for (const id of o.ids) if (S.items[id]) mandar({ t: 'snapshot', id, items: S.items[id], antes: 0 });
    });
  });
});
servidor.listen(PUERTO, '127.0.0.1', () => console.log(`Demostración en http://127.0.0.1:${PUERTO} · contraseña: demo`));
