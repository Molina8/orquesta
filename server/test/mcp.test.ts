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
