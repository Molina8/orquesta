// El motor de verdad da la forma que prometen los ejemplos de api/contrato: es lo que leen las apps nativas.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { arrancarMotor, type Motor } from './motor.ts';
import { Transcript } from '../src/transcript.ts';
import { salidaTarea } from '../src/tareas.ts';

const DIR = path.resolve(import.meta.dirname, '..', '..', 'api', 'contrato');
const ejemplo = (f: string) => JSON.parse(fs.readFileSync(path.join(DIR, f + '.json'), 'utf8'));

// Libres o que dependen de la máquina: su contenido no es parte del contrato.
const LIBRES = new Set(['input', 'claude', 'suggestions', 'statusline', 'update', 'cuotas', 'gasto', 'meta', 'acp', 'temp']);
const tipo = (v: unknown) => (v === null || v === undefined ? 'nada' : Array.isArray(v) ? 'lista' : typeof v);
/** Qué le falta o qué tiene de otro tipo `real` respecto al ejemplo. Lo opcional es lo que no está en todos los del ejemplo. */
function faltas(ej: unknown[], real: unknown, donde: string): string[] {
  const tipos = new Set(ej.map(tipo));
  const t = tipo(real);
  if (t === 'nada') return tipos.has('nada') ? [] : [`${donde}: vacío`];
  if (!tipos.has(t)) return tipos.size === 1 && tipos.has('nada') ? [] : [`${donde}: ${t} en vez de ${[...tipos].join(' o ')}`];
  if (t === 'lista') { const e = ej.flatMap((x) => (Array.isArray(x) ? x : [])); return e.length ? (real as unknown[]).flatMap((r, i) => faltas(e, r, `${donde}[${i}]`)) : []; }
  if (t !== 'object') return [];
  const os = ej.filter((x) => tipo(x) === 'object') as Record<string, unknown>[];
  return [...new Set(os.flatMap((o) => Object.keys(o)))].flatMap((k) => {
    if (LIBRES.has(k)) return [];
    if (!(k in (real as object))) return os.every((o) => k in o) ? [`${donde}.${k}: no está`] : [];
    return faltas(os.filter((o) => k in o).map((o) => o[k]), (real as Record<string, unknown>)[k], `${donde}.${k}`);
  });
}
const igualForma = (f: string, real: unknown) => assert.deepEqual(faltas([ejemplo(f)], real, f), []);

test('la comparación detecta lo que falta y lo que cambia de tipo, y deja pasar lo nuevo', () => {
  assert.deepEqual(faltas([{ a: 1, l: [{ b: 'x' }, { b: 'y', c: 1 }] }], { a: 2, l: [{ b: 'z' }], nuevo: 1 }, 'x'), []);
  assert.equal(faltas([{ a: 1 }], {}, 'x').length, 1);
  assert.equal(faltas([{ a: 1 }], { a: '1' }, 'x').length, 1);
  assert.equal(faltas([{ l: [{ b: 1 }] }], { l: [{}] }, 'x').length, 1);
});

let m: Motor, token = '';
const api = async (ruta: string, body?: unknown, method = body ? 'POST' : 'GET') => {
  const r = await fetch(m.url + ruta, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
before(async () => {
  m = await arrancarMotor();
  igualForma('version-sin-entrar', await api('/api/version'));
  const d = await api('/api/dispositivos', { password: m.clave, nombre: 'Prueba' });
  igualForma('dispositivos-crear', d);
  token = d.token;
});
after(async () => { await m?.parar(); });

test('rutas sueltas: versión, dispositivos, modelos, agentes y errores', async () => {
  igualForma('version', await api('/api/version'));
  igualForma('dispositivos', await api('/api/dispositivos'));
  igualForma('modelos', await api('/api/models'));
  igualForma('agentes', await api('/api/agentes'));
  igualForma('traslados', await api('/api/traslados'));
  igualForma('traslados-carpeta', { ...await api('/api/traslados/carpeta', { ruta: path.join(path.dirname(m.datos), 'proyectos') }), quedan: ejemplo('traslados-carpeta').quedan });
  igualForma('error', await api('/api/sessions/no-existe/stop', {}));
});

test('proyectos, sesiones, bots y lo que llega por /ws', async () => {
  await api('/api/panic', {}); // con el freno puesto, las sesiones se crean sin abrir ningún agente
  const p = await api('/api/projects', { name: 'Tienda de prueba' });
  const s = await api('/api/sessions', { projectId: p.id, name: 'Una', prompt: 'Hola' });
  igualForma('ws/sessions', { t: 'sessions', list: [s] });
  assert.equal(s.status, 'queued');
  const chat = await api('/api/sessions', { projectId: 'chats', name: 'Suelta', agent: 'codex' });
  assert.equal(chat.projectId, 'chats');
  await api('/api/batutas', { nombre: 'Timbal', proyectos: [p.id] });
  const { batutas } = await api('/api/batutas');
  await api('/api/batutas/tareas', { batuta_id: batutas[0].id, nombre: 'Repaso', encargo: 'Repasa', days: '1,2', time: '09:00' });
  await api(`/api/batutas/${batutas[0].id}/notas`, { texto: 'Una nota' });
  igualForma('batutas', await api('/api/batutas'));
  igualForma('batutas-chat', await api(`/api/batutas/${batutas[0].id}/chat`, {}));
  const { t: _t, ...estado } = ejemplo('ws/state');
  assert.deepEqual(faltas([estado], await api('/api/state'), '/api/state'), []);
  igualForma('sesiones-items', await api(`/api/sessions/${s.id}/items?antes=nada`));

  const ws = new WebSocket(m.ws + '/ws', { headers: { Authorization: `Bearer ${token}` } });
  const llegan: any[] = [];
  const esperar = async (t: string) => { for (let i = 0; i < 200; i++) { const x = llegan.find((y) => y.t === t); if (x) return x; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`No llega «${t}»`); };
  ws.on('message', (d) => llegan.push(JSON.parse(String(d))));
  igualForma('ws/state', await esperar('state'));
  ws.send(JSON.stringify({ t: 'sub', ids: [s.id] })); ws.send(JSON.stringify({ t: 'ping' }));
  igualForma('ws/snapshot', await esperar('snapshot'));
  igualForma('ws/pong', await esperar('pong'));
  igualForma('ok', await api(`/api/sessions/${s.id}/rename`, { name: 'Otra' }));
  igualForma('ws/sessions', await esperar('sessions'));
  await api(`/api/projects/${p.id}`, { collapsed: true }, 'PATCH');
  igualForma('ws/projects', await esperar('projects'));
  await api(`/api/batutas/${batutas[0].id}/notas`, { texto: 'Otra nota' });
  igualForma('ws/batutas', await esperar('batutas'));
  igualForma('ws/system', await esperar('system'));
  ws.terminate();
});

test('los mensajes del chat salen del transcript con la forma de los ejemplos', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orq-contrato-')), 'a.jsonl');
  const at = '2025-12-17T10:00:00Z';
  fs.writeFileSync(f, [
    { type: 'user', uuid: 'u1', timestamp: at, message: { content: 'Hola' } },
    { type: 'assistant', uuid: 'a1', timestamp: at, message: { model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Voy' }, { type: 'tool_use', id: 'x1', name: 'Edit', input: { file_path: '/a' } }, { type: 'tool_use', id: 'x2', name: 'Agent', input: {} }, { type: 'tool_use', id: 'x3', name: 'Bash', input: {} }] } },
    { type: 'user', uuid: 'u2', timestamp: at, toolUseResult: { structuredPatch: [{ lines: ['+a', '-b'] }] }, message: { content: [{ type: 'tool_result', tool_use_id: 'x1', content: 'ok' }] } },
    { type: 'user', uuid: 'u3', timestamp: at, toolUseResult: { totalTokens: 1, totalDurationMs: 2, totalToolUseCount: 3, agentType: 'Explore' }, message: { content: [{ type: 'tool_result', tool_use_id: 'x2', content: 'ok' }] } },
    { type: 'system', subtype: 'compact_boundary', uuid: 'c1', timestamp: at, compactMetadata: { trigger: 'auto', preTokens: 2, postTokens: 1 } },
    { type: 'assistant', uuid: 'e1', timestamp: at, isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'Fallo' }] } },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const t = new Transcript(f); await t.read();
  const ejemplos = [...ejemplo('ws/snapshot').items, ...ejemplo('ws/items').items];
  assert.deepEqual([...new Set(t.visible.map((i) => i.kind))].sort(), ['assistant', 'event', 'tool', 'user']);
  for (const i of t.visible) assert.deepEqual(faltas(ejemplos.filter((e: any) => e.kind === i.kind), JSON.parse(JSON.stringify(i)), i.kind), []);
});

test('una tarea en segundo plano tiene la forma del ejemplo', async () => {
  const d = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orq-contrato-')), 'tasks'), salida = path.join(d, 'b1.output'), f = path.join(d, 'a.jsonl');
  fs.mkdirSync(d); fs.writeFileSync(salida, 'hola\n');
  fs.writeFileSync(f, JSON.stringify({ toolUseResult: { backgroundTaskId: 'b1', backgroundOutputPath: salida }, timestamp: '2025-12-17T10:00:00Z' }) + '\n');
  igualForma('sesiones-tarea', await salidaTarea(f, 'b1'));
});

test('los ejemplos no llevan datos de verdad', () => {
  const todo = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? todo(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of todo(DIR).filter((x) => x.endsWith('.json'))) {
    const t = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(t, /\.ts\.net|@(gmail|icloud|hotmail|outlook)\.|\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+/, f);
    for (const r of t.match(/\/home\/[^/"\s]+/g) || []) assert.equal(r, '/home/ana', f);
  }
});
