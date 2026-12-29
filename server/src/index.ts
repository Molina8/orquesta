import os from 'node:os';
// Orquesta — servidor. Maneja Claude Code interactivo real (tmux + hooks + transcript): sin Agent SDK y sin `claude -p`.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import * as pty from 'node-pty';
import {
  ADJ_DIR, AUTH_TOKEN, BASE, CACHE_DIR, HOME, MACHINE, PORT, WEB_DIST, checkPassword, inside,
} from './config.ts';
import * as S from './sessions.ts';
import { CHATS_ID, createProject, listDirs, listProjects, removeProject, repararNombres, updateProject, COLORS } from './projects.ts';
import { gitDiff, gitStatus, listDir, readText } from './files.ts';
import { cabeceraDescarga } from './descarga.ts';
import { systemStats } from './system.ts';
import { TMUX_ARGS } from './tmux.ts';
import { q, statusBefore, statusLog } from './db.ts';
import { conectores } from './conectores.ts';
import { Transcript } from './transcript.ts';
import { handleMcp } from './mcp.ts';
import * as B from './boveda.ts';
import * as R from './rutinas.ts';
import * as BT from './batutas.ts';
import * as BTT from './batutas-trabajo.ts';
import { ponerZona } from './zona.ts';
import { push, subscribe as pushSubscribe, unsubscribe as pushUnsubscribe, vapidPublic } from './push.ts';
import { panic, releaseBrake, serverReport, startMonitor, limits, raicesSesiones } from './monitor.ts';
import { procesosAhora } from './procesos.ts';
import { prepararTerminal } from './mac.ts';
import { descongelar, estadoGestor, iniciarGestor, setConfig as configGestor } from './gestor.ts';
import { CFG, saveCfg } from './config.ts';
import { EFFORTS, listModels } from './models.ts';
import { transcribe, voiceAvailable } from './voz.ts';
import { branchInfo, removeBranch } from './ramas.ts';
import { salidaTarea } from './tareas.ts';
import { PREVIEW_PORT, listPorts, startPreview } from './preview.ts';
import { findFiles, history, listCommands, search, transcriptFile } from './extras.ts';
import * as T from './traslado.ts';
import { CONTRATO, acceso, crearDispositivo, listarDispositivos, revocarDispositivo, seguirConexion } from './dispositivos.ts';
import { Intentos } from './intentos.ts';
import { VERSION, actualizarAhora, checkUpdates, lastUpdate, startUpdateChecks } from './actualizaciones.ts';
import { añadirServidor, cerrarTuneles, destino, proxyHttp, proxyUpgrade, quitarServidor, servidor, servidoresVista } from './servidores.ts';
import { crearAgentePersonal, permitidosDe } from './agente-personal.ts';
import { db } from './db.ts';
import { falloDe, ultimoTexto } from './externo.ts';
import { modelosVistos } from './traspaso.ts';
import { AGENTS, PROVIDERS, agentsView, comprobarSesion, loginCommand, setProviderKey, testProvider, type AgentId, type ProviderId } from './agentes.ts';
import { cuotasSnapshot, iniciarCuotas, onCuotas } from './cuotas.ts';
import { gastoSnapshot, iniciarGasto, onGasto } from './gasto.ts';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.avif': 'image/avif', '.heic': 'image/heic', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};
const MEDIA = /\.(png|jpe?g|gif|webp|svg|avif|heic|mp4|webm|mov|mp3|wav|m4a|ogg|pdf)$/i;

const json = (res: ServerResponse, code: number, obj: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const readBody = (req: IncomingMessage, limit = 60e6) => new Promise<Buffer>((ok, ko) => {
  const chunks: Buffer[] = []; let n = 0;
  req.on('data', (c: Buffer) => { n += c.length; if (n > limit) { ko(new Error('Demasiado grande')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', ko);
});
const body = async (req: IncomingMessage) => JSON.parse((await readBody(req, 2e6)).toString() || '{}');

async function serveFile(req: IncomingMessage, res: ServerResponse, file: string, headers: Record<string, string> = {}) {
  let st;
  try { st = await fsp.stat(file); if (!st.isFile()) throw new Error(); } catch { res.writeHead(404); res.end('No encontrado'); return; }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range && st.size) {
    const start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...headers });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', ...headers });
  fs.createReadStream(file).pipe(res);
}

const projectRoots = () => listProjects().map((p) => p.path);
const sessionRoots = () => [...S.sessions.values()].map((s) => s.row.cwd);
/** ¿Se puede servir este archivo? Medios: cualquier sitio de tu usuario o /tmp. Texto: solo dentro de proyectos. */
function allowed(f: string, text = false) {
  const roots = [ADJ_DIR, CACHE_DIR, ...projectRoots(), ...sessionRoots()];
  if (roots.some((d) => f === d || inside(f, d))) return true;
  if (!text && MEDIA.test(f) && (inside(f, HOME) || inside(f, '/tmp'))) return true;
  return false;
}
const rootOf = (req: URL) => {
  const sid = req.searchParams.get('session'), pid = req.searchParams.get('project');
  if (sid) { const s = S.sessions.get(sid); if (s) return s.row.cwd; }
  if (pid) { const p = q.project(pid); if (p) return p.path; }
  throw new Error('Falta la sesión o el proyecto');
};

// Intentos fallidos de contraseña, los de la web y los de las apps juntos.
const claves = new Intentos();
const loginFailed = () => console.warn(`Contraseña incorrecta (${claves.fallo()} en 15 min)`);
/** El navegador dice que la petición la lanza otra web (p. ej. la vista previa de un proyecto, en el puerto de al lado). */
const crossSite = (req: IncomingMessage) => { const f = req.headers['sec-fetch-site']; return !!f && f !== 'same-origin' && f !== 'none'; };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', BASE);
  const p = url.pathname;
  const method = req.method || 'GET';
  try {
    let m: RegExpMatchArray | null;
    // Endpoints que llama Claude Code (token propio por sesión, solo desde la propia máquina).
    if ((m = p.match(/^\/hooks\/([a-f0-9]{48})\/(\w+)$/)) && method === 'POST') {
      const s = S.tokenSession(m[1]); if (!s) return json(res, 404, {});
      return S.handleHook(s, m[2], JSON.parse((await readBody(req)).toString() || '{}'), res);
    }
    if ((m = p.match(/^\/mcp\/([a-f0-9]{48})$/))) {
      const s = S.tokenSession(m[1]); if (!s) return json(res, 404, {});
      return await handleMcp(s, req, res, method === 'POST' ? (await readBody(req, 2e6)).toString() : '');
    }
    if ((m = p.match(/^\/statusline\/([a-f0-9]{48})$/)) && method === 'POST') {
      const s = S.tokenSession(m[1]); if (!s) return json(res, 404, {});
      S.statusline(s, JSON.parse((await readBody(req)).toString() || '{}'));
      return json(res, 200, {});
    }

    // Acceso.
    if (p === '/login' && method === 'POST') {
      const pw = new URLSearchParams((await readBody(req, 1e4)).toString()).get('password');
      const wait = claves.espera(); // después de leer: si no, muchas peticiones a la vez se saltarían el límite
      if (wait) { res.writeHead(302, { Location: `/login.html?e=2&s=${Math.ceil(wait / 1000)}` }); return res.end(); }
      if (!checkPassword(pw)) { loginFailed(); res.writeHead(302, { Location: '/login.html?e=1' }); return res.end(); }
      claves.bien();
      const secure = req.headers['x-forwarded-proto'] === 'https' || req.headers['tailscale-user-login'] ? '; Secure' : '';
      res.writeHead(302, { Location: '/', 'Set-Cookie': `orq=${AUTH_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}` });
      return res.end();
    }
    const PUBLIC = ['/login.html', '/manifest.webmanifest', '/icon.svg', '/logo.svg', '/jost-500.woff2', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/sw.js', '/favicon.ico'];
    if (PUBLIC.includes(p)) return serveFile(req, res, path.join(WEB_DIST, p), { 'Cache-Control': p === '/sw.js' ? 'no-cache' : 'public, max-age=3600' });
    if (p === '/logout') { res.writeHead(302, { Location: '/login.html', 'Set-Cookie': 'orq=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }); return res.end(); }
    if (p === '/login') { res.writeHead(302, { Location: '/login.html' }); return res.end(); }
    // Apps nativas: la contraseña se cambia una vez por un token propio de ese dispositivo.
    if (p === '/api/dispositivos' && method === 'POST') {
      if (crossSite(req)) return json(res, 403, { error: 'Petición desde otro origen' });
      const b = JSON.parse((await readBody(req, 1e4)).toString() || '{}');
      const espera = Math.ceil(claves.espera() / 1000);
      if (espera) { res.setHeader('Retry-After', espera); return json(res, 429, { error: `Demasiados intentos: espera ${espera} s`, espera }); }
      if (!checkPassword(typeof b?.password === 'string' ? b.password : null)) { loginFailed(); return json(res, 401, { error: 'La contraseña no es correcta' }); }
      claves.bien();
      return json(res, 200, { ...crearDispositivo(b.nombre), version: VERSION, contrato: CONTRATO });
    }
    const quien = acceso(req);
    if (p === '/api/version' && method === 'GET') return json(res, 200, { contrato: CONTRATO, ...(quien.ok ? { version: VERSION } : {}) });
    if (!quien.ok) {
      if (quien.espera) { res.setHeader('Retry-After', Math.ceil(quien.espera / 1000)); return json(res, 429, { error: 'Demasiados intentos: espera un poco' }); }
      if (p.startsWith('/api/')) return json(res, 401, { error: 'Inicia sesión' });
      res.writeHead(302, { Location: '/login.html' }); return res.end();
    }

    // ---------- otros servidores: /srv/<id>/... se reenvía a su Orquesta ----------
    if ((m = p.match(/^\/srv\/([a-z0-9-]+)(\/.*)?$/))) {
      const srv = servidor(m[1]);
      if (!srv) return json(res, 404, { error: 'Ese servidor ya no está en la lista' });
      if (method !== 'GET' && method !== 'HEAD' && crossSite(req)) return json(res, 403, { error: 'Petición desde otro origen' });
      let url: string;
      try { url = await destino(srv); } catch (e: any) { return json(res, 502, { error: `No se puede conectar con ${srv.nombre}: ${e.message}` }); }
      return proxyHttp(req, res, url, `/srv/${srv.id}`, srv.token);
    }

    // ---------- API ----------
    if (p.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD' && crossSite(req)) return json(res, 403, { error: 'Petición desde otro origen' });
      if (p === '/api/dispositivos' && method === 'GET') return json(res, 200, { dispositivos: listarDispositivos(quien.dispositivo) });
      if ((m = p.match(/^\/api\/dispositivos\/([0-9a-f]+)$/)) && method === 'DELETE') {
        if (!revocarDispositivo(m[1])) return json(res, 404, { error: 'Ese dispositivo ya no tenía acceso' });
        return json(res, 200, { dispositivos: listarDispositivos(quien.dispositivo) });
      }
      return await api(req, res, url, method);
    }

    // Aplicación web (SPA).
    const f = path.resolve(WEB_DIST, '.' + p);
    if (inside(f, WEB_DIST) && fs.existsSync(f) && fs.statSync(f).isFile()) {
      return serveFile(req, res, f, { 'Cache-Control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    }
    return serveFile(req, res, path.join(WEB_DIST, 'index.html'), { 'Cache-Control': 'no-cache' });
  } catch (e: any) {
    if (!res.headersSent) json(res, [404, 409, 507].includes(e.status) ? e.status : 400, { error: e.message, autorizar: e.autorizar });
    else res.end();
  }
});

async function api(req: IncomingMessage, res: ServerResponse, url: URL, method: string) {
  const p = url.pathname;
  let m: RegExpMatchArray | null;
  if (p === '/api/state') return json(res, 200, state());
  if (p === '/api/models') return json(res, 200, { models: await listModels(), efforts: EFFORTS });

  // Proyectos.
  if (p === '/api/projects' && method === 'POST') { const r = await createProject(await body(req)); pushProjects(); return json(res, 200, r); }
  if ((m = p.match(/^\/api\/projects\/([\w-]+)$/))) {
    if (method === 'PATCH') { const r = updateProject(m[1], await body(req)); pushProjects(); return json(res, 200, r); }
    if (method === 'DELETE') {
      if (m[1] === CHATS_ID) return json(res, 400, { error: 'El grupo de chats no se puede quitar' });
      for (const s of [...S.sessions.values()].filter((x) => x.row.project_id === m![1])) await S.archive(s);
      removeProject(m[1]); pushProjects(); return json(res, 200, { ok: true });
    }
  }
  if (p === '/api/dirs') return json(res, 200, listDirs(url.searchParams.get('p') || undefined));

  // Sesiones.
  if (p === '/api/sessions' && method === 'POST') { const s = await S.createSession(await body(req)); pushProjects(); return json(res, 200, s.view()); }
  // Mensajes de cualquier sesión, también archivada (la conversación anterior a un cambio de agente).
  // Mensajes anteriores de una sesión larga, por tramos (al subir en el chat).
  if ((m = p.match(/^\/api\/sessions\/([\w-]+)\/items$/)) && method === 'GET') {
    const s = S.sessions.get(m[1]); if (!s) return json(res, 404, { error: 'Esa sesión ya no está' });
    return json(res, 200, S.tramo(S.sessionItems(s), url.searchParams.get('antes') || '', 300));
  }
  if ((m = p.match(/^\/api\/sessions\/([\w-]+)\/mensajes$/)) && method === 'GET') return json(res, 200, { items: await S.mensajesDe(m[1]) });
  // Borrar de verdad (activa o archivada): sin vuelta atrás.
  if ((m = p.match(/^\/api\/sessions\/([\w-]+)$/)) && method === 'DELETE') { await S.borrar(m[1], { forzar: url.searchParams.get('forzar') === '1' }); pushProjects(); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/sessions\/([\w-]+)\/(\w+)$/))) {
    const s = S.sessions.get(m[1]); if (!s) return json(res, 404, { error: 'Esa sesión ya no existe' });
    const b = method === 'POST' || method === 'PATCH' ? await body(req) : {};
    switch (m[2]) {
      case 'cambiar': {
        const d = method === 'POST' ? b : Object.fromEntries(url.searchParams);
        const destino = { agent: d.agent as AgentId, provider: d.provider || null, model: d.model || null };
        if (method !== 'POST') return json(res, 200, await S.previsualizarCambio(s, destino));
        const nueva = await S.cambiarAgente(s, { ...destino, modo: ['reciente', 'limpio'].includes(d.modo) ? d.modo : 'completo', migrarHijas: !!d.migrarHijas });
        pushProjects();
        return json(res, 200, nueva.view());
      }
      case 'parent': S.setParent(s, b.parentId ? String(b.parentId) : null); pushProjects(); return json(res, 200, s.view());
      case 'items': return json(res, 200, JSON.parse(B.tapar(JSON.stringify({ items: S.sessionItems(s) }))));
      case 'send': await S.send(s, b.text || '', b.attachments || [], ['cola', 'parar'].includes(b.how) ? b.how : 'ahora'); return json(res, 200, { ok: true });
      case 'queue': await S.queueAction(s, String(b.id || ''), b.action === 'now' ? 'now' : 'remove'); return json(res, 200, { ok: true });
      case 'stop': await S.interrupt(s); return json(res, 200, { ok: true });
      case 'descongelar': descongelar(s.id, 'Descongelada a mano.'); return json(res, 200, { ok: true });
      case 'decide': S.decide(s, b.reqId, b); return json(res, 200, { ok: true });
      case 'kill': await S.kill(s); return json(res, 200, { ok: true });
      case 'resume': await S.resumeSession(s); return json(res, 200, { ok: true });
      case 'archive': await S.archive(s); return json(res, 200, { ok: true });
      case 'seen': S.markSeen(s); return json(res, 200, { ok: true });
      case 'mode': await S.setMode(s, b.mode); return json(res, 200, { ok: true });
      case 'model': await S.setModel(s, { model: b.model, effort: b.effort }); return json(res, 200, { ok: true });
      case 'rename': S.rename(s, b.name || ''); return json(res, 200, { ok: true });
      case 'sort': s.save({ sort: Number(b.sort) || Date.now(), ...(b.projectId && q.project(b.projectId) ? { project_id: b.projectId } : {}) }); S.changed(); return json(res, 200, { ok: true });
      case 'pin': S.pin(s, !!b.pinned); return json(res, 200, { ok: true });
      case 'convertir': { const p = await S.convertirEnProyecto(s, String(b.nombre || '')); pushProjects(); return json(res, 200, p); }
      case 'start': if (s.status === 'queued') await S.startQueued(s); return json(res, 200, { ok: true });
      case 'context': return json(res, 200, await S.requestContext(s));
      // Lo que lleva escrito una tarea en segundo plano, lo último y desde cuándo corre. `max`: cuánto texto hace falta.
      case 'tarea': return json(res, 200, await salidaTarea(s.transcript.file || null, url.searchParams.get('id') || '', Math.min(16000, Math.max(0, Number(url.searchParams.get('max'))) || 16000)));
      case 'rama': {
        const r = s.rama; if (!r) return json(res, 404, { error: 'Esta sesión no tiene rama propia' });
        if (method === 'GET') return json(res, 200, await branchInfo(r.root, r.dir, r.branch, r.base));
        if (method === 'DELETE') {
          // Borrar la rama deja la conversación sin carpeta: se cierra y se archiva.
          await removeBranch(r.root, r.dir, r.branch, r.base, url.searchParams.get('forzar') === '1');
          await S.archive(s); pushProjects();
          return json(res, 200, { ok: true });
        }
        break;
      }
    }
  }
  if ((m = p.match(/^\/api\/sessions\/([\w-]+)\/unarchive$/)) && method === 'POST') return json(res, 200, S.unarchive(m[1]).view());

  // Historial: archivadas + todas las conversaciones de Claude Code del servidor + búsqueda.
  if (p === '/api/history') {
    const ids = q.allIds();
    const archived = q.archived().map((r) => ({ id: r.id, name: r.name, cwd: r.cwd, projectId: r.project_id, lastActivity: r.last_activity, model: r.model }));
    const all = (await history()).map((c) => ({ ...c, orquesta: ids.has(c.id) ? (ids.get(c.id) ? 'archivada' : 'activa') : null }));
    return json(res, 200, { archived, all });
  }
  if (p === '/api/transcript') {
    const file = transcriptFile(url.searchParams.get('id') || '');
    if (!file) return json(res, 404, { error: 'No encuentro esa conversación' });
    const t = new Transcript(file); await t.read();
    return json(res, 200, { items: t.items });
  }
  if (p === '/api/timeline') {
    const h = Math.min(168, Math.max(1, Number(url.searchParams.get('h')) || 6));
    const since = Date.now() - h * 3600e3;
    const names = Object.fromEntries((q.sessionsMeta() as any[]).map((r) => [r.id, r]));
    return json(res, 200, { since, now: Date.now(), before: statusBefore(since), log: statusLog(since), names });
  }
  // Llevar proyectos y sesiones a otra máquina: la app baja el paquete de un motor y lo sube al otro (traslado.ts).
  if (p === '/api/traslados' && method === 'GET') { if ((await T.recoger()).algo) pushProjects(); return json(res, 200, await T.resumen()); }
  if (p === '/api/traslados/carpeta' && method === 'POST') { const c = await T.elegir(String((await body(req)).ruta || '')); pushProjects(); return json(res, 200, c); }
  if (p === '/api/traslados' && method === 'POST') {
    const b = await body(req);
    return json(res, 200, b.sesion ? await T.empaquetarSesion(String(b.sesion), { tiene: b.tiene, parar: !!b.parar }) : await T.empaquetarProyecto(String(b.proyecto), b.tiene));
  }
  if (p === '/api/traslados/entrada' && method === 'POST') { const b = await body(req); return json(res, 200, T.entrada(Number(b.bytes), String(b.sha256))); }
  if ((m = p.match(/^\/api\/traslados\/([0-9a-f-]{36})(?:\/(archivo|recibir|confirmar|activar))?$/))) {
    if (m[2] === 'archivo' && method === 'GET') return serveFile(req, res, T.paqueteDe(m[1]), { 'Cache-Control': 'no-store' });
    if (!m[2] && method === 'PUT') return json(res, 200, await T.parte(m[1], Number(url.searchParams.get('desde')), await readBody(req, 32e6)));
    if (!m[2] && method === 'DELETE') { await T.cancelar(m[1]); return json(res, 200, { ok: true }); }
    if (method === 'POST') {
      const b = await body(req);
      if (m[2] === 'recibir') { const h = await T.recibir(m[1], { de: b.de, a: b.a }); pushProjects(); return json(res, 200, h); }
      if (m[2] === 'confirmar') { await T.confirmar(m[1], String(b.a || 'otro sitio')); return json(res, 200, { ok: true }); }
      if (m[2] === 'activar') { const s = await T.activar(m[1]); pushProjects(); return json(res, 200, s.view()); }
    }
  }
  if (p === '/api/search') return json(res, 200, { results: await search(url.searchParams.get('q') || '') });
  if (p === '/api/adopt' && method === 'POST') {
    const b = await body(req);
    const file = transcriptFile(String(b.id || ''));
    if (!file) return json(res, 404, { error: 'No encuentro esa conversación' });
    const h = (await history()).find((c) => c.id === b.id);
    const cwd = h?.cwd || (await fsp.readFile(file, 'utf8')).match(/"cwd":"([^"]+)"/)?.[1];
    if (!cwd) return json(res, 400, { error: 'No sé en qué carpeta se hizo esa conversación' });
    const s = S.adopt({ id: b.id, file, cwd, title: h?.title || 'Conversación', projectId: b.projectId });
    pushProjects();
    return json(res, 200, s.view());
  }
  if (p === '/api/commands') {
    const sid = url.searchParams.get('session');
    return json(res, 200, { commands: listCommands(sid ? S.sessions.get(sid)?.row.cwd : undefined) });
  }
  if (p === '/api/find') return json(res, 200, { files: await findFiles(rootOf(url), url.searchParams.get('q') || '') });

  // Adjuntos: el cuerpo es el archivo tal cual.
  if (p === '/api/upload' && method === 'POST') {
    const sid = url.searchParams.get('session') || 'nueva';
    const dir = path.join(ADJ_DIR, sid === 'nueva' ? 'nuevas' : sid.slice(0, 8));
    fs.mkdirSync(dir, { recursive: true });
    const safe = (url.searchParams.get('name') || 'imagen.jpg').replace(/[^\w.\-]/g, '_').slice(-80);
    const file = path.join(dir, `${Date.now()}-${safe}`);
    await fsp.writeFile(file, await readBody(req));
    return json(res, 200, { path: file, url: `/api/file?p=${encodeURIComponent(file)}` });
  }
  if (p === '/api/file') {
    const f = path.resolve((url.searchParams.get('p') || '').replace(/^~(?=\/|$)/, HOME));
    if (!allowed(f)) return json(res, 403, { error: 'Ruta no permitida' });
    const dl: Record<string, string> = url.searchParams.has('dl') ? { 'Content-Disposition': cabeceraDescarga(f) } : {};
    return serveFile(req, res, f, { 'Cache-Control': 'private, max-age=3600', ...dl });
  }

  // Archivos y cambios.
  if (p === '/api/tree') return json(res, 200, await listDir(rootOf(url), url.searchParams.get('dir') || ''));
  if (p === '/api/text') {
    const root = rootOf(url); const f = path.resolve(root, url.searchParams.get('rel') || '');
    if (!inside(f, root)) return json(res, 403, { error: 'Ruta no permitida' });
    return json(res, 200, { ...(await readText(f)), path: f });
  }
  if (p === '/api/git') return json(res, 200, await gitStatus(rootOf(url)));
  if (p === '/api/diff') return json(res, 200, { diff: await gitDiff(rootOf(url), url.searchParams.get('file') || '') });
  if (p === '/api/system') return json(res, 200, systemStats());
  if (p === '/api/push/key') return json(res, 200, { key: vapidPublic() });
  if (p === '/api/push/subscribe' && method === 'POST') { const b = await body(req); pushSubscribe(b.sub, String(b.label || '')); return json(res, 200, { ok: true }); }
  if (p === '/api/push/unsubscribe' && method === 'POST') { const b = await body(req); pushUnsubscribe(String(b.endpoint || '')); return json(res, 200, { ok: true }); }
  // Bóveda de secretos: se listan, se añaden y se borran, pero el valor nunca vuelve al navegador.
  if (p === '/api/boveda' && method === 'GET') return json(res, 200, { secretos: B.listar() });
  if (p === '/api/boveda' && method === 'POST') {
    const b = await body(req);
    // Desde el chat (una clave pegada): va al proyecto de esa sesión y, si se pide, a su .env.
    const ses = b.sesion ? S.sessions.get(String(b.sesion)) : undefined;
    const proyecto = ses ? ses.row.project_id || null : b.proyecto && q.project(String(b.proyecto)) ? String(b.proyecto) : null;
    const nombre = String(b.nombre || '').trim(), valor = String(b.valor || '');
    B.guardar({ nombre, valor, proyecto, nota: b.nota ? String(b.nota) : undefined });
    if (ses && b.env) B.escribirEnv(ses.row.cwd, nombre, valor);
    return json(res, 200, { secretos: B.listar() });
  }
  if ((m = p.match(/^\/api\/boveda\/([\w-]+)$/)) && method === 'DELETE') { B.borrar(m[1]); return json(res, 200, { secretos: B.listar() }); }
  if (p === '/api/externo' && method === 'GET') return json(res, 200, agentePersonal.vista());
  if (p === '/api/externo' && method === 'PATCH') { const b = await body(req); return json(res, 200, agentePersonal.guardar(b)); }
  if (p === '/api/externo/decidir' && method === 'POST') { const b = await body(req); return json(res, 200, agentePersonal.decidir(String(b.id || ''), !!b.aprobar)); }
  if (p === '/api/externo/revocar' && method === 'POST') { const b = await body(req); return json(res, 200, agentePersonal.revocar(String(b.client_id || ''))); }
  if (p === '/api/servidores' && method === 'GET') return json(res, 200, { local: MACHINE, servidores: servidoresVista() });
  if (p === '/api/servidores' && method === 'POST') { const b = await body(req); await añadirServidor(b); return json(res, 200, { local: MACHINE, servidores: servidoresVista() }); }
  if ((m = p.match(/^\/api\/servidores\/([a-z0-9-]+)$/)) && method === 'DELETE') { quitarServidor(m[1]); return json(res, 200, { local: MACHINE, servidores: servidoresVista() }); }
  if (p === '/api/conectores' && method === 'GET') return json(res, 200, { agentes: conectores(os.homedir(), q.projects().map((x) => ({ nombre: x.name, ruta: x.path }))) });
  if (p === '/api/agentes' && method === 'GET') {
    // ?check=1 pregunta a los agentes si tienen la sesión iniciada (con caché); ?check=force, sin caché.
    const check = new URL(req.url!, 'http://x').searchParams.get('check');
    if (check) await Promise.all((Object.keys(AGENTS) as AgentId[]).map((a) => comprobarSesion(a, check === 'force')));
    return json(res, 200, agentsView());
  }
  if ((m = p.match(/^\/api\/proveedores\/(\w+)(\/probar)?$/))) {
    const id = m[1] as ProviderId;
    if (!PROVIDERS[id]) return json(res, 404, { error: 'Proveedor desconocido' });
    if (m[2] && method === 'POST') return json(res, 200, await testProvider(id));
    if (method === 'PUT') { const b = await body(req); if (!String(b.key || '').trim()) return json(res, 400, { error: 'Falta la clave' }); setProviderKey(id, String(b.key)); return json(res, 200, agentsView()); }
    if (method === 'DELETE') { setProviderKey(id, null); return json(res, 200, agentsView()); }
  }
  if (p === '/api/actualizaciones/instalar' && method === 'POST') return json(res, 200, actualizarAhora());
  if (p === '/api/actualizaciones' && method === 'GET') return json(res, 200, await checkUpdates(url.searchParams.has('force')));
  if (p === '/api/voz' && method === 'GET') return json(res, 200, { ok: voiceAvailable() });
  if (p === '/api/voz' && method === 'POST') {
    try { return json(res, 200, { text: await transcribe(await readBody(req, 25e6), String(req.headers['content-type'] || '')) }); }
    catch (e) { return json(res, 500, { error: (e as Error).message }); }
  }
  if (p === '/api/push/test' && method === 'POST') { await push({ title: 'Orquesta', body: 'Las notificaciones funcionan en este dispositivo.', url: '/', tag: 'prueba' }); return json(res, 200, { ok: true }); }
  // Recetas, tareas programadas y parte de la mañana.
  // ---------- batutas (bots) ----------
  if (p === '/api/batutas' && method === 'GET') return json(res, 200, { batutas: BTT.vista(), formas: BT.FORMAS, colores: BT.COLORES });
  if (p === '/api/batutas' && method === 'POST') {
    const d = await body(req); const antes = d.id ? BT.batuta(String(d.id)) : undefined;
    const b = BT.guardarBatuta(d);
    // Su chat recoge el modelo y los permisos nuevos (al volver a arrancar, también las instrucciones). Si cambia de agente, empieza un chat nuevo.
    const chat = b.chat_id ? S.sessions.get(b.chat_id) : undefined;
    if (chat && antes && (antes.agent || null) !== (b.agent || null)) { await S.archive(chat); BT.marcarChat(b.id, null); pushProjects(); }
    else if (chat) { const o = BT.opcionesDeChat(b); chat.save({ model: o.model || null, effort: o.effort || null, mode: o.mode || null }); S.changed(); }
    if (antes && antes.mode !== b.mode) BTT.cambiarPermisos(b.id, b.mode);
    pushBatutas(); return json(res, 200, b);
  }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)$/)) && method === 'DELETE') { BT.borrarBatuta(m[1]); pushBatutas(); S.changed(); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/chat$/)) && method === 'POST') { const id = await BTT.chatDe(m[1]); pushProjects(); pushBatutas(); return json(res, 200, { id }); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/permisos$/)) && method === 'POST') { const b = BTT.cambiarPermisos(m[1], String((await body(req)).mode || '')); pushBatutas(); S.changed(); return json(res, 200, b); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/colocar$/)) && method === 'POST') { BT.colocar(m[1], await body(req)); pushBatutas(); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/notas$/)) && method === 'POST') { const b = await body(req); const n = BT.apuntar(m[1], String(b.texto || '')); pushBatutas(); return json(res, 200, n); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/notas\/([\w-]+)$/)) && method === 'DELETE') { BT.olvidar(m[1], m[2]); pushBatutas(); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/skills$/)) && method === 'POST') { BT.guardarSkill(m[1], await body(req)); pushBatutas(); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/batutas\/([\w-]+)\/skills\/([\w-]+)$/)) && method === 'DELETE') { BT.borrarSkill(m[1], m[2]); pushBatutas(); return json(res, 200, { ok: true }); }
  if (p === '/api/batutas/tareas' && method === 'POST') { const t = BT.guardarTarea(await body(req)); pushBatutas(); return json(res, 200, t); }
  if ((m = p.match(/^\/api\/batutas\/tareas\/([\w-]+)$/)) && method === 'DELETE') { BT.borrarTarea(m[1]); pushBatutas(); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/batutas\/tareas\/([\w-]+)\/lanzar$/)) && method === 'POST') { const s = await BTT.lanzarTarea(m[1]); pushBatutas(); pushProjects(); return json(res, 200, s.view()); }
  if (p === '/api/recipes' && method === 'GET') return json(res, 200, { recipes: R.recipes(), schedules: R.schedules(), parteHora: CFG.parteHora || null });
  if (p === '/api/recipes' && method === 'POST') return json(res, 200, R.saveRecipe(await body(req)));
  if ((m = p.match(/^\/api\/recipes\/([\w-]+)$/)) && method === 'DELETE') { R.deleteRecipe(m[1]); return json(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/recipes\/([\w-]+)\/run$/)) && method === 'POST') { const b = await body(req); const s = await R.runRecipe(m[1], b.projectId); pushProjects(); return json(res, 200, s.view()); }
  if (p === '/api/schedules' && method === 'POST') return json(res, 200, R.saveSchedule(await body(req)));
  if ((m = p.match(/^\/api\/schedules\/([\w-]+)$/)) && method === 'DELETE') { R.deleteSchedule(m[1]); return json(res, 200, { ok: true }); }
  if (p === '/api/brief') return json(res, 200, await R.brief(Number(url.searchParams.get('h')) || 12));
  if (p === '/api/parte' && method === 'PATCH') { const b = await body(req); saveCfg({ parteHora: /^\d{2}:\d{2}$/.test(b.hora || '') ? b.hora : null }); return json(res, 200, { parteHora: CFG.parteHora }); }
  if (p === '/api/server/procesos') return json(res, 200, await procesosAhora(raicesSesiones()));
  if (p === '/api/server') return json(res, 200, { ...serverReport(url.searchParams.get('rango')), avisos: { termino: aviso('termino'), fallo: aviso('fallo'), servidor: aviso('servidor'), uso: aviso('uso') } });
  if (p === '/api/avisos' && method === 'PATCH') {
    const b = await body(req); const cur = { ...(CFG.avisos || {}) };
    for (const k of ['termino', 'fallo', 'servidor', 'uso']) if (typeof b[k] === 'boolean') cur[k] = b[k];
    saveCfg({ avisos: cur }); return json(res, 200, { ok: true });
  }
  if (p === '/api/ports') {
    const all = await listPorts();
    const roots = [...S.sessions.values()].map((s) => ({ id: s.row.id, cwd: s.row.cwd }));
    const ports = all.map((x) => ({ ...x, sessions: roots.filter((r) => x.cwd && (x.cwd === r.cwd || x.cwd.startsWith(r.cwd + '/'))).map((r) => r.id) }));
    return json(res, 200, { ports, publicPort: CFG.previewPublic || 8451, localPort: PREVIEW_PORT, mainLocal: PORT });
  }
  if (p === '/api/gestor' && method === 'GET') return json(res, 200, estadoGestor());
  if (p === '/api/gestor' && method === 'PATCH') { const b = await body(req); configGestor({ activo: b.activo, modo: b.modo }); return json(res, 200, estadoGestor()); }
  if (p === '/api/limits' && method === 'PATCH') {
    const b = await body(req); const f: any = {};
    const num = (k: string, lo: number, hi: number) => { if (b[k] !== undefined) f[k] = Math.min(hi, Math.max(lo, Number(b[k]) || 0)); };
    num('maxActivas', 1, 12); num('frenoRam', 50, 98); num('paradaRam', 60, 99); num('dormirHoras', 0, 72); num('memoriaSesion', 1, 12);
    saveCfg(f); return json(res, 200, limits());
  }
  if (p === '/api/panic' && method === 'POST') { const b = await body(req); await panic(!!b.closeAll); return json(res, 200, { ok: true }); }
  if (p === '/api/brake' && method === 'DELETE') { releaseBrake(); return json(res, 200, { ok: true }); }
  if (p === '/api/sleep-idle' && method === 'POST') {
    let n = 0;
    for (const s of S.sessions.values()) if (s.alive && s.status === 'idle' && !s.pending.size && !s.bgTasks) { await S.sleepSession(s); n++; }
    return json(res, 200, { slept: n });
  }
  return json(res, 404, { error: 'No existe' });
}

// ---------- tiempo real ----------
type Client = WebSocket & { subs?: Set<string>; viewing?: string | null };
const clients = new Set<Client>();
const send = (c: Client, msg: unknown) => { if (c.readyState === 1) c.send(B.tapar(JSON.stringify(msg))); };
const all = (msg: unknown) => { for (const c of clients) send(c, msg); };
let lastSystem = systemStats();
repararNombres();
function state() {
  return { machine: MACHINE, colors: COLORS, projects: listProjects(), sessions: [...S.sessions.values()].map((s) => s.view()), system: lastSystem, brake: S.brake, update: lastUpdate(), cuotas: cuotasSnapshot(), gasto: gastoSnapshot() };
}
const pushProjects = () => all({ t: 'projects', list: listProjects() });
const pushBatutas = () => all({ t: 'batutas' });
S.bus.on('batutas', pushBatutas);

S.bus.on('sessions', (list) => all({ t: 'sessions', list }));
S.bus.on('items', (id: string, items) => { for (const c of clients) if (c.subs?.has(id)) send(c, { t: 'items', id, items }); });
S.bus.on('borrador', (id: string, text: string | null) => { for (const c of clients) if (c.subs?.has(id)) send(c, { t: 'borrador', id, text }); });
S.bus.on('notice', (s: S.Session, text: string) => all({ t: 'notice', id: s.id, text }));

// ---------- avisos al móvil ----------
/** ¿Alguien tiene esta sesión abierta y a la vista ahora mismo? Entonces no hace falta notificar. */
const watched = (id: string) => [...clients].some((c) => c.viewing === id);
S.bus.on('attention', (s: S.Session, v: any) => { if (!watched(s.id)) push({ title: s.row.name, body: S.titular(v), url: `/#/s/${s.id}`, tag: s.id }); });
const aviso = (k: string) => CFG.avisos?.[k] !== false;
/** Las rutinas de las batutas avisan solo si algo no fue bien. */
const depsRutina: BTT.DepsRutina = {
  texto: (r) => { const s = S.sessions.get(r.id); return s ? [...s.transcript.visible].reverse().find((i) => i.kind === 'assistant')?.text || '' : ''; },
  error: (r) => { const t = S.sessions.get(r.id)?.transcript.visible.at(-1); return t?.kind === 'event' && t.event === 'error'; },
  avisar: (titulo, cuerpo, r) => { if (!watched(r.id) && aviso('fallo')) push({ title: titulo, body: cuerpo, url: `/#/s/${r.id}`, tag: r.id }); },
};
S.bus.on('rutina-fallo', (b: BT.Batuta, t: BT.Tarea, error: string) => { if (aviso('fallo')) push({ title: `${b.nombre}: no he podido empezar «${t.nombre}»`, body: error.slice(0, 180), url: `/#/b/${b.id}`, tag: 'rutina-' + t.id }); });
S.bus.on('finished', (s: S.Session) => {
  if (BTT.alTerminarRutina(s, depsRutina)) return;
  if (s.row.parent_id || watched(s.id)) return; // las hijas informan a su directora
  const vis = s.transcript.visible;
  const tail = vis[vis.length - 1];
  if (tail?.kind === 'event' && tail.event === 'error') {
    if (aviso('fallo')) push({ title: `${s.row.name} ha fallado`, body: String(tail.text || 'El agente devolvió un error').slice(0, 180), url: `/#/s/${s.id}`, tag: s.id });
    return;
  }
  if (!aviso('termino')) return;
  const last = [...vis].reverse().find((i) => i.kind === 'assistant')?.text || '';
  const summary = (last.match(/\*\*Resumen:?\*\*:?\s*([\s\S]+)/)?.[1] || last).replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  setTimeout(() => { if (!watched(s.id) && s.status === 'idle') push({ title: `${s.row.name} ha terminado`, body: summary.slice(0, 180) || 'Listo para que lo revises', url: `/#/s/${s.id}`, tag: s.id }); }, 2000);
});
S.bus.on('brake', (on: boolean, reason: string) => { if (on && /^(La RAM|El Mac)/.test(reason) && aviso('servidor')) push({ title: 'Servidor al límite', body: reason, url: '/#/servidor', tag: 'servidor' }); });
S.bus.on('gestor', (text: string) => { if (aviso('servidor')) push({ title: 'Gestor de memoria', body: text, url: '/#/ajustes/monitor', tag: 'gestor' }); });
S.bus.on('usage', (k: 'h5' | 'd7', v: number, agente = 'claude') => { if (aviso('uso')) push({ title: `Uso de ${agente === 'antigravity' ? 'Antigravity' : 'Claude'} alto`, body: `Llevas el ${Math.round(v)} % ${k === 'h5' ? 'de la ventana de 5 horas' : 'del límite semanal'}.`, url: '/#/servidor', tag: `uso-${agente}-${k}` }); });
S.bus.on('push', (s: S.Session, text: string) => push({ title: s.row.name, body: text, url: `/#/s/${s.id}`, tag: s.id + 'a' }));
startUpdateChecks((u) => all({ t: 'update', update: u }));
onCuotas((cuotas) => { all({ t: 'cuotas', cuotas }); if (cuotas.antigravity) S.checkUsage(cuotas.antigravity.h5, cuotas.antigravity.d7, 'antigravity'); });
iniciarCuotas(() => [...S.sessions.values()].some((s) => s.agent === 'antigravity' && !s.row.provider && s.status !== 'ended'));
onGasto((gasto) => all({ t: 'gasto', gasto }));
iniciarGasto();
iniciarGestor();
startMonitor((st) => { lastSystem = st; all({ t: 'system', system: st, brake: S.brake }); });

const wss = new WebSocketServer({ noServer: true });
const ptyWss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url || '/', BASE);
  const quien = acceso(req);
  if (!quien.ok) { socket.end(quien.espera ? `HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${Math.ceil(quien.espera / 1000)}\r\n\r\n` : 'HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  // Solo la propia Orquesta puede abrir el chat en vivo o una terminal; otra web con tu cookie, no.
  if (crossSite(req)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy(); }
  if (quien.dispositivo) seguirConexion(quien.dispositivo, socket);
  const ms = u.pathname.match(/^\/srv\/([a-z0-9-]+)\/(ws|pty)$/);
  if (ms) {
    const srv = servidor(ms[1]);
    if (!srv) return socket.destroy();
    destino(srv).then((url) => proxyUpgrade(req, socket, head, url, `/srv/${srv.id}`, srv.token)).catch(() => socket.destroy());
    return;
  }
  if (u.pathname === '/ws') return wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  if (u.pathname === '/pty') return ptyWss.handleUpgrade(req, socket, head, (ws) => ptyWss.emit('connection', ws, req));
  socket.destroy();
});

wss.on('connection', (ws: Client) => {
  clients.add(ws); ws.subs = new Set();
  send(ws, { t: 'state', ...state() });
  ws.on('message', (raw) => {
    let msg: any; try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.t === 'sub' && Array.isArray(msg.ids)) {
      const next = new Set<string>(msg.ids);
      for (const id of next) if (!ws.subs!.has(id)) { const s = S.sessions.get(id); if (s) { send(ws, { t: 'snapshot', id, ...S.tramo(S.sessionItems(s)) }); if (s.borrador) send(ws, { t: 'borrador', id, text: s.borrador }); } }
      ws.subs = next;
    }
    if (msg.t === 'zona' && ponerZona(msg.zona)) console.log('zona horaria:', msg.zona);
    if (msg.t === 'ping') send(ws, { t: 'pong' });
    if (msg.t === 'view') ws.viewing = typeof msg.id === 'string' && msg.visible ? msg.id : null;
  });
  const bye = () => clients.delete(ws);
  ws.on('close', bye); ws.on('error', bye);
});

// Terminal: se engancha a la sesión de tmux de Claude Code, o abre una shell en la carpeta del proyecto.
ptyWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
  const u = new URL(req.url || '/', BASE);
  const cols = Math.max(20, Number(u.searchParams.get('cols')) || 100), rows = Math.max(5, Number(u.searchParams.get('rows')) || 30);
  const sid = u.searchParams.get('session'), pid = u.searchParams.get('project'), login = u.searchParams.get('login') as AgentId | null;
  let term: pty.IPty;
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: process.env.LANG || 'es_ES.UTF-8' } as Record<string, string>;
  if (login) {
    // Inicio de sesión de un agente: su propia orden oficial, en una terminal. Las credenciales las guarda él.
    const cmd = AGENTS[login] ? loginCommand(login) : null;
    if (!cmd) { ws.send('\r\n  Ese agente no tiene inicio de sesión por terminal.\r\n'); return ws.close(); }
    term = pty.spawn(cmd[0], cmd.slice(1), { name: 'xterm-256color', cols, rows, cwd: HOME, env: { ...env, NO_BROWSER: '1' } });
    term.onExit(() => { comprobarSesion(login, true).catch(() => {}); });
  } else if (sid) {
    const s = S.sessions.get(sid);
    if (!s || !s.alive) { ws.send('\r\n  La sesión no está abierta.\r\n'); return ws.close(); }
    if (s.isAcp) { ws.send(`\r\n  ${AGENTS[s.agent].label} no corre en una terminal: usa «Shell» para abrir una en el proyecto.\r\n`); return ws.close(); }
    term = pty.spawn('tmux', [...TMUX_ARGS, 'attach-session', '-t', s.row.tmux_name], { name: 'xterm-256color', cols, rows, cwd: s.row.cwd, env });
  } else {
    const proj = pid ? q.project(pid) : null;
    term = pty.spawn(process.env.SHELL || '/bin/bash', ['-l'], { name: 'xterm-256color', cols, rows, cwd: proj?.path || HOME, env });
  }
  term.onData((d) => { if (ws.readyState === 1) ws.send(d); });
  term.onExit(() => { if (ws.readyState === 1) ws.close(); });
  ws.on('message', (raw, isBinary) => {
    const s = String(raw);
    if (!isBinary && s.startsWith('\u0000{')) {
      try { const m = JSON.parse(s.slice(1)); if (m.cols && m.rows) term.resize(Math.max(20, m.cols), Math.max(5, m.rows)); } catch { /* nada */ }
      return;
    }
    term.write(s);
  });
  ws.on('close', () => { try { term.kill(); } catch { /* ya cerrada */ } });
});

prepararTerminal();
S.start();
R.startScheduler();
startPreview();
server.listen(PORT, '127.0.0.1', () => console.log(`Orquesta en ${BASE}`));

// Agente personal (Meta Muse, Instinct…): puerta externa en 127.0.0.1:18112, apagada salvo que la actives en Servidor → Agente personal.
// El túnel (ngrok o Cloudflare) llega desde esta máquina; la app, la terminal y la API siguen solo en Tailscale.
const agentePersonal = crearAgentePersonal({
  db, cfg: () => CFG.externo || {}, guardar: (p) => saveCfg({ externo: { ...(CFG.externo || {}), ...p } }),
  avisar: (p) => { push({ title: 'Conexión pendiente', body: `${p.cliente} (${p.host}) quiere conectarse a tu Orquesta. Código ${p.codigo}.`, url: '/#/servidor', tag: 'externo-' + p.id }).catch(() => {}); all({ t: 'externo' }); },
  proyectos: () => listProjects(),
  deps: {
    proyectos: () => listProjects(),
    permitidos: (cliente) => permitidosDe(CFG.externo || {}, cliente),
    sesiones: () => [...S.sessions.values()].map((s) => ({
      id: s.id, nombre: s.row.name, estado: s.status, origin: s.row.origin, cliente: s.row.origin_client ?? null, proyecto: s.row.project_id,
      ultimoTexto: () => ultimoTexto(S.sessionItems(s)), pendientes: () => [...s.pending.values()].map((p) => p.view), fallo: () => falloDe(S.sessionItems(s)),
    })),
    crear: async (o) => {
      const s = await S.createSession(o);
      S.bus.emit('push', s, 'Nuevo encargo de tu agente personal: revisa el plan cuando esté listo.');
      return { id: s.id, nombre: s.row.name, estado: s.status };
    },
    enviar: async (id, texto) => { const s = S.sessions.get(id); if (s) await S.send(s, texto); },
    modelos: (agente) => modelosVistos(agente).map((m) => m.id),
    conPlan: () => !!CFG.externo?.plan,
  },
});
agentePersonal.sincronizar();
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { server.close(); agentePersonal.cerrar(); process.exit(0); });
