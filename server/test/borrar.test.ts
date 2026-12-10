import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Las conversaciones de Claude Code de esta prueba van a una carpeta temporal, nunca a ~/.claude.
const convers = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-convers-'));
process.env.ORQ_CLAUDE_PROYECTOS = convers;
process.on('exit', () => fs.rmSync(convers, { recursive: true, force: true }));

const fila = (id: string, o: Record<string, unknown> = {}): any => ({
  id, project_id: null, parent_id: null, name: id, cwd: '/tmp', token: 't-' + id, tmux_name: 'orq-' + id, created_at: 1,
  transcript_path: null, status: 'ended', model: null, mode: null, statusline: null, last_activity: 1, seen_at: 1, stopped_at: null,
  effort: null, archived: 0, sort: 0, ...o,
});

test('borrar: quita la sesión de Orquesta y su conversación del disco; las hijas se quedan sin madre', async () => {
  const S = await import('../src/sessions.ts');
  const { q, db } = await import('../src/db.ts');
  const carpeta = path.join(convers, '-tmp'); fs.mkdirSync(carpeta, { recursive: true });
  const jsonl = path.join(carpeta, 'ses-borrar.jsonl');
  fs.writeFileSync(jsonl, '{}\n');
  fs.mkdirSync(path.join(carpeta, 'ses-borrar', 'subagents'), { recursive: true });
  q.insertSession(fila('ses-borrar', { transcript_path: jsonl, archived: 1 }));
  q.insertSession(fila('ses-hija', { parent_id: 'ses-borrar' }));
  db.prepare('INSERT INTO status_log (session_id, status, at) VALUES (?, ?, ?)').run('ses-borrar', 'idle', 1);

  await S.borrar('ses-borrar');
  assert.equal(q.session('ses-borrar'), undefined);
  assert.equal(fs.existsSync(jsonl), false);
  assert.equal(fs.existsSync(path.join(carpeta, 'ses-borrar')), false);
  assert.equal(q.session('ses-hija')?.parent_id, null);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM status_log WHERE session_id = ?').get('ses-borrar') as any).n, 0);
  await assert.rejects(S.borrar('ses-borrar'), /no existe/);
});

test('borrar: nunca toca un archivo de fuera de las conversaciones de Claude Code', async () => {
  const S = await import('../src/sessions.ts');
  const { q } = await import('../src/db.ts');
  const fuera = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orq-fuera-')), 'importante.jsonl');
  fs.writeFileSync(fuera, 'no me borres');
  q.insertSession(fila('ses-rara', { transcript_path: fuera, archived: 1 }));
  await S.borrar('ses-rara');
  assert.equal(q.session('ses-rara'), undefined);
  assert.equal(fs.readFileSync(fuera, 'utf8'), 'no me borres');
});
