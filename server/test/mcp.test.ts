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
