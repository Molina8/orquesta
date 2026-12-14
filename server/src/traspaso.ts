// Relevo entre agentes: cuando una sesión pasa de un agente a otro (p. ej. de Claude, sin cuota, a Antigravity),
// el nuevo recibe el encargo, la conversación (sin las salidas largas de las herramientas) y el estado de git.
// Si no cabe en su ventana de contexto, se queda con el encargo y lo más reciente.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.ts';
import type { Item } from './transcript.ts';

export const MARCA_RELEVO = '# Relevo de Orquesta';
export type HijaRelevo = {
  id: string; nombre: string; estado: string; agente: string;
  modelo?: string | null; rama?: string | null; pendiente?: string | null; resumen?: string | null;
};
export type Contexto = { de: string; a: string; proyecto: string; cwd: string; rama?: string | null; cambios?: string; hijas?: HijaRelevo[] };
export type Relevo = { texto: string; tokens: number; total: number; incluidos: number; recortado: boolean };

/** Estimación de tokens (≈3,5 caracteres por token). Suficiente para avisar; no es un recuento exacto. */
export const estimarTokens = (t: string) => Math.ceil(t.length / 3.5);
const corta = (t: string, n: number) => (t.length > n ? t.slice(0, n) + ' […]' : t);

function herramienta(i: Item, cwd: string): string {
  const x = i.input || {};
  const ruta = (p?: string) => (p && p.startsWith(cwd + '/') ? p.slice(cwd.length + 1) : p);
  const que = x.command || ruta(x.file_path || x.path || x.notebook_path) || x.pattern || x.url || x.description || x.prompt || '';
  return `- _${i.name || 'Herramienta'}_${que ? ': ' + corta(String(que).replace(/\s+/g, ' '), 160) : ''}${i.error ? ' (falló)' : ''}`;
}
function linea(i: Item, de: string, cwd: string): string | null {
  if (i.hidden) return null;
  if (i.kind === 'user' && i.text?.trim()) return `**Usuario:** ${corta(i.text.trim(), 6000)}`;
  if (i.kind === 'assistant' && i.text?.trim()) return `**${de}:** ${corta(i.text.trim(), 6000)}`;
  if (i.kind === 'tool') return herramienta(i, cwd);
  return null;
}

/** Texto del relevo dentro de `presupuesto` tokens. modo 'limpio': solo el encargo y el estado, sin conversación. */
export function relevo(items: Item[], c: Contexto, presupuesto: number, modo: 'completo' | 'limpio' = 'completo'): Relevo {
  const encargo = items.find((i) => i.kind === 'user' && i.text?.trim());
  const hijas = c.hijas?.length ? [
    '## Sesiones hijas',
    'Estas sesiones hijas siguen enlazadas a ti. Usa `listar_sesiones`, `estado`, `resultado`, `enviar` o `parar` (servidor MCP `orquesta`); cuando alguna termine su turno recibirás un mensaje `[Orquesta]`.',
    ...c.hijas.map((h) => {
      const datos = [h.estado, [h.agente, h.modelo].filter(Boolean).join(' '), h.rama ? `rama ${h.rama}` : '', h.pendiente ? `espera: ${h.pendiente}` : ''].filter(Boolean).join(' · ');
      return `- **${h.nombre}** (\`${h.id}\`): ${datos}${h.resumen ? ` — _${corta(h.resumen.replace(/\s+/g, ' '), 240)}_` : ''}`;
    }),
    '',
  ] : [];
  const cabeza = [
    MARCA_RELEVO, '',
    `Te pasan el relevo de una sesión de trabajo que hasta ahora llevaba **${c.de}**. Continúa desde donde lo dejó: no rehagas lo que ya está hecho y, si algo no está claro, mira los archivos antes de cambiarlos.`, '',
    `- Proyecto: ${c.proyecto}`, `- Carpeta: ${c.cwd}`, ...(c.rama ? [`- Rama: ${c.rama}`] : []), '',
    '## Encargo inicial', encargo ? corta(encargo.text!.trim(), 6000) : '(sin encargo escrito)', '',
    ...(c.cambios?.trim() ? ['## Cambios sin confirmar en git', '```', corta(c.cambios.trim(), 4000), '```', ''] : []),
    ...hijas,
  ].join('\n');
  const pie = '\n## Ahora\nResponde con un resumen breve de dónde estáis y espera la siguiente instrucción del usuario (o sigue con lo último que pidió, si quedó a medias).';
  const lineas = modo === 'limpio' ? [] : items.filter((i) => i !== encargo).map((i) => linea(i, c.de, c.cwd)).filter((l): l is string => !!l);
  let resto = presupuesto - estimarTokens(cabeza + pie) - 60;
  const elegidas: string[] = [];
  for (let k = lineas.length - 1; k >= 0; k--) {
    const t = estimarTokens(lineas[k]) + 1;
    if (t > resto) break;
    elegidas.unshift(lineas[k]); resto -= t;
  }
  const omitidas = lineas.length - elegidas.length;
  const conversacion = modo === 'limpio' ? '' : ['## Conversación (lo más reciente al final)',
    ...(omitidas ? [`_Se omiten ${omitidas} mensajes anteriores para que quepa en tu contexto._`] : []), ...elegidas].join('\n');
  const texto = [cabeza, conversacion, pie].filter(Boolean).join('\n');
  return { texto, tokens: estimarTokens(texto), total: lineas.length + (encargo ? 1 : 0), incluidos: elegidas.length + (encargo ? 1 : 0), recortado: omitidas > 0 };
}

// ---------- ventanas de contexto: se aprenden de lo que dice cada agente ----------
export const VENTANA_DESCONOCIDA = 128_000;
const FICHERO = () => path.join(DATA, 'ventanas.json');
let ventanas: Record<string, number> | null = null;
const cargar = () => (ventanas ??= (() => { try { return JSON.parse(fs.readFileSync(FICHERO(), 'utf8')); } catch { return {}; } })());

export function apuntarVentana(agente: string, modelo: string | null | undefined, tokens: number) {
  if (!tokens || tokens < 1000) return;
  const v = cargar(), k = `${agente}/${modelo || ''}`;
  if (v[k] === tokens && v[agente] === tokens) return;
  v[k] = tokens; v[agente] = tokens;
  try { fs.writeFileSync(FICHERO(), JSON.stringify(v, null, 2)); } catch { /* no es crítico */ }
}
/** Ventana de contexto de un agente y modelo. `segura` si ya la vimos con ese modelo; si no, es una estimación. */
export function ventanaDe(agente: string, modelo?: string | null): { tokens: number; segura: boolean } {
  const v = cargar();
  if (modelo && v[`${agente}/${modelo}`]) return { tokens: v[`${agente}/${modelo}`], segura: true };
  return { tokens: v[agente] || VENTANA_DESCONOCIDA, segura: false };
}

/** ¿Cabe la conversación en la ventana de destino? Se deja sitio para que el agente trabaje. */
export const valorar = (tokens: number, ventana: number): 'cabe' | 'justo' | 'no-cabe' =>
  tokens <= ventana * 0.5 ? 'cabe' : tokens <= ventana * 0.8 ? 'justo' : 'no-cabe';

// Modelos que ofrece cada agente ACP, tal como los anuncia al abrir sesión: para elegirlos sin tener una abierta
// (p. ej. en las tareas programadas). En ~/.orquesta/modelos.json.
type Modelo = { id: string; label: string };
const MODELOS = () => path.join(DATA, 'modelos.json');
const cargarModelos = (): Record<string, Modelo[]> => { try { return JSON.parse(fs.readFileSync(MODELOS(), 'utf8')); } catch { return {}; } };
export function apuntarModelos(agente: string, lista: Modelo[]) {
  if (!lista?.length) return;
  const v = cargarModelos(), antes = v[agente] || [];
  const nuevos = lista.filter((m) => m?.id && !antes.some((x) => x.id === m.id)).map((m) => ({ id: m.id, label: m.label || m.id }));
  if (!nuevos.length) return;
  v[agente] = [...antes, ...nuevos];
  try { fs.writeFileSync(MODELOS(), JSON.stringify(v, null, 2)); } catch { /* no es crítico */ }
}
export const modelosVistos = (agente: string): Modelo[] => cargarModelos()[agente] || [];
