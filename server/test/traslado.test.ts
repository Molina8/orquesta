// Mover sesiones entre dos máquinas y llevar los proyectos de una a otra: dos motores de verdad, cada uno con su carpeta personal.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { arrancarMotor, type Motor } from './motor.ts';

type Lado = { m: Motor; token: string; casa: string };
let servidor: Lado, mac: Lado;
const git = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', ...a], { encoding: 'utf8' }).trim();
async function pedir(l: Lado, ruta: string, body?: unknown, method = body ? 'POST' : 'GET') {
  const crudo = body instanceof Uint8Array;
  const r = await fetch(l.m.url + ruta, { method, headers: { Authorization: `Bearer ${l.token}`, ...(body && !crudo ? { 'Content-Type': 'application/json' } : {}) }, body: body ? (crudo ? body : JSON.stringify(body)) as BodyInit : undefined });
  return { estado: r.status, r };
}
async function api(l: Lado, ruta: string, body?: unknown, method?: string) {
  const { estado, r } = await pedir(l, ruta, body, method), j: any = await r.json();
  if (estado >= 400) throw new Error(`${estado} ${j.error}`);
  return j;
}
/** Lo que hace la app: baja el paquete por partes de un lado y lo sube al otro. */
async function llevar(de: Lado, a: Lado, paquete: { id: string; bytes: number; sha256: string }, parte = 700) {
  const e = await api(a, '/api/traslados/entrada', { bytes: paquete.bytes, sha256: paquete.sha256 });
  for (let i = 0; i < paquete.bytes; i += parte) {
    const { r } = await pedir(de, `/api/traslados/${paquete.id}/archivo`), b = new Uint8Array(await r.arrayBuffer()).subarray(i, i + parte);
    await api(a, `/api/traslados/${e.id}?desde=${i}`, b, 'PUT');
  }
  return e.id as string;
}
async function llevarProyecto(de: Lado, a: Lado, id: string, tiene: string[] = []) {
  const p = await api(de, '/api/traslados', { proyecto: id, tiene });
  return api(a, `/api/traslados/${await llevar(de, a, p)}/recibir`, {});
}
async function mover(de: Lado, a: Lado, id: string, nombres: [string, string]) {
  const p = await api(de, '/api/traslados', { sesion: id });
  const e = await llevar(de, a, p);
  await api(a, `/api/traslados/${e}/recibir`, { de: nombres[0], a: nombres[1] });
  await api(de, `/api/traslados/${p.id}/confirmar`, { a: nombres[1] });
  return api(a, `/api/traslados/${e}/activar`, {});
}
const sesiones = async (l: Lado) => (await api(l, '/api/state')).sessions as any[];
const convers = (l: Lado, cwd: string, id: string) => path.join(l.casa, 'claude', fs.realpathSync(cwd).replace(/[^a-zA-Z0-9]/g, '-'), id + '.jsonl');
function charla(l: Lado, s: { id: string; cwd: string }, textos: string[]) {
  const f = convers(l, s.cwd, s.id);
  fs.mkdirSync(path.join(f.slice(0, -6), 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(f.slice(0, -6), 'subagents', 'a.jsonl'), JSON.stringify({ cwd: s.cwd, type: 'user' }) + '\n');
  fs.writeFileSync(f, textos.map((t, i) => JSON.stringify({ type: 'user', uuid: `u${i}`, timestamp: new Date(1e12 + i).toISOString(), cwd: s.cwd, message: { role: 'user', content: t } })).join('\n') + '\n');
}

const ejemplo = (f: string) => Object.keys(JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../api/contrato', f + '.json'), 'utf8'))).sort();
let tienda: any;
before(async () => {
  const lado = async (): Promise<Lado> => {
    const m = await arrancarMotor();
    const d: any = await (await fetch(m.url + '/api/dispositivos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: m.clave, nombre: 'Prueba' }) })).json();
    const l = { m, token: d.token, casa: path.dirname(m.datos) };
    await api(l, '/api/panic', {}); // con el freno puesto, las sesiones se crean sin abrir ningún agente
    return l;
  };
  [servidor, mac] = await Promise.all([lado(), lado()]);
  tienda = await api(servidor, '/api/projects', { name: 'Tienda', icon: 'cart', color: 'green' });
  fs.writeFileSync(path.join(tienda.path, '.gitignore'), '.env\nnode_modules\n');
  fs.writeFileSync(path.join(tienda.path, 'precios.txt'), 'uno\n');
  fs.writeFileSync(path.join(tienda.path, 'viejo.txt'), 'x\n');
  fs.writeFileSync(path.join(tienda.path, '.env'), 'CLAVE=1\n');
  git(tienda.path, 'add', '-A'); git(tienda.path, 'commit', '-qm', 'Primero');
  git(tienda.path, 'remote', 'add', 'origin', 'https://ana:secreto@github.com/ana/tienda.git');
});
after(async () => { await Promise.all([servidor?.m.parar(), mac?.m.parar()]); });

test('un proyecto llega con el mismo identificador, a la carpeta de proyectos, con su historia y su .env', async () => {
  const antes = await api(servidor, '/api/traslados');
  assert.equal(antes.formato, 1);
  const mio = antes.proyectos.find((p: any) => p.id === tienda.id);
  assert.equal(mio.ruta, '~/proyectos/tienda'); assert.equal(mio.commit, git(tienda.path, 'rev-parse', 'HEAD'));
  assert.deepEqual(Object.keys(await api(servidor, '/api/traslados', { proyecto: tienda.id })).sort(), ejemplo('traslados-paquete'));
  const r = await llevarProyecto(servidor, mac, tienda.id), { proyecto } = r;
  assert.deepEqual(Object.keys(r).sort(), ejemplo('traslados-recibir'));
  assert.equal(proyecto.id, tienda.id); assert.equal(proyecto.name, 'Tienda'); assert.equal(proyecto.icon, 'cart'); assert.equal(proyecto.color, 'green');
  assert.equal(proyecto.path, path.join(mac.casa, 'proyectos', 'tienda'));
  assert.equal(git(proyecto.path, 'rev-parse', 'HEAD'), mio.commit);
  assert.equal(git(proyecto.path, 'branch', '--show-current'), 'main');
  assert.equal(git(proyecto.path, 'status', '--porcelain'), '');
  assert.equal(fs.readFileSync(path.join(proyecto.path, '.env'), 'utf8'), 'CLAVE=1\n');
  assert.equal(git(proyecto.path, 'remote', 'get-url', 'origin'), 'https://github.com/ana/tienda.git'); // las claves no viajan
  assert.ok((await api(mac, '/api/state')).projects.some((p: any) => p.id === tienda.id));
});

test('al ponerlo al día solo avanza si no hay nada propio, y nunca lo pisa', async () => {
  const alli = path.join(mac.casa, 'proyectos', 'tienda'), tiene = [git(alli, 'rev-parse', 'HEAD')];
  fs.writeFileSync(path.join(tienda.path, 'precios.txt'), 'uno\ndos\n'); git(tienda.path, 'commit', '-qam', 'Segundo');
  assert.equal((await llevarProyecto(servidor, mac, tienda.id, tiene)).como, 'avanzado');
  assert.equal(fs.readFileSync(path.join(alli, 'precios.txt'), 'utf8'), 'uno\ndos\n');
  assert.equal((await llevarProyecto(servidor, mac, tienda.id, [git(alli, 'rev-parse', 'HEAD')])).como, 'igual');
  // Con un commit propio en el Mac y otro en el servidor, el del Mac se queda como está.
  fs.writeFileSync(path.join(alli, 'mac.txt'), 'm\n'); git(alli, 'add', '-A'); git(alli, 'commit', '-qm', 'Del Mac');
  const propio = git(alli, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(tienda.path, 'precios.txt'), 'uno\ndos\ntres\n'); git(tienda.path, 'commit', '-qam', 'Tercero');
  assert.equal((await llevarProyecto(servidor, mac, tienda.id, tiene)).como, 'aparte');
  assert.equal(git(alli, 'rev-parse', 'HEAD'), propio);
});

test('una carpeta que ya estaba en el Mac y es de otra cosa no se toca', async () => {
  const p = await api(servidor, '/api/projects', { name: 'Notas' });
  fs.writeFileSync(path.join(p.path, 'a.txt'), 'a'); git(p.path, 'add', '-A'); git(p.path, 'commit', '-qm', 'a');
  const mia = path.join(mac.casa, 'proyectos', 'notas');
  fs.mkdirSync(mia, { recursive: true }); fs.writeFileSync(path.join(mia, 'mio.txt'), 'mío');
  const { proyecto } = await llevarProyecto(servidor, mac, p.id);
  assert.equal(proyecto.path, mia + '-2');
  assert.deepEqual(fs.readdirSync(mia), ['mio.txt']);
});

/** Un repositorio con un commit, suelto en la carpeta personal, y su proyecto. */
async function suelto(l: Lado, nombre: string) {
  const dir = path.join(l.casa, nombre);
  fs.mkdirSync(dir); git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), nombre); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', nombre);
  return api(l, '/api/projects', { path: dir });
}
/** Como lo dejaba la 1.33.0: en la misma ruta que en el servidor. */
async function copiadoAntes(l: Lado, p: any) {
  const dir = path.join(l.casa, path.basename(p.path)), sha = git(p.path, 'rev-parse', 'HEAD');
  fs.mkdirSync(dir); git(dir, 'init', '-q', '-b', 'main'); git(dir, 'fetch', '-q', p.path, 'main:refs/orquesta/x');
  git(dir, 'update-ref', 'refs/heads/main', sha); git(dir, 'reset', '-q', '--hard', sha); git(dir, 'update-ref', '-d', 'refs/orquesta/x');
  return api(l, '/api/projects', { path: dir });
}
const proyectoDe = async (l: Lado, id: string) => (await api(l, '/api/state')).projects.find((p: any) => p.id === id);

test('todos van a la carpeta de proyectos, también los que en el servidor están sueltos en la carpeta personal', async () => {
  const p = await suelto(servidor, 'taller-web'), { proyecto } = await llevarProyecto(servidor, mac, p.id);
  assert.equal(proyecto.path, path.join(mac.casa, 'proyectos', 'taller-web'));
  assert.ok(!fs.existsSync(path.join(mac.casa, 'taller-web')));
});

test('si en la carpeta de proyectos ya está ese repositorio, se usa ese; y si ya era un proyecto, no sale dos veces', async () => {
  const p = await suelto(servidor, 'recetas'), mia = path.join(mac.casa, 'proyectos', 'recetas');
  execFileSync('git', ['clone', '-q', p.path, mia]);
  const ya = await api(mac, '/api/projects', { path: mia }), s = await api(mac, '/api/sessions', { projectId: ya.id, name: 'Sopa' });
  const { proyecto } = await llevarProyecto(servidor, mac, p.id), estado = await api(mac, '/api/state');
  assert.equal(proyecto.id, p.id); assert.equal(proyecto.path, mia);
  assert.deepEqual(estado.projects.filter((x: any) => x.path === mia).map((x: any) => x.id), [p.id]);
  assert.equal(estado.sessions.find((x: any) => x.id === s.id).projectId, p.id);
});

test('los que se copiaron sueltos se recogen en la carpeta de proyectos, con sus sesiones y sus ramas', async () => {
  const p = await copiadoAntes(mac, await suelto(servidor, 'huerto')), nueva = path.join(mac.casa, 'proyectos', 'huerto');
  const dentro = await api(mac, '/api/sessions', { projectId: p.id, name: 'Riego', branch: false }), rama = await api(mac, '/api/sessions', { projectId: p.id, name: 'Semillas', branch: true });
  assert.equal(dentro.cwd, p.path); assert.ok(rama.cwd.includes('/ramas/'));
  charla(mac, dentro, ['hola huerto']);
  // Lo que apunta el motor cuando Claude Code empieza a escribirla.
  const db = new DatabaseSync(path.join(mac.m.datos, 'orquesta.db')); db.prepare('UPDATE sessions SET transcript_path = ? WHERE id = ?').run(convers(mac, dentro.cwd, dentro.id), dentro.id); db.close();
  fs.writeFileSync(path.join(p.path, 'mio.txt'), 'sin commit');
  // Hasta que no se elige una carpeta, no se mueve nada.
  assert.equal((await api(mac, '/api/traslados')).carpeta.elegida, false); assert.ok(fs.existsSync(p.path));
  assert.deepEqual(await api(mac, '/api/traslados/carpeta', { ruta: '~/proyectos' }), { ruta: '~/proyectos', elegida: true, quedan: [] });
  const r = await api(mac, '/api/traslados');
  assert.equal(r.proyectos.find((x: any) => x.id === p.id).ruta, '~/proyectos/huerto');
  assert.equal((await proyectoDe(mac, p.id)).path, nueva);
  assert.ok(!fs.existsSync(p.path)); assert.equal(fs.readFileSync(path.join(nueva, 'mio.txt'), 'utf8'), 'sin commit');
  const s = (await sesiones(mac)).find((x) => x.id === dentro.id);
  assert.equal(s.cwd, nueva); assert.ok(fs.existsSync(convers(mac, nueva, dentro.id)));
  let leida = ''; for (let i = 0; i < 40 && !leida.includes('hola huerto'); i++) { await new Promise((r) => setTimeout(r, 100)); leida = JSON.stringify(await api(mac, `/api/sessions/${dentro.id}/mensajes`)); }
  assert.match(leida, /hola huerto/);
  // La rama propia sigue funcionando, y a partir de la carpeta nueva.
  assert.equal(git(rama.cwd, 'status', '--porcelain'), '');
  assert.equal(fs.realpathSync(git(rama.cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir')), fs.realpathSync(path.join(nueva, '.git')));
});

test('al recogerlos no se toca lo que no copió Orquesta, ni se pisa lo que ya hay', async () => {
  const propio = await suelto(mac, 'mis-cosas'), clon = path.join(mac.casa, 'clonado');
  execFileSync('git', ['clone', '-q', propio.path, clon]); const c = await api(mac, '/api/projects', { path: clon });
  const otra = await copiadoAntes(mac, await suelto(servidor, 'coro')); // en su sitio ya hay una carpeta que es de otra cosa
  fs.mkdirSync(path.join(mac.casa, 'proyectos', 'coro')); fs.writeFileSync(path.join(mac.casa, 'proyectos', 'coro', 'letra.txt'), 'la');
  const orig = await suelto(servidor, 'app'), igual = await copiadoAntes(mac, orig), mia = path.join(mac.casa, 'proyectos', 'app'); // y aquí, el mismo repositorio
  execFileSync('git', ['clone', '-q', orig.path, mia]); fs.writeFileSync(path.join(mia, 'a.txt'), 'a medias');
  await api(mac, '/api/traslados');
  assert.equal((await proyectoDe(mac, propio.id)).path, propio.path); assert.equal((await proyectoDe(mac, c.id)).path, clon);
  assert.equal((await proyectoDe(mac, otra.id)).path, path.join(mac.casa, 'proyectos', 'coro-2'));
  assert.deepEqual(fs.readdirSync(path.join(mac.casa, 'proyectos', 'coro')), ['letra.txt']);
  assert.equal((await proyectoDe(mac, igual.id)).path, mia); assert.ok(!fs.existsSync(igual.path));
  assert.equal(fs.readFileSync(path.join(mia, 'a.txt'), 'utf8'), 'a medias');
});

test('si la carpeta de un proyecto copiado ya no está, se vuelve a copiar en la de proyectos, con sus chats', async () => {
  const orig = await suelto(servidor, 'vivero'), { proyecto } = await llevarProyecto(servidor, mac, orig.id), nueva = path.join(mac.casa, 'proyectos', 'vivero');
  // Copiado por la 1.33.0 en otro sitio, y borrado a mano.
  const vieja = path.join(mac.casa, 'vivero'); fs.renameSync(proyecto.path, vieja);
  const db = new DatabaseSync(path.join(mac.m.datos, 'orquesta.db')); db.prepare('UPDATE projects SET path = ? WHERE id = ?').run(vieja, orig.id); db.close();
  const s = await api(mac, '/api/sessions', { projectId: orig.id, name: 'Esquejes', branch: false }); assert.equal(s.cwd, vieja);
  charla(mac, s, ['hola vivero']); fs.rmSync(vieja, { recursive: true });
  const r = await llevarProyecto(servidor, mac, orig.id);
  assert.equal(r.proyecto.id, orig.id); assert.equal(r.proyecto.path, nueva); assert.equal(fs.readFileSync(path.join(nueva, 'a.txt'), 'utf8'), 'vivero');
  assert.equal((await proyectoDe(mac, orig.id)).path, nueva);
  assert.equal((await sesiones(mac)).find((x) => x.id === s.id).cwd, nueva); assert.ok(fs.existsSync(convers(mac, nueva, s.id)));
  assert.equal((await llevarProyecto(servidor, mac, orig.id)).como, 'igual');
});

test('si has movido tú la carpeta a la de proyectos, se usa esa, con lo que tenga y sus ramas', async () => {
  const orig = await suelto(servidor, 'acuario'), p = await copiadoAntes(mac, orig), nueva = path.join(mac.casa, 'proyectos', 'acuario');
  const db = new DatabaseSync(path.join(mac.m.datos, 'orquesta.db')); db.prepare('UPDATE projects SET id = ? WHERE id = ?').run(orig.id, p.id); db.close();
  const rama = await api(mac, '/api/sessions', { projectId: orig.id, name: 'Peces', branch: true });
  fs.writeFileSync(path.join(p.path, 'mio.txt'), 'sin commit'); fs.renameSync(p.path, nueva);
  const r = await llevarProyecto(servidor, mac, orig.id);
  assert.equal(r.proyecto.path, nueva); assert.equal(fs.readFileSync(path.join(nueva, 'mio.txt'), 'utf8'), 'sin commit');
  assert.equal(git(rama.cwd, 'status', '--porcelain'), '');
  assert.ok(!fs.existsSync(nueva + '-2'));
  const otra = new DatabaseSync(path.join(mac.m.datos, 'orquesta.db'), { readOnly: true }), fila: any = otra.prepare('SELECT rama FROM sessions WHERE id = ?').get(rama.id); otra.close();
  assert.equal(JSON.parse(fila.rama).root, nueva);
});

test('si queda la carpeta pero ya no usa git, se copia aparte y lo que queda no se toca', async () => {
  const orig = await suelto(servidor, 'desvan'), { proyecto } = await llevarProyecto(servidor, mac, orig.id);
  fs.rmSync(path.join(proyecto.path, '.git'), { recursive: true }); fs.writeFileSync(path.join(proyecto.path, 'mio.txt'), 'mío');
  const r = await llevarProyecto(servidor, mac, orig.id);
  assert.equal(r.proyecto.path, proyecto.path + '-2'); assert.equal(fs.readFileSync(path.join(proyecto.path, 'mio.txt'), 'utf8'), 'mío');
});

test('se puede elegir una carpeta de otro disco, y se llevan ahí todos los de Orquesta con sus chats', { skip: !fs.existsSync('/dev/shm') && 'sin otro disco' }, async () => {
  const disco = fs.mkdtempSync('/dev/shm/orquesta-disco-'), nueva = path.join(disco, 'Proyectos');
  try {
    const antes = (await api(mac, '/api/state')).projects, huerto = antes.find((p: any) => p.name === 'huerto'), propio = antes.find((p: any) => p.name === 'mis-cosas');
    const s = (await sesiones(mac)).find((x) => x.name === 'Riego'), rama = (await sesiones(mac)).find((x) => x.name === 'Semillas');
    for (const [ruta, dice] of [['~', /carpeta personal/], [mac.m.datos, /por dentro/], [huerto.path, /es un proyecto/], ['', /Falta/], ['/proc/nada', /No se puede escribir/]] as const) await assert.rejects(api(mac, '/api/traslados/carpeta', { ruta }), dice);
    assert.equal((await proyectoDe(mac, huerto.id)).path, huerto.path);
    const r = await api(mac, '/api/traslados/carpeta', { ruta: nueva });
    assert.deepEqual(r, { ruta: nueva, elegida: true, quedan: [] });
    assert.equal((await proyectoDe(mac, huerto.id)).path, path.join(nueva, 'huerto')); assert.ok(!fs.existsSync(huerto.path));
    assert.equal(fs.readFileSync(path.join(nueva, 'huerto', 'mio.txt'), 'utf8'), 'sin commit');
    assert.equal((await sesiones(mac)).find((x) => x.id === s.id).cwd, path.join(nueva, 'huerto')); assert.ok(fs.existsSync(convers(mac, path.join(nueva, 'huerto'), s.id)));
    assert.equal(git(rama.cwd, 'status', '--porcelain'), '');
    assert.equal((await proyectoDe(mac, propio.id)).path, propio.path);
    // Lo que llega después y los proyectos nuevos, también ahí.
    assert.equal((await llevarProyecto(servidor, mac, (await suelto(servidor, 'faro')).id)).proyecto.path, path.join(nueva, 'faro'));
    assert.equal((await api(mac, '/api/projects', { name: 'Uno nuevo' })).path, path.join(nueva, 'uno-nuevo'));
  } finally { await api(mac, '/api/traslados/carpeta', { ruta: '~/proyectos' }); fs.rmSync(disco, { recursive: true, force: true }); }
  assert.ok(fs.existsSync(path.join(mac.casa, 'proyectos', 'uno-nuevo', '.git')), 'y se puede volver a la de antes');
});

test('una sesión con rama va al Mac con su conversación y lo que tenía sin commit, y vuelve', async () => {
  const s = await api(servidor, '/api/sessions', { projectId: tienda.id, name: 'Precios', branch: true, mode: 'auto', model: 'opus' });
  fs.writeFileSync(path.join(s.cwd, 'nuevo.txt'), 'n\n'); fs.rmSync(path.join(s.cwd, 'viejo.txt')); fs.appendFileSync(path.join(s.cwd, 'precios.txt'), 'cuatro\n');
  const adj = path.join(servidor.m.datos, 'adjuntos', s.id.slice(0, 8)); fs.mkdirSync(adj, { recursive: true }); fs.writeFileSync(path.join(adj, 'foto.png'), 'png');
  charla(servidor, s, ['Hola', `[Imagen adjunta: ${adj}/foto.png]`]);
  const estado = git(s.cwd, 'status', '--porcelain');

  const n = await mover(servidor, mac, s.id, ['taller', 'Este Mac']);
  assert.equal(n.id, s.id); assert.equal(n.name, 'Precios'); assert.equal(n.mode, 'auto'); assert.equal(n.model, 'opus'); assert.equal(n.projectId, tienda.id);
  assert.ok(n.cwd.startsWith(path.join(mac.m.datos, 'ramas')), n.cwd);
  assert.equal(n.rama.branch, s.rama.branch);
  assert.deepEqual(n.mudanzas.map((x: any) => [x.de, x.a]), [['taller', 'Este Mac']]);
  assert.equal(git(n.cwd, 'status', '--porcelain'), estado);
  assert.equal(fs.readFileSync(path.join(n.cwd, 'precios.txt'), 'utf8'), 'uno\ndos\ntres\ncuatro\n');
  assert.equal(fs.readFileSync(path.join(n.cwd, '.env'), 'utf8'), 'CLAVE=1\n');
  const lineas = fs.readFileSync(convers(mac, n.cwd, s.id), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lineas.map((l) => l.cwd), [fs.realpathSync(n.cwd), fs.realpathSync(n.cwd)]);
  assert.equal(lineas[1].message.content, `[Imagen adjunta: ${mac.m.datos}/adjuntos/${s.id.slice(0, 8)}/foto.png]`);
  assert.equal(JSON.parse(fs.readFileSync(path.join(convers(mac, n.cwd, s.id).slice(0, -6), 'subagents', 'a.jsonl'), 'utf8')).cwd, fs.realpathSync(n.cwd));
  assert.ok(fs.existsSync(path.join(mac.m.datos, 'adjuntos', s.id.slice(0, 8), 'foto.png')));
  assert.ok(!(await sesiones(servidor)).some((x) => x.id === s.id));
  assert.ok((await sesiones(mac)).some((x) => x.id === s.id));
  assert.equal((await api(mac, `/api/sessions/${s.id}/mensajes`)).items.length, 2);

  // Trabaja en el Mac y vuelve: la carpeta que se quedó en el servidor avanza.
  git(n.cwd, 'add', '-A'); git(n.cwd, 'commit', '-qm', 'Hecho en el Mac'); fs.writeFileSync(path.join(n.cwd, 'mas.txt'), 'm\n');
  const v = await mover(mac, servidor, s.id, ['Este Mac', 'taller']);
  assert.equal(v.cwd, s.cwd); assert.equal(v.rama.branch, s.rama.branch); assert.equal(v.mudanzas.length, 2);
  assert.equal(git(v.cwd, 'log', '-1', '--format=%s'), 'Hecho en el Mac');
  assert.equal(git(v.cwd, 'status', '--porcelain'), '?? mas.txt');
  assert.ok(!(await sesiones(mac)).some((x) => x.id === s.id));
});

test('si la carpeta que se quedó atrás ha cambiado, lo que vuelve llega aparte y no se pierde nada', async () => {
  const s = await api(servidor, '/api/sessions', { projectId: tienda.id, name: 'Choque', branch: true });
  charla(servidor, s, ['Hola']);
  await mover(servidor, mac, s.id, ['taller', 'Este Mac']);
  fs.writeFileSync(path.join(s.cwd, 'precios.txt'), 'tocado aquí\n');
  const v = await mover(mac, servidor, s.id, ['Este Mac', 'taller']);
  assert.notEqual(v.cwd, s.cwd); assert.notEqual(v.rama.branch, s.rama.branch);
  assert.equal(fs.readFileSync(path.join(s.cwd, 'precios.txt'), 'utf8'), 'tocado aquí\n');
});

test('una sesión en la carpeta del proyecto recibe su propia rama: la carpeta principal del destino no se toca', async () => {
  const s = await api(servidor, '/api/sessions', { projectId: tienda.id, name: 'Sin rama' });
  assert.equal(s.cwd, tienda.path);
  charla(servidor, s, ['Hola']); fs.writeFileSync(path.join(tienda.path, 'suelto.txt'), 's\n');
  const alli = path.join(mac.casa, 'proyectos', 'tienda'), antes = git(alli, 'rev-parse', 'HEAD');
  const n = await mover(servidor, mac, s.id, ['taller', 'Este Mac']);
  assert.ok(n.cwd.startsWith(path.join(mac.m.datos, 'ramas'))); assert.equal(n.rama.base, 'main');
  assert.equal(fs.readFileSync(path.join(n.cwd, 'suelto.txt'), 'utf8'), 's\n');
  assert.equal(git(alli, 'rev-parse', 'HEAD'), antes); assert.equal(git(alli, 'status', '--porcelain'), '');
  fs.rmSync(path.join(tienda.path, 'suelto.txt'));
});

test('un chat suelto se lleva su carpeta, sin las dependencias, y vuelve con lo nuevo', async () => {
  const s = await api(servidor, '/api/sessions', { projectId: 'chats', name: 'Coche' });
  charla(servidor, s, ['Busca coches']);
  fs.writeFileSync(path.join(s.cwd, 'lista.csv'), 'a'); fs.mkdirSync(path.join(s.cwd, 'node_modules', 'x'), { recursive: true });
  const n = await mover(servidor, mac, s.id, ['taller', 'Este Mac']);
  assert.equal(n.projectId, 'chats'); assert.equal(n.rama, null);
  assert.deepEqual(fs.readdirSync(n.cwd), ['lista.csv']);
  fs.writeFileSync(path.join(n.cwd, 'lista.csv'), 'b');
  const v = await mover(mac, servidor, s.id, ['Este Mac', 'taller']);
  assert.equal(v.cwd, s.cwd); assert.equal(fs.readFileSync(path.join(v.cwd, 'lista.csv'), 'utf8'), 'b');
});

test('mientras se mueve no se puede usar, y si se cancela sigue donde estaba', async () => {
  const s = await api(servidor, '/api/sessions', { projectId: 'chats', name: 'Cancelada' });
  charla(servidor, s, ['Hola']);
  const p = await api(servidor, '/api/traslados', { sesion: s.id });
  await assert.rejects(api(servidor, `/api/sessions/${s.id}/send`, { text: 'hola' }), /moviendo/);
  await assert.rejects(api(servidor, '/api/traslados', { sesion: s.id }), /moviendo/);
  await api(servidor, `/api/traslados/${p.id}`, undefined, 'DELETE');
  assert.equal((await sesiones(servidor)).find((x) => x.id === s.id).moviendo, false);
  await assert.rejects(api(servidor, `/api/traslados/${p.id}/confirmar`, { a: 'Este Mac' }), /404|409/);
});

test('hasta que el origen confirma, en el destino no se ve; y repetir un paso no estropea nada', async () => {
  const s = await api(servidor, '/api/sessions', { projectId: 'chats', name: 'Cortada' });
  charla(servidor, s, ['Hola']);
  const p = await api(servidor, '/api/traslados', { sesion: s.id }), e = await llevar(servidor, mac, p);
  await api(mac, `/api/traslados/${e}/recibir`, { de: 'taller', a: 'Este Mac' });
  assert.ok(!(await sesiones(mac)).some((x) => x.id === s.id));
  await api(servidor, `/api/traslados/${p.id}/confirmar`, { a: 'Este Mac' }); await api(servidor, `/api/traslados/${p.id}/confirmar`, { a: 'Este Mac' });
  await api(mac, `/api/traslados/${e}/activar`, {}); assert.equal((await api(mac, `/api/traslados/${e}/activar`, {})).id, s.id);
});

test('un paquete estropeado no se abre', async () => {
  const p = await api(servidor, '/api/traslados', { proyecto: tienda.id });
  const e = await api(mac, '/api/traslados/entrada', { bytes: p.bytes, sha256: '0'.repeat(64) });
  const { r } = await pedir(servidor, `/api/traslados/${p.id}/archivo`);
  await api(mac, `/api/traslados/${e.id}?desde=0`, new Uint8Array(await r.arrayBuffer()), 'PUT');
  await assert.rejects(api(mac, `/api/traslados/${e.id}/recibir`, {}), /no ha llegado bien/);
});

test('lo que aún no se puede mover lo dice claro', async () => {
  const otra = await api(servidor, '/api/sessions', { projectId: 'chats', name: 'Otra', agent: 'codex' });
  await assert.rejects(api(servidor, '/api/traslados', { sesion: otra.id }), /Claude Code/);
  await assert.rejects(api(servidor, '/api/traslados', { sesion: 'no-existe' }), /404/);
});
