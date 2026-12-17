import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('MCP interno: «resultado» y «estado» leen también a las hijas de Antigravity, Codex u OpenCode', async () => {
  const { SESS_DIR } = await import('../src/config.ts');
  const S = await import('../src/sessions.ts');
  const { ultimoMensaje } = await import('../src/mcp.ts');
  const row: any = {
    id: 'acp-hija-1', project_id: null, parent_id: null, name: 'hija', cwd: '/tmp', token: 't-acp-hija', tmux_name: 'x', created_at: 1,
    transcript_path: null, status: 'idle', model: null, mode: null, statusline: null, last_activity: 1, seen_at: 1, stopped_at: null,
    effort: null, archived: 0, sort: 0, agent: 'antigravity',
  };
  fs.mkdirSync(path.join(SESS_DIR, row.id), { recursive: true });
  fs.writeFileSync(path.join(SESS_DIR, row.id, 'chat.json'), JSON.stringify([
    { id: 'u1', ts: 1, kind: 'user', text: 'Haz X' },
    { id: 'a1', ts: 2, kind: 'assistant', text: 'Hecho: X listo.' },
  ]));
  const s = new S.Session(row);
  assert.equal(ultimoMensaje(s), 'Hecho: X listo.');
});

const filaSesion = (id: string, extra: any = {}): any => ({
  id, project_id: null, parent_id: null, name: id, cwd: '/tmp', token: `t-${id}`, tmux_name: 'x', created_at: 1,
  transcript_path: null, status: 'idle', model: null, mode: null, statusline: null, last_activity: 1, seen_at: 1, stopped_at: null,
  effort: null, archived: 0, sort: 0, ...extra,
});
const rpc = async (s: any, method: string, params: any = {}) => {
  const { handleMcp } = await import('../src/mcp.ts');
  let body = '';
  const res: any = { writeHead() {}, end(b?: string) { body = b || ''; }, on() {}, writableEnded: false };
  await handleMcp(s, { method: 'POST' } as any, res, JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }));
  return JSON.parse(body).result;
};

test('MCP interno: solo las sesiones de una batuta ven y usan su cuaderno', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ nombre: 'Piano', proyectos: ['p1'] });
  const normal = new S.Session(filaSesion('mcp-normal'));
  const deBatuta = new S.Session(filaSesion('mcp-batuta', { batuta_id: b.id }));
  const nombres = async (s: any) => (await rpc(s, 'tools/list')).tools.map((t: any) => t.name);
  assert.ok(!(await nombres(normal)).includes('cuaderno_apuntar'));
  assert.ok((await nombres(deBatuta)).includes('cuaderno_apuntar'));
  const r = await rpc(deBatuta, 'tools/call', { name: 'cuaderno_apuntar', arguments: { nota: 'El disco se llena los domingos' } });
  assert.ok(!r.isError);
  const n = B.notas(b.id);
  assert.equal(n.at(-1)!.texto, 'El disco se llena los domingos');
  const r2 = await rpc(normal, 'tools/call', { name: 'cuaderno_apuntar', arguments: { nota: 'x' } });
  assert.ok(r2.isError);
  await rpc(deBatuta, 'tools/call', { name: 'cuaderno_olvidar', arguments: { id: n.at(-1)!.id } });
  assert.equal(B.notas(b.id).length, n.length - 1);
});

test('sesiones: la vista dice de qué batuta es el trabajo', async () => {
  const S = await import('../src/sessions.ts');
  assert.equal(new S.Session(filaSesion('vista-b', { batuta_id: 'abc12345' })).view().batutaId, 'abc12345');
  assert.equal(new S.Session(filaSesion('vista-n')).view().batutaId, null);
});

test('MCP interno: la batuta lee su cuaderno y sus rutinas recientes', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ nombre: 'Lectora', proyectos: ['p1'] });
  B.apuntar(b.id, 'Nota para leer');
  const yo = new S.Session(filaSesion('mcp-lectora', { batuta_id: b.id }));
  const nombres = (await rpc(yo, 'tools/list')).tools.map((t: any) => t.name);
  assert.ok(nombres.includes('cuaderno_leer') && nombres.includes('rutinas_recientes'));
  const r = await rpc(yo, 'tools/call', { name: 'cuaderno_leer', arguments: {} });
  assert.match(r.content[0].text, /Nota para leer/);
  const ru = await rpc(yo, 'tools/call', { name: 'rutinas_recientes', arguments: {} });
  assert.ok(!ru.isError);
});

test('sesiones: el historial se manda por tramos, lo último primero', async () => {
  const { tramo } = await import('../src/sessions.ts');
  const items = Array.from({ length: 1000 }, (_, i) => ({ id: `i${i}` })) as any[];
  const a = tramo(items);
  assert.equal(a.items.length, 300); assert.equal(a.items[0].id, 'i700'); assert.equal(a.antes, 700);
  const b = tramo(items, 'i700');
  assert.equal(b.items.at(-1).id, 'i699'); assert.equal(b.items.length, 300); assert.equal(b.antes, 400);
  const c = tramo(items, 'i100');
  assert.equal(c.items.length, 100); assert.equal(c.antes, 0);
  const corto = tramo(items.slice(0, 350));
  assert.equal(corto.items.length, 350); assert.equal(corto.antes, 0);
});

test('MCP interno: el chat de una batuta lanza hijas en sus proyectos, en el proyecto de la carpeta y con rama propia si hay git', async () => {
  const { q } = await import('../src/db.ts');
  const B = await import('../src/batutas.ts');
  const S = await import('../src/sessions.ts');
  const { opcionesDeHija } = await import('../src/mcp.ts');
  const base = fs.mkdtempSync(path.join(process.env.ORQ_DATA!, 'hijas-'));
  const dirA = path.join(base, 'leads'), dirB = path.join(base, 'web'), fuera = path.join(base, 'otro');
  for (const d of [dirA, dirB, fuera]) fs.mkdirSync(d);
  const pa = { id: 'hp-a', name: 'leads', path: dirA, icon: 'folder', color: 'blue', sort: 1, collapsed: 0, created_at: 1 };
  const pb = { ...pa, id: 'hp-b', name: 'web', path: dirB };
  const pf = { ...pa, id: 'hp-f', name: 'otro', path: fuera };
  for (const p of [pa, pb, pf]) q.insertProject(p as any);
  const b = B.guardarBatuta({ nombre: 'Lanzadora', proyectos: ['hp-a', 'hp-b'] });
  const chat = new S.Session(filaSesion('chat-lanza', { batuta_id: b.id, project_id: 'hp-a', cwd: dirA, model: 'opus', mode: 'acceptEdits' }));
  const o = opcionesDeHija(chat, { nombre: 'Arreglo', tarea: 'Arregla el login', carpeta: dirB });
  assert.equal(o.projectId, 'hp-b', 'la hija se ve en Proyectos dentro del proyecto donde trabaja');
  assert.equal(o.cwd, dirB);
  assert.equal(o.parentId, chat.id);
  assert.equal(o.branch, 'auto', 'rama propia si es un repositorio git');
  assert.equal(o.batutaId, undefined, 'es una sesión normal de código, no un trabajo de la batuta');
  assert.equal(opcionesDeHija(chat, { nombre: 'x', tarea: 'x' }).projectId, 'hp-a', 'sin carpeta, su proyecto principal');
  assert.equal(opcionesDeHija(chat, { nombre: 'x', tarea: 'x', rama_propia: false }).branch, false);
  assert.throws(() => opcionesDeHija(chat, { nombre: 'x', tarea: 'x', carpeta: fuera }), /tus proyectos/);
  // Por MCP, el error llega como error de herramienta y no se crea nada.
  const antes = S.sessions.size;
  const r = await rpc(chat, 'tools/call', { name: 'crear_sesion', arguments: { nombre: 'x', tarea: 'x', carpeta: fuera } });
  assert.ok(r.isError);
  assert.equal(S.sessions.size, antes);
  // Una sesión normal que lanza una hija en la carpeta de otro proyecto la deja en ese proyecto.
  const normal = new S.Session(filaSesion('dir-normal', { project_id: 'hp-a', cwd: dirA }));
  assert.equal(opcionesDeHija(normal, { nombre: 'x', tarea: 'x', carpeta: path.join(dirB) }).projectId, 'hp-b');
  assert.equal(opcionesDeHija(normal, { nombre: 'x', tarea: 'x' }).projectId, 'hp-a');
  assert.equal(opcionesDeHija(normal, { nombre: 'x', tarea: 'x' }).branch, false);
});

test('sesiones: los avisos de las hijas al chat de una batuta esperan a que acabe de hablar con el usuario', async () => {
  const S = await import('../src/sessions.ts');
  assert.equal(S.comoAvisar(new S.Session(filaSesion('aviso-chat', { batuta_id: 'b1' }))), 'cola');
  assert.equal(S.comoAvisar(new S.Session(filaSesion('aviso-dir'))), 'ahora');
});

test('sesiones: cuando una hija de una batuta se queda esperando al usuario, la batuta recibe un aviso claro', async () => {
  const S = await import('../src/sessions.ts');
  const chat = new S.Session(filaSesion('espera-chat', { batuta_id: 'b1' }));
  const hija = new S.Session(filaSesion('espera-hija-1234', { parent_id: chat.id, name: 'Arreglo del login', status: 'needs_you' }));
  hija.pending.set('r1', { view: { reqId: 'r1', kind: 'permission', tool: 'Bash', input: { command: 'npm install', description: 'Instalar dependencias' } }, payload: {} });
  const t = S.avisoDeEspera(hija)!;
  assert.match(t, /^\[Orquesta\] La sesión hija «Arreglo del login» \(espera-h\)/);
  assert.match(t, /te necesita/);
  assert.match(t, /Instalar dependencias/);
  assert.match(t, /usuario/);
  hija.pending.clear();
  assert.equal(S.avisoDeEspera(hija), null, 'si ya no espera nada, no hay aviso');
  assert.equal(S.titular({ kind: 'secreto', input: { nombre: 'STRIPE_KEY' } }), 'Necesita un secreto: STRIPE_KEY');
  assert.equal(S.titular({ kind: 'question', input: { questions: [{ question: '¿Qué color?' }] } }), '¿Qué color?');
});

test('MCP interno: la batuta crea, cambia, lista y borra sus propias rutinas', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ nombre: 'Agenda', proyectos: ['p1'] });
  const otra = B.guardarBatuta({ nombre: 'Ajena', proyectos: ['p1'] });
  const ajena = B.guardarTarea({ batuta_id: otra.id, nombre: 'De otra', encargo: 'x', days: '1', time: '08:00' });
  const yo = new S.Session(filaSesion('mcp-agenda', { batuta_id: b.id }));
  const normal = new S.Session(filaSesion('mcp-agenda-normal'));
  const nombres = (await rpc(yo, 'tools/list')).tools.map((t: any) => t.name);
  for (const n of ['rutinas_programadas', 'rutina_guardar', 'rutina_borrar']) assert.ok(nombres.includes(n), n);
  assert.ok(!(await rpc(normal, 'tools/list')).tools.some((t: any) => t.name === 'rutina_guardar'));

  const r = await rpc(yo, 'tools/call', { name: 'rutina_guardar', arguments: { nombre: 'Informe semanal', encargo: 'Haz el informe', dias: ['lunes'], hora: '9:00' } });
  assert.ok(!r.isError, r.content?.[0]?.text);
  // Contesta con palabras, dice la próxima vez y que, con estos permisos, se parará a pedirlos.
  assert.match(r.content[0].text, /cada lunes a las 09:00/);
  assert.match(r.content[0].text, /Próxima vez: lunes/);
  assert.match(r.content[0].text, /Trabaja sola/);
  // Otra con el mismo nombre sería un duplicado: le dice cuál cambiar.
  const doble = await rpc(yo, 'tools/call', { name: 'rutina_guardar', arguments: { nombre: 'informe semanal', encargo: 'Otro', dias: ['martes'], hora: '9:00' } });
  assert.ok(doble.isError);
  assert.match(doble.content[0].text, new RegExp(B.tareas(b.id)[0].id));
  let ts = B.tareas(b.id);
  assert.equal(ts.length, 1);
  assert.deepEqual({ n: ts[0].nombre, d: ts[0].days, h: ts[0].time, on: ts[0].enabled }, { n: 'Informe semanal', d: '1', h: '09:00', on: 1 });

  // Cambiarla: solo lo que se pasa; lo demás se queda.
  await rpc(yo, 'tools/call', { name: 'rutina_guardar', arguments: { id: ts[0].id, dias: 'lunes, miércoles y viernes', activa: false } });
  ts = B.tareas(b.id);
  assert.deepEqual({ n: ts[0].encargo, d: ts[0].days, h: ts[0].time, on: ts[0].enabled }, { n: 'Haz el informe', d: '1,3,5', h: '09:00', on: 0 });

  const lista = await rpc(yo, 'tools/call', { name: 'rutinas_programadas', arguments: {} });
  assert.match(lista.content[0].text, /Informe semanal/);
  assert.doesNotMatch(lista.content[0].text, /De otra/);

  // No toca las de otra batuta.
  assert.ok((await rpc(yo, 'tools/call', { name: 'rutina_guardar', arguments: { id: ajena.id, nombre: 'Robada' } })).isError);
  assert.ok((await rpc(yo, 'tools/call', { name: 'rutina_borrar', arguments: { id: ajena.id } })).isError);
  assert.equal(B.tareas(otra.id)[0].nombre, 'De otra');

  await rpc(yo, 'tools/call', { name: 'rutina_borrar', arguments: { id: ts[0].id } });
  assert.equal(B.tareas(b.id).length, 0);
});

test('MCP interno: la batuta crea, cambia, lista y borra sus propias skills', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ nombre: 'Clave', proyectos: ['p1'] });
  const otra = B.guardarBatuta({ nombre: 'Clave ajena', proyectos: ['p1'] });
  B.guardarSkill(otra.id, { nombre: 'de-otra', descripcion: 'No es mía', contenido: 'x' });
  const yo = new S.Session(filaSesion('mcp-clave', { batuta_id: b.id }));
  const normal = new S.Session(filaSesion('mcp-clave-normal'));
  const nombres = (await rpc(yo, 'tools/list')).tools.map((t: any) => t.name);
  for (const n of ['skills_propias', 'skill_guardar', 'skill_borrar']) assert.ok(nombres.includes(n), n);
  assert.ok(!(await rpc(normal, 'tools/list')).tools.some((t: any) => t.name === 'skill_guardar'));

  const r = await rpc(yo, 'tools/call', { name: 'skill_guardar', arguments: { nombre: 'publicar-blog', descripcion: 'Publicar un artículo del blog', contenido: '1. Lee docs/seo/BLOG.md' } });
  assert.ok(!r.isError, r.content?.[0]?.text);
  assert.deepEqual(B.skills(b.id).map((x) => x.nombre), ['publicar-blog']);
  assert.match(B.skills(b.id)[0].contenido, /BLOG\.md/);

  const mal = await rpc(yo, 'tools/call', { name: 'skill_guardar', arguments: { nombre: '../fuera', descripcion: 'x', contenido: 'x' } });
  assert.ok(mal.isError, 'el nombre no sale de su carpeta');

  const lista = await rpc(yo, 'tools/call', { name: 'skills_propias', arguments: {} });
  assert.match(lista.content[0].text, /publicar-blog/);
  assert.doesNotMatch(lista.content[0].text, /de-otra/);

  await rpc(yo, 'tools/call', { name: 'skill_borrar', arguments: { nombre: 'publicar-blog' } });
  assert.equal(B.skills(b.id).length, 0);
  assert.equal(B.skills(otra.id).length, 1, 'no toca las de otra batuta');
});

test('MCP interno: «archivar» quita de la lista a las hijas (y a sus nietas), no solo cierra su agente', async () => {
  const S = await import('../src/sessions.ts');
  const { q } = await import('../src/db.ts');
  const alta = (id: string, parent: string | null) => {
    const row = filaSesion(id, { status: 'ended', parent_id: parent });
    q.insertSession(row);
    const s = new S.Session(row);
    S.sessions.set(id, s);
    return s;
  };
  const madre = alta('arch-madre', null), otra = alta('arch-otra', null);
  alta('arch-h1', 'arch-madre'); alta('arch-nieta', 'arch-h1'); alta('arch-h2', 'arch-madre'); alta('arch-h3', 'arch-madre');
  const nombres = (await rpc(madre, 'tools/list')).tools.map((t: any) => t.name);
  assert.ok(nombres.includes('archivar'));
  const llamar = (s: any, args: any) => rpc(s, 'tools/call', { name: 'archivar', arguments: args });

  assert.ok((await llamar(otra, { id: 'arch-h1' })).isError, 'solo tus hijas');
  assert.ok((await llamar(madre, {})).isError, 'sin id ni todas no hace nada');
  assert.ok(!(await llamar(madre, { id: 'arch-h1' })).isError);
  assert.equal(S.sessions.has('arch-h1'), false);
  assert.equal(S.sessions.has('arch-nieta'), false);
  assert.equal(q.session('arch-h1')!.archived, 1);
  assert.equal(S.sessions.has('arch-h2'), true);

  assert.ok(!(await llamar(madre, { todas: true })).isError);
  assert.deepEqual([S.sessions.has('arch-h2'), S.sessions.has('arch-h3'), S.sessions.has('arch-madre'), S.sessions.has('arch-otra')], [false, false, true, true]);
});
