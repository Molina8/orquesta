import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Proyectos y conversaciones de Claude Code de esta prueba, en carpetas temporales: nunca ~/proyectos ni ~/.claude.
const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-chats-'));
process.env.ORQ_PROYECTOS = path.join(raiz, 'proyectos');
process.env.ORQ_CLAUDE_PROYECTOS = path.join(raiz, 'convers');
after(() => fs.rmSync(raiz, { recursive: true, force: true }));

const cargar = async () => {
  const S = await import('../src/sessions.ts');
  const { q } = await import('../src/db.ts');
  const C = await import('../src/config.ts');
  const P = await import('../src/projects.ts');
  S.setBrake(true, 'prueba'); // con el freno puesto, las sesiones se crean sin abrir ningún agente
  return { S, q, C, P };
};
const nombreClaude = (dir: string) => fs.realpathSync(dir).replace(/[^a-zA-Z0-9]/g, '-');

test('chat suelto: sin proyecto, cada uno en su propia carpeta y sin rama', async () => {
  const { S, q, C, P } = await cargar();
  const a = await S.createSession({ projectId: 'chats', name: 'Prueba A', branch: 'auto' });
  const b = await S.createSession({ projectId: 'chats', name: 'Prueba B' });
  assert.equal(a.row.project_id, 'chats');
  assert.ok(C.inside(a.row.cwd, C.CHATS_DIR));
  assert.ok(fs.statSync(a.row.cwd).isDirectory());
  assert.notEqual(a.row.cwd, b.row.cwd);
  assert.equal(a.rama, null);
  assert.equal(q.projects().filter((p) => p.id === 'chats').length, 1);
  assert.throws(() => P.removeProject('chats'));
});

test('chat suelto: convertir en proyecto mueve su carpeta, sus sesiones y la conversación', async () => {
  const { S, q, C } = await cargar();
  const s = await S.createSession({ projectId: 'chats', name: 'Idea' });
  const viejo = s.row.cwd;
  fs.writeFileSync(path.join(viejo, 'app.js'), '1');
  const hija = await S.createSession({ projectId: 'chats', cwd: viejo, parentId: s.id, name: 'Ayuda' });
  const convers = path.join(C.CLAUDE_PROYECTOS, nombreClaude(viejo));
  fs.mkdirSync(convers, { recursive: true });
  fs.writeFileSync(path.join(convers, `${s.id}.jsonl`), '{}\n');
  s.save({ transcript_path: path.join(convers, `${s.id}.jsonl`), status: 'ended' });

  fs.mkdirSync(path.join(C.PROJECTS_DIR, 'ocupado'), { recursive: true });
  await assert.rejects(S.convertirEnProyecto(s, 'Ocupado'), /Ya existe/);
  assert.ok(fs.existsSync(viejo), 'si no puede, no mueve nada');

  const p = await S.convertirEnProyecto(s, 'Mi Idea');
  assert.equal(p.name, 'Mi Idea');
  assert.equal(p.path, path.join(C.PROJECTS_DIR, 'mi-idea'));
  assert.equal(fs.readFileSync(path.join(p.path, 'app.js'), 'utf8'), '1');
  assert.ok(fs.existsSync(path.join(p.path, '.git')));
  assert.equal(fs.existsSync(viejo), false);
  for (const x of [s, hija]) {
    const fila = q.session(x.id)!;
    assert.equal(fila.project_id, p.id);
    assert.equal(fila.cwd, p.path);
    assert.equal(S.sessions.get(x.id)!.row.cwd, p.path);
  }
  const movida = path.join(C.CLAUDE_PROYECTOS, nombreClaude(p.path), `${s.id}.jsonl`);
  assert.equal(q.session(s.id)!.transcript_path, movida);
  assert.ok(fs.existsSync(movida));
  await assert.rejects(S.convertirEnProyecto(S.sessions.get(s.id)!, 'Otra'), /chat suelto/);
});

test('chat suelto: borrarlo se lleva su carpeta, salvo que otra sesión siga en ella', async () => {
  const { S } = await cargar();
  const s = await S.createSession({ projectId: 'chats', name: 'Tirar' });
  const hija = await S.createSession({ projectId: 'chats', cwd: s.row.cwd, parentId: s.id, name: 'Ayuda' });
  const dir = s.row.cwd;
  await S.borrar(s.id);
  assert.ok(fs.existsSync(dir));
  await S.borrar(hija.id);
  assert.equal(fs.existsSync(dir), false);
});
