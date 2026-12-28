// Agentes y proveedores. Cada sesión la mueve un agente:
// - Claude Code (motor tmux de siempre), con tu suscripción o con un proveedor compatible con la API de Anthropic.
// - Agentes ACP oficiales y sin modificar: Antigravity (`agy acp`), Codex (`codex-acp`) y OpenCode (`opencode acp`).
// Las claves de API se guardan en ~/.orquesta/config.json (permisos 600) y solo se pasan por entorno o por un
// settings.json privado de la sesión: nunca en la línea de órdenes, que cualquier usuario del sistema puede ver.
import fs from 'node:fs';
import { modelosVistos } from './traspaso.ts';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { CFG, CLAUDE, DATA, HOME, saveCfg } from './config.ts';
import { probarSesion } from './acp.ts';

export type AgentId = 'claude' | 'antigravity' | 'codex' | 'opencode';
export type ProviderId = 'anthropic' | 'openrouter' | 'xai' | 'openai';

export type AgentDef = {
  id: AgentId; label: string; engine: 'claude' | 'acp'; bin: string; args: string[];
  /** Orden para iniciar sesión en una terminal (la abre Orquesta; el agente guarda sus credenciales él mismo). */
  login?: string[]; loginHint?: string;
  /** Proveedores de API con los que puede trabajar (además de su propio inicio de sesión, si lo tiene). */
  providers: ProviderId[]; ownLogin: boolean;
  install: string; web: string; note?: string;
};

const local = (b: string) => path.join(HOME, '.local', 'bin', b);
const findBin = (b: string) => {
  if (b.startsWith('/')) return fs.existsSync(b) ? b : null;
  for (const d of [path.join(HOME, '.local', 'bin'), ...(process.env.PATH || '').split(':')]) {
    const f = path.join(d, b);
    try { fs.accessSync(f, fs.constants.X_OK); return f; } catch { /* sigue */ }
  }
  return null;
};

export const AGENTS: Record<AgentId, AgentDef> = {
  claude: {
    id: 'claude', label: 'Claude Code', engine: 'claude', bin: CLAUDE, args: [], providers: ['openrouter'], ownLogin: true,
    install: 'curl -fsSL https://claude.ai/install.sh | bash', web: 'https://docs.claude.com/en/docs/claude-code',
  },
  antigravity: {
    id: 'antigravity', label: 'Antigravity', engine: 'acp', bin: 'agy', args: ['acp', '--process-per-session'],
    login: ['agy', 'acp', '--login'], loginHint: 'Abre el enlace que sale en tu navegador, entra con tu cuenta de Google y pega aquí el código.',
    providers: [], ownLogin: true,
    install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash', web: 'https://antigravity.google/docs/cli',
    note: 'Se usa por ACP, la vía que permiten los términos de Google. Orquesta nunca lee sus credenciales.',
  },
  codex: {
    id: 'codex', label: 'Codex', engine: 'acp', bin: 'codex-acp', args: [],
    login: ['codex', 'login', '--device-auth'], loginHint: 'Abre el enlace en tu navegador, entra con tu cuenta de ChatGPT y escribe el código que sale aquí.',
    providers: ['openai'], ownLogin: true,
    install: 'npm install -g --prefix ~/.local @agentclientprotocol/codex-acp @openai/codex', web: 'https://developers.openai.com/codex',
  },
  opencode: {
    id: 'opencode', label: 'OpenCode', engine: 'acp', bin: 'opencode', args: ['acp'],
    login: ['opencode', 'auth', 'login'], loginHint: 'Elige el proveedor (Anthropic, OpenAI, xAI…) y pega tu clave de API o inicia sesión.',
    providers: ['anthropic', 'xai', 'openrouter', 'openai'], ownLogin: true,
    install: 'npm install -g --prefix ~/.local opencode-ai', web: 'https://opencode.ai/docs',
    note: 'Agente de código abierto que trabaja con tu clave de API: Anthropic (Claude), xAI (Grok), OpenRouter, OpenAI… y algunos modelos gratuitos.',
  },
};

export type ProviderDef = { id: ProviderId; label: string; env: string; keyUrl: string; hint: string; anthropicBase?: string; models: string[] };
export const PROVIDERS: Record<ProviderId, ProviderDef> = {
  anthropic: {
    id: 'anthropic', label: 'Anthropic', env: 'ANTHROPIC_API_KEY', keyUrl: 'https://platform.claude.com/settings/keys',
    hint: 'Tus créditos de la plataforma de Anthropic, con modelos de Claude a través de OpenCode.',
    models: ['anthropic/claude-sonnet-4-6', 'anthropic/claude-opus-4-6', 'anthropic/claude-haiku-4-5', 'anthropic/claude-sonnet-5-5', 'anthropic/claude-opus-5-5'],
  },
  openrouter: {
    id: 'openrouter', label: 'OpenRouter', env: 'OPENROUTER_API_KEY', keyUrl: 'https://openrouter.ai/settings/keys', anthropicBase: 'https://openrouter.ai/api',
    hint: 'Cientos de modelos con una sola clave. En Claude Code, mejor con modelos de Anthropic: con otros puede fallar el uso de herramientas.',
    models: ['anthropic/claude-sonnet-4.6', 'anthropic/claude-opus-4.6', 'x-ai/grok-4.7', 'openai/gpt-5.5', 'google/gemini-3.1-pro'],
  },
  xai: {
    id: 'xai', label: 'xAI (Grok)', env: 'XAI_API_KEY', keyUrl: 'https://console.x.ai',
    hint: 'Tus créditos de la API de xAI, con Grok a través de OpenCode.', models: ['xai/grok-4.7', 'xai/grok-4.6'],
  },
  openai: {
    id: 'openai', label: 'OpenAI', env: 'OPENAI_API_KEY', keyUrl: 'https://platform.openai.com/api-keys',
    hint: 'Para Codex u OpenCode con clave de API en vez de tu suscripción de ChatGPT.', models: ['openai/gpt-5.5'],
  },
};

type Keys = Partial<Record<ProviderId, { key: string; at: number }>>;
const keys = (): Keys => (CFG.proveedores || {}) as Keys;
export const providerKey = (p: ProviderId) => keys()[p]?.key || null;
export function setProviderKey(p: ProviderId, key: string | null) {
  if (!PROVIDERS[p]) throw new Error('Proveedor desconocido');
  const k = { ...keys() };
  if (key) k[p] = { key: key.trim(), at: Date.now() }; else delete k[p];
  saveCfg({ proveedores: k as any });
}
const mask = (k: string) => (k.length > 10 ? `${k.slice(0, 5)}…${k.slice(-4)}` : '••••');

/** Codex: su orden oficial `codex login status` (0 = con sesión). null si no se puede saber. */
export function estadoCodex(bin: string): Promise<boolean | null> {
  return new Promise((ok) => {
    execFile(bin, ['login', 'status'], { timeout: 15e3 }, (err: any) => {
      if (!err) return ok(true);
      ok(typeof err.code === 'number' ? false : null); // código de salida ≠ 0: sin sesión; ENOENT o tiempo: no se sabe
    });
  });
}

/** Claude Code: su orden oficial `claude auth status --json`. null si no se puede saber (una versión sin esa orden). */
export function estadoClaude(bin: string): Promise<boolean | null> {
  return new Promise((ok) => {
    execFile(bin, ['auth', 'status', '--json'], { timeout: 15e3 }, (_err, salida) => {
      try { const l = JSON.parse(String(salida)).loggedIn; ok(typeof l === 'boolean' ? l : null); } catch { ok(null); }
    });
  });
}

// Estado de inicio de sesión de cada agente, preguntado al propio agente por su vía oficial (nunca leyendo credenciales).
const LOGIN_TTL = 10 * 60e3;
const login = new Map<AgentId, { ok: boolean | null; at: number }>();
const comprobando = new Map<AgentId, Promise<void>>();
export function marcarSesion(a: AgentId, ok: boolean) { login.set(a, { ok, at: Date.now() }); }
export function comprobarSesion(a: AgentId, forzar = false): Promise<void> {
  const def = AGENTS[a];
  if ((!def?.login && a !== 'claude') || a === 'opencode' || !findBin(def.bin)) return Promise.resolve();
  const c = login.get(a);
  // En Claude Code se entra desde una terminal, sin que Orquesta se entere: mientras falte, se vuelve a mirar.
  if (!forzar && c && Date.now() - c.at < LOGIN_TTL && (a !== 'claude' || c.ok)) return Promise.resolve();
  if (comprobando.has(a)) return comprobando.get(a)!;
  const p = (async () => {
    let ok: boolean | null = null;
    if (a === 'claude') ok = await estadoClaude(findBin(def.bin) || def.bin);
    else if (a === 'codex') ok = await estadoCodex(findBin('codex') || local('codex'));
    else {
      const dir = path.join(DATA, 'cache', 'sonda');
      fs.mkdirSync(dir, { recursive: true });
      const r = await probarSesion(agentBin(a), def.args, dir, {});
      ok = r === 'ok' ? true : r === 'login' ? false : null;
    }
    login.set(a, { ok, at: Date.now() });
  })().finally(() => comprobando.delete(a));
  comprobando.set(a, p);
  return p;
}
const loggedIn = (a: AgentId): boolean | null => (a === 'opencode' ? true : login.get(a)?.ok ?? null);

export function agentsView() {
  return {
    agents: Object.values(AGENTS).map((a) => ({
      id: a.id, label: a.label, engine: a.engine, installed: !!findBin(a.bin), canLogin: !!a.login, loginHint: a.loginHint,
      loggedIn: loggedIn(a.id), providers: a.providers, ownLogin: a.ownLogin, install: a.install, web: a.web, note: a.note, models: modelosVistos(a.id),
    })),
    providers: Object.values(PROVIDERS).map((p) => {
      const k = providerKey(p.id);
      return { id: p.id, label: p.label, keyUrl: p.keyUrl, hint: p.hint, models: p.models, set: !!k, masked: k ? mask(k) : null };
    }),
  };
}

export const hasAgentBin = (a: AgentId) => !!findBin(AGENTS[a].bin);
export const agentBin = (a: AgentId) => findBin(AGENTS[a].bin) || local(AGENTS[a].bin);
export const loginCommand = (a: AgentId) => {
  const def = AGENTS[a];
  if (!def?.login) return null;
  return [findBin(def.login[0]) || local(def.login[0]), ...def.login.slice(1)];
};

/** Entorno para un agente ACP: la clave del proveedor elegido (o ninguna, si usa su propio inicio de sesión). */
export function acpEnv(a: AgentId, provider: ProviderId | null, model: string | null): Record<string, string> {
  const env: Record<string, string> = {};
  if (provider) {
    const k = providerKey(provider);
    if (!k) throw new Error(`Falta la clave de ${PROVIDERS[provider].label}: ponla en Servidor → Agentes y proveedores`);
    env[PROVIDERS[provider].env] = k;
    if (a === 'codex' && provider === 'openai') env.CODEX_API_KEY = k;
  }
  // OpenCode admite su configuración por entorno: así el modelo elegido vale solo para esta sesión.
  if (a === 'opencode' && model) env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ model });
  if (a === 'codex') env.NO_BROWSER = '1';
  return env;
}

/** Variables para Claude Code con un proveedor compatible con la API de Anthropic (van al settings.json privado). */
export function claudeProviderEnv(provider: ProviderId, model: string | null): Record<string, string> {
  const p = PROVIDERS[provider];
  if (!p.anthropicBase) throw new Error(`${p.label} no se puede usar con Claude Code`);
  const k = providerKey(provider);
  if (!k) throw new Error(`Falta la clave de ${p.label}: ponla en Servidor → Agentes y proveedores`);
  const env: Record<string, string> = { ANTHROPIC_BASE_URL: p.anthropicBase, ANTHROPIC_AUTH_TOKEN: k, ANTHROPIC_API_KEY: '' };
  // Todo con el modelo elegido: si no, Claude Code pediría Haiku u Opus para tareas internas y se cobrarían aparte.
  if (model) for (const v of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']) env[v] = model;
  return env;
}

/** Comprueba una clave con una llamada barata que no gasta tokens (lista de modelos o datos de la clave). */
export async function testProvider(p: ProviderId): Promise<{ ok: boolean; detail: string }> {
  const k = providerKey(p);
  if (!k) return { ok: false, detail: 'No hay clave guardada' };
  const url = p === 'openrouter' ? 'https://openrouter.ai/api/v1/key'
    : p === 'xai' ? 'https://api.x.ai/v1/models'
    : p === 'anthropic' ? 'https://api.anthropic.com/v1/models'
    : 'https://api.openai.com/v1/models';
  const headers: Record<string, string> = p === 'anthropic'
    ? { 'x-api-key': k, 'anthropic-version': '2023-06-01' }
    : { Authorization: `Bearer ${k}` };
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(10e3) });
    if (r.status === 401 || r.status === 403) return { ok: false, detail: 'La clave no es válida o no tiene permiso' };
    if (!r.ok) return { ok: false, detail: `El proveedor respondió ${r.status}` };
    const j: any = await r.json().catch(() => ({}));
    if (p === 'openrouter') {
      const d = j.data || {};
      return { ok: true, detail: d.limit_remaining !== undefined && d.limit_remaining !== null ? `Correcta · quedan ${Number(d.limit_remaining).toFixed(2)} $` : 'Correcta' };
    }
    return { ok: true, detail: `Correcta · ${(j.data || []).length} modelos disponibles` };
  } catch (e: any) { return { ok: false, detail: e.name === 'TimeoutError' ? 'El proveedor no responde' : e.message }; }
}
