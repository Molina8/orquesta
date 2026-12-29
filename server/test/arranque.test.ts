// Lo que Claude Code pregunta en su terminal antes de empezar: si nadie lo contesta, la sesión no arranca nunca.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { menuDeArranque } from '../src/tmux.ts';
import { arrancarMotor, type Motor } from './motor.ts';

const pantalla = (f: string) => fs.readFileSync(path.join(import.meta.dirname, 'pantallas', f), 'utf8');
test('entiende los menús del arranque: los colores y los servidores MCP del proyecto', () => {
  const c = menuDeArranque(pantalla('arranque-colores.txt'))!;
  assert.deepEqual(c.opciones.slice(0, 3), ['Auto (match terminal)', 'Dark mode', 'Light mode']); assert.equal(c.opciones.length, 7); assert.equal(c.cursor, 0);
  assert.match(c.texto, /Choose the text style/); assert.doesNotMatch(c.texto, /█|\.\.\.\./);
  const m = menuDeArranque(pantalla('arranque-mcp.txt'))!;
  assert.deepEqual(m.opciones, ['Use this MCP server', 'Use this and all future MCP servers in this project', 'Continue without using this MCP server']); assert.equal(m.cursor, 2);
  assert.match(m.texto, /^New MCP server found in this project: x\n/);
  assert.equal(menuDeArranque(pantalla('arranque-listo.txt')), null);
});

test('el primer arranque no pregunta por los colores, y de su archivo no se pierde nada', async () => {
  const { estrenarClaude } = await import('../src/sessions.ts');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-estreno-')), f = path.join(d, '.claude.json'), leer = () => JSON.parse(fs.readFileSync(f, 'utf8'));
  estrenarClaude(f); assert.deepEqual(leer(), { hasCompletedOnboarding: true });
  fs.writeFileSync(f, JSON.stringify({ oauthAccount: { a: 1 }, projects: { x: {} } })); fs.chmodSync(f, 0o600); estrenarClaude(f);
  assert.deepEqual(leer(), { oauthAccount: { a: 1 }, projects: { x: {} }, hasCompletedOnboarding: true }); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  const antes = fs.statSync(f).mtimeMs; estrenarClaude(f); assert.equal(fs.statSync(f).mtimeMs, antes);
  fs.writeFileSync(f, 'a medias'); estrenarClaude(f); assert.equal(fs.readFileSync(f, 'utf8'), 'a medias');
  assert.deepEqual(fs.readdirSync(d), ['.claude.json']);
});

let m: Motor, token = '', casa = '';
before(async () => {
  casa = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-arranque-'));
  // Un Claude Code de mentira: enseña el menú, espera a que lo contesten y entonces avisa de que ya está, como el de verdad.
  const falso = path.join(casa, 'claude');
  fs.writeFileSync(falso, `#!/bin/bash
[ "$1" = auth ] && exit 1
while [ $# -gt 0 ]; do [ "$1" = --settings ] && aj=$2; shift; done
[ -e "${casa}/mudo" ] && { echo "Descargando algo"; read -r; } || { cat "${path.join(import.meta.dirname, 'pantallas', 'arranque-mcp.txt')}"; IFS= read -r t; printf %s "$t" | od -c > "${casa}/teclas"; }
clear; echo listo
url=$(grep -o 'http://[^"]*/SessionStart' "$aj" | head -1); curl -s -X POST -H 'Content-Type: application/json' -d '{}' "$url"
sleep 60
`, { mode: 0o755 });
  m = await arrancarMotor({ ORQ_CLAUDE: falso, ORQ_TARDA: '3000' });
  token = ((await (await fetch(m.url + '/api/dispositivos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: m.clave, nombre: 'Prueba' }) })).json()) as any).token;
});
after(async () => {
  try { execFileSync('tmux', ['-L', 'orquesta', 'kill-server'], { env: { ...process.env, TMUX_TMPDIR: path.dirname(m.datos) }, stdio: 'ignore' }); } catch { /* ya no está */ }
  await m?.parar(); fs.rmSync(casa, { recursive: true, force: true });
});
async function api(ruta: string, body?: unknown) {
  const r = await fetch(m.url + ruta, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), j: any = await r.json();
  if (!r.ok) throw new Error(j.error); return j;
}
async function hasta(id: string, que: (s: any) => boolean) {
  let s: any; for (let i = 0; i < 150; i++) { s = (await api('/api/state')).sessions.find((x: any) => x.id === id); if (que(s)) return s; await new Promise((r) => setTimeout(r, 100)); }
  assert.fail(`No llega: ${s.status} ${JSON.stringify(s.pending)}`);
}

test('lo que pregunta al arrancar sale en el chat, y al contestarlo arranca', async () => {
  const p = await api('/api/projects', { name: 'Uno' }), s = await api('/api/sessions', { projectId: p.id, name: 'Hola', branch: false });
  const t = await hasta(s.id, (x) => x.pending.length), q = t.pending[0].input.questions[0];
  assert.equal(t.status, 'needs_you'); assert.equal(t.pending[0].kind, 'question'); assert.match(q.question, /New MCP server/); assert.equal(q.options.length, 3);
  await api(`/api/sessions/${s.id}/decide`, { reqId: t.pending[0].reqId, answers: { [q.question]: 'Use this MCP server' } });
  assert.equal((await hasta(s.id, (x) => x.status === 'idle')).pending.length, 0);
  assert.equal(fs.readFileSync(path.join(casa, 'teclas'), 'utf8').match(/033/g)?.length, 2, 'sube dos veces');
});

test('si no termina de arrancar, lo dice con lo que pone en su terminal, y se puede pulsar Intro', async () => {
  fs.writeFileSync(path.join(casa, 'mudo'), '');
  const p = await api('/api/projects', { name: 'Dos' }), s = await api('/api/sessions', { projectId: p.id, name: 'Mudo', branch: false });
  const t = await hasta(s.id, (x) => x.pending.length), q = t.pending[0].input.questions[0];
  assert.match(q.question, /no termina de arrancar.*\nDescargando algo/); assert.deepEqual(q.options.map((o: any) => o.label), ['Pulsar Intro en su terminal', 'Volver a arrancar', 'Seguir esperando']);
  await api(`/api/sessions/${s.id}/decide`, { reqId: t.pending[0].reqId, answers: { [q.question]: 'Pulsar Intro en su terminal' } });
  await hasta(s.id, (x) => x.status === 'idle' && !x.pending.length);
});
