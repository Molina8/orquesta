import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Transcript } from '../src/transcript.ts';

// Escribe un historial de Claude Code con un mensaje de usuario y devuelve lo que sale en el chat.
async function usuario(content: any) {
  const f = path.join(process.env.ORQ_DATA!, `t-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(f, JSON.stringify({ type: 'user', uuid: 'u1', timestamp: new Date().toISOString(), message: { role: 'user', content } }) + '\n');
  const t = new Transcript(f);
  await t.read();
  return t.items.filter((i) => i.kind === 'user');
}

test('texto pegado: Claude Code lo envuelve en <pasted_content> y en el chat sale limpio', async () => {
  const [u] = await usuario('\n\n<pasted_content id="f78e">\nHola,\nesto es largo\n</pasted_content id="f78e">\n');
  assert.equal(u.text, 'Hola,\nesto es largo');
});

test('texto pegado sin salto delante: no se confunde con un aviso interno y no se pierde', async () => {
  const us = await usuario('<pasted_content id="ab12">\nArregla el login\n</pasted_content id="ab12">');
  assert.equal(us.length, 1);
  assert.equal(us[0].text, 'Arregla el login');
});

test('texto escrito más un bloque pegado: se juntan sin etiquetas', async () => {
  const [u] = await usuario([{ type: 'text', text: 'Mira esto:\n\n<pasted_content id="0dbd">\nError: boom\n</pasted_content id="0dbd">\n\nY dime.' }]);
  assert.equal(u.text, 'Mira esto:\n\nError: boom\n\nY dime.');
});

test('adjunto dentro del bloque pegado: sale como imagen, no como texto', async () => {
  const [u] = await usuario('<pasted_content id="c7b7">\nMira la foto\n[Imagen adjunta: /tmp/foto.png]\n</pasted_content id="c7b7">');
  assert.equal(u.text, 'Mira la foto');
  assert.equal(u.images?.length, 1);
});
