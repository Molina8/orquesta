import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { acpEnv, agentsView, claudeProviderEnv, providerKey, setProviderKey } from '../src/agentes.ts';

test('sin clave, los proveedores fallan con un mensaje claro', () => {
  setProviderKey('xai', null);
  assert.throws(() => acpEnv('opencode', 'xai', null), /Falta la clave de xAI/);
  assert.throws(() => claudeProviderEnv('openrouter', null), /Falta la clave de OpenRouter/);
});

test('la clave se guarda en config.json privado y se enseña enmascarada', () => {
  setProviderKey('xai', '  xai-1234567890abcdef  ');
  assert.equal(providerKey('xai'), 'xai-1234567890abcdef');
  const cfg = path.join(process.env.ORQ_DATA!, 'config.json');
  assert.equal(fs.statSync(cfg).mode & 0o777, 0o600);
  const v = agentsView().providers.find((p) => p.id === 'xai')!;
  assert.equal(v.set, true);
  assert.ok(!v.masked!.includes('1234567890'), 'la vista no muestra la clave entera');
});

test('OpenCode recibe la clave por entorno y el modelo de la sesión', () => {
  setProviderKey('xai', 'xai-clave');
  const env = acpEnv('opencode', 'xai', 'xai/grok-4.7');
  assert.equal(env.XAI_API_KEY, 'xai-clave');
  assert.deepEqual(JSON.parse(env.OPENCODE_CONFIG_CONTENT), { model: 'xai/grok-4.7' });
});

test('Antigravity no recibe ninguna credencial de Orquesta', () => {
  const env = acpEnv('antigravity', null, null);
  assert.deepEqual(Object.keys(env).filter((k) => /KEY|TOKEN|SECRET/i.test(k)), []);
});

test('Claude Code con OpenRouter: base, token y todos los modelos al elegido', () => {
  setProviderKey('openrouter', 'sk-or-prueba');
  const env = claudeProviderEnv('openrouter', 'anthropic/claude-sonnet-4.6');
  assert.equal(env.ANTHROPIC_BASE_URL, 'https://openrouter.ai/api');
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'sk-or-prueba');
  assert.equal(env.ANTHROPIC_API_KEY, '');
  for (const k of ['ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL']) assert.equal(env[k], 'anthropic/claude-sonnet-4.6');
  assert.throws(() => claudeProviderEnv('xai', null), /no se puede usar con Claude Code/);
});

test('estadoSesion de Codex usa su orden oficial «codex login status»', async () => {
  const { estadoCodex } = await import('../src/agentes.ts');
  const dir = fs.mkdtempSync(path.join(process.env.ORQ_DATA!, 'bin-'));
  const falso = (code: number) => { const f = path.join(dir, `codex-${code}`); fs.writeFileSync(f, `#!/bin/sh\n[ "$1 $2" = "login status" ] && exit ${code}\nexit 9\n`, { mode: 0o755 }); return f; };
  assert.equal(await estadoCodex(falso(0)), true);
  assert.equal(await estadoCodex(falso(1)), false);
  assert.equal(await estadoCodex('/no/existe/codex'), null);
});

test('estadoClaude usa su orden oficial «claude auth status»', async () => {
  const { estadoClaude } = await import('../src/agentes.ts');
  const dir = fs.mkdtempSync(path.join(process.env.ORQ_DATA!, 'bin-'));
  let n = 0;
  const falso = (salida: string, code: number) => { const f = path.join(dir, `claude-${n++}`); fs.writeFileSync(f, `#!/bin/sh\n[ "$1 $2 $3" = "auth status --json" ] || exit 9\necho '${salida}'\nexit ${code}\n`, { mode: 0o755 }); return f; };
  assert.equal(await estadoClaude(falso('{"loggedIn": true}', 0)), true);
  assert.equal(await estadoClaude(falso('{"loggedIn": false}', 1)), false);
  // Una versión que no tiene esa orden, o que no está: no se sabe, no se dice que sí.
  assert.equal(await estadoClaude(falso("error: unknown command", 1)), null);
  assert.equal(await estadoClaude('/no/existe/claude'), null);
});
