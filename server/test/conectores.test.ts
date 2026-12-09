import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function casa() {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-casa-'));
  const w = (f: string, t: string) => { fs.mkdirSync(path.dirname(path.join(h, f)), { recursive: true }); fs.writeFileSync(path.join(h, f), t); };
  w('.claude/skills/figma/SKILL.md', '---\nname: figma\ndescription: Lleva Figma a un vídeo\n---\nCuerpo');
  w('.agents/skills/media-use/SKILL.md', '---\nname: media-use\ndescription: "Consigue música e imágenes"\n---\n');
  w('.codex/skills/.system/imagegen/SKILL.md', '---\nname: imagegen\ndescription: Genera imágenes\n---\n');
  w('.gemini/antigravity-cli/builtin/skills/automation/SKILL.md', '---\nname: automation\ndescription: Automatiza\n---\n');
  w('.gemini/antigravity-cli/antigravity-oauth-token', 'SECRETO-NO-LEER');
  w('.claude.json', JSON.stringify({ mcpServers: { context7: { type: 'http', url: 'https://mcp.context7.com/mcp', headers: { Authorization: 'Bearer SECRETO' } }, rea: { command: '/usr/bin/rea', args: ['--token', 'SECRETO'] } } }));
  w('.codex/config.toml', '[mcp_servers.docs]\ncommand = "npx"\nargs = ["-y", "docs-mcp"]\nenv = { KEY = "SECRETO" }\n');
  w('.config/opencode/opencode.jsonc', '{\n  // comentario\n  "mcp": { "github": { "type": "remote", "url": "https://api.githubcopilot.com/mcp/", "headers": { "x": "SECRETO" } } },\n}\n');
  w('.gemini/config/mcp_config.json', JSON.stringify({ mcpServers: { maps: { serverUrl: 'https://maps.example.com/mcp' } } }));
  return h;
}

test('conectores: skills y MCP por agente, sin claves', async () => {
  const { conectores } = await import('../src/conectores.ts');
  const h = casa();
  const c = conectores(h, []);
  const de = (id: string) => c.find((a) => a.agente === id)!;
  assert.deepEqual(de('claude').skills.map((s) => s.nombre), ['figma']);
  assert.equal(de('claude').skills[0].descripcion, 'Lleva Figma a un vídeo');
  assert.deepEqual(de('claude').mcp.map((m) => [m.nombre, m.tipo, m.donde]), [['context7', 'remoto', 'mcp.context7.com'], ['rea', 'local', 'rea']]);
  assert.deepEqual(de('codex').skills.map((s) => s.nombre).sort(), ['imagegen', 'media-use']);
  assert.deepEqual(de('codex').mcp.map((m) => [m.nombre, m.donde]), [['docs', 'npx']]);
  assert.deepEqual(de('opencode').skills.map((s) => s.nombre).sort(), ['figma', 'media-use']);
  assert.deepEqual(de('opencode').mcp.map((m) => [m.nombre, m.donde]), [['github', 'api.githubcopilot.com']]);
  assert.deepEqual(de('antigravity').skills.map((s) => [s.nombre, s.origen]), [['automation', 'integrada']]);
  assert.deepEqual(de('antigravity').mcp.map((m) => [m.nombre, m.donde]), [['maps', 'maps.example.com']]);
  assert.ok(!JSON.stringify(c).includes('SECRETO'), 'no debe salir ninguna clave');
});

test('conectores: skills del proyecto', async () => {
  const { conectores } = await import('../src/conectores.ts');
  const h = casa();
  const p = path.join(h, 'proyectos', 'web');
  fs.mkdirSync(path.join(p, '.claude/skills/deploy'), { recursive: true });
  fs.writeFileSync(path.join(p, '.claude/skills/deploy/SKILL.md'), '---\nname: deploy\ndescription: Publica la web\n---\n');
  const c = conectores(h, [{ nombre: 'web', ruta: p }]);
  const s = c.find((a) => a.agente === 'claude')!.skills.find((x) => x.nombre === 'deploy')!;
  assert.equal(s.origen, 'proyecto web');
});
