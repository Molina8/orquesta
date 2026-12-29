// Mover sesiones entre dos máquinas y llevar los proyectos de una a otra: dos motores de verdad, cada uno con su carpeta personal.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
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

test('un proyecto llega con el mismo identificador, en la misma ruta desde la carpeta personal, con su historia y su .env', async () => {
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
