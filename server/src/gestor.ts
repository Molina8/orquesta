// Gestor de memoria: cada 30 s mira cómo respira la máquina y decide, con calma, qué sesiones de Orquesta dormir,
// congelar o descongelar. Solo toca sesiones de Orquesta; lo de fuera (Bobina, Docker…) lo cuenta como carga, sin tocarlo.
// Los límites de RAM del monitor (pausa y parada) siguen como red de seguridad por si esto no basta.
import fs from 'node:fs';
import path from 'node:path';
import { CFG, DATA, saveCfg } from './config.ts';
import { congelarScope, estadoScope, recortarScope, scopes } from './cgrupo.ts';
import { MAC } from './mac.ts';
import * as S from './sessions.ts';

export type Modo = 'prudente' | 'equilibrado' | 'firme';
export type Nivel = 'holgado' | 'normal' | 'tenso' | 'critico';
/** disponible en % de la RAM; psi = % del tiempo que los programas esperan memoria (some: alguno, full: todos); swapIn en MB/s. */
export type Senales = { disponible: number; psiSome10: number; psiSome60: number; psiFull10: number; swapIn: number };
export type SesionG = {
  id: string; nombre: string; estado: string; viva: boolean; hija: boolean;
  vistaHace: number; quietaHace: number; ocupada: boolean; fijada: boolean;
  congelada: boolean; congeladaHace: number; mem: number;
};
export type Accion = { tipo: 'dormir' | 'congelar' | 'descongelar'; id: string; nombre: string; motivo: string; libera: number };

// ---------- cuándo aprieta ----------

const UMBRALES: Record<Modo, { holgado: number; tenso: number; critico: number; psi10: number; psi60: number; full10: number; swapIn: number; reposoH: number }> = {
  prudente:    { holgado: 40, tenso: 25, critico: 10, psi10: 10, psi60: 5,  full10: 8,  swapIn: 15, reposoH: 1 },
  equilibrado: { holgado: 35, tenso: 18, critico: 7,  psi10: 20, psi60: 10, full10: 15, swapIn: 25, reposoH: 2 },
  firme:       { holgado: 30, tenso: 12, critico: 5,  psi10: 30, psi60: 15, full10: 25, swapIn: 40, reposoH: 4 },
};
const ORDEN: Nivel[] = ['holgado', 'normal', 'tenso', 'critico'];
const rango = (n: Nivel) => ORDEN.indexOf(n);

/** El nivel de esta lectura, sin suavizar. */
export function nivelDe(s: Senales, modo: Modo): Nivel {
  const u = UMBRALES[modo];
  if (s.disponible < u.critico || s.psiFull10 >= u.full10) return 'critico';
  if (s.disponible < u.tenso || s.psiSome10 >= u.psi10 || s.psiSome60 >= u.psi60 || s.swapIn >= u.swapIn) return 'tenso';
  if (s.disponible >= u.holgado && s.psiSome60 < 2) return 'holgado';
  return 'normal';
}

export type Suave = { nivel: Nivel; candidato: Nivel; racha: number };
/** Sube al crítico al momento, al resto tras 2 lecturas seguidas (1 min) y baja tras 3 (1,5 min): sin bandazos. */
export function suavizar(e: Suave, ahora: Nivel): Suave {
  const d = rango(ahora) - rango(e.nivel);
  if (d === 0) return { nivel: e.nivel, candidato: e.nivel, racha: 0 };
  if (ahora === 'critico') return { nivel: 'critico', candidato: 'critico', racha: 0 };
  const mismoSentido = Math.sign(rango(e.candidato) - rango(e.nivel)) === Math.sign(d) && e.racha > 0;
  // Entre lecturas del mismo sentido, se queda con la más cercana al nivel actual (lo más prudente).
  const candidato = mismoSentido && Math.abs(rango(e.candidato) - rango(e.nivel)) < Math.abs(d) ? e.candidato : ahora;
  const racha = mismoSentido ? e.racha + 1 : 1;
  if (racha >= (d > 0 ? 2 : 3)) return { nivel: candidato, candidato, racha: 0 };
  return { nivel: e.nivel, candidato, racha };
}

// ---------- qué hacer ----------

const MIN = 60e3, H = 3600e3;
const durTxt = (ms: number) => (ms >= H ? `${Math.round(ms / H)} h` : `${Math.max(1, Math.round(ms / MIN))} min`);
const tam = (b: number) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1).replace('.', ',')} GB` : `${Math.round(b / 2 ** 20)} MB`);

type Ctx = { total: number; disponible: number; modo: Modo; desdeDescongelar: number };

/** Las decisiones de una vuelta. Pura: recibe cómo está todo y devuelve qué hacer, con el porqué en claro. */
export function decidir(nivel: Nivel, ses: SesionG[], c: Ctx): Accion[] {
  const u = UMBRALES[c.modo];
  const out: Accion[] = [];
  const mirando = (s: SesionG) => s.vistaHace < 5 * MIN; // la que tienes delante no se toca
  const dormibles = (quieta: number, vista: number) => ses
    .filter((s) => s.viva && s.estado === 'idle' && !s.ocupada && !s.fijada && !s.congelada && s.quietaHace >= quieta && s.vistaHace >= vista)
    .sort((a, b) => b.mem - a.mem);
  const dormir = (s: SesionG, motivo: string) => out.push({ tipo: 'dormir', id: s.id, nombre: s.nombre, motivo, libera: s.mem });

  if (nivel === 'normal') {
    const r = u.reposoH * H;
    const s = dormibles(r, r)[0];
    if (s) dormir(s, `lleva ${durTxt(s.quietaHace)} en reposo sin que la mires; libera ${tam(s.mem)}`);
  }

  if (nivel === 'tenso' || nivel === 'critico') {
    const critico = nivel === 'critico';
    const objetivo = ((u.tenso + 7) / 100) * c.total; // volver con margen por encima del tenso
    let falta = Math.max(0, objetivo - c.disponible);
    for (const s of dormibles(critico ? 1 * MIN : 5 * MIN, critico ? 2 * MIN : 10 * MIN).slice(0, critico ? 5 : 3)) {
      if (falta <= 0 && out.length) break;
      dormir(s, `la memoria va ${critico ? 'al límite' : 'justa'} y estaba en reposo; libera ${tam(s.mem)}`);
      falta -= s.mem;
    }
    // Congelar lo que trabaja: en crítico siempre que haga falta; en tenso solo hijas y si no había nada que dormir.
    if (critico || !out.length) {
      const trabajando = ses.filter((s) => s.viva && s.estado === 'working' && !s.congelada);
      const tuyas = trabajando.filter((s) => !s.hija).sort((a, b) => a.vistaHace - b.vistaHace);
      const guardada = (tuyas[0] || [...trabajando].sort((a, b) => a.vistaHace - b.vistaHace)[0])?.id; // siempre sigue una
      const candidatas = trabajando
        .filter((s) => s.id !== guardada && !mirando(s) && (critico || s.hija))
        .sort((a, b) => Number(b.hija) - Number(a.hija) || b.vistaHace - a.vistaHace || b.mem - a.mem);
      const s = candidatas[0];
      if (s) out.push({ tipo: 'congelar', id: s.id, nombre: s.nombre, libera: s.mem,
        motivo: `${critico ? 'la memoria está al límite' : 'la memoria va justa'}; ${s.hija ? 'es una sesión hija' : `no la miras desde hace ${durTxt(s.vistaHace)}`}. Seguirá donde iba cuando haya aire` });
    }
  }

  if (nivel === 'normal' || nivel === 'holgado') {
    const max = nivel === 'holgado' ? 2 : c.desdeDescongelar >= MIN ? 1 : 0;
    let disp = c.disponible;
    const suelo = ((u.tenso + 5) / 100) * c.total;
    const congeladas = ses.filter((s) => s.congelada)
      .sort((a, b) => Number(a.hija) - Number(b.hija) || a.vistaHace - b.vistaHace || b.congeladaHace - a.congeladaHace);
    for (const s of congeladas) {
      if (out.filter((a) => a.tipo === 'descongelar').length >= max) break;
      const vuelve = s.mem * 0.5; // parte de lo suyo está en el swap y volverá a la RAM poco a poco
      if (disp - vuelve < suelo) continue;
      disp -= vuelve;
      out.push({ tipo: 'descongelar', id: s.id, nombre: s.nombre, libera: 0, motivo: `ya hay memoria (${Math.round((disp / c.total) * 100)} % libre): sigue donde iba` });
    }
  }
  return out;
}

// ---------- la máquina ----------

const meminfo = () => Object.fromEntries(fs.readFileSync('/proc/meminfo', 'utf8').split('\n').filter(Boolean)
  .map((l) => { const [k, v] = l.split(':'); return [k, parseInt(v) * 1024]; }));
function psi(f: string) {
  try {
    const t = fs.readFileSync(f, 'utf8');
    const v = (tipo: string, k: string) => Number(t.match(new RegExp(`^${tipo} .*${k}=([\\d.]+)`, 'm'))?.[1] || 0);
    return { some10: v('some', 'avg10'), some60: v('some', 'avg60'), full10: v('full', 'avg10') };
  } catch { return { some10: 0, some60: 0, full10: 0 }; } // sin PSI en este núcleo: decide solo por memoria
}
let swapPrev: { at: number; pags: number } | null = null;
function swapIn() {
  const pags = Number(fs.readFileSync('/proc/vmstat', 'utf8').match(/^pswpin (\d+)/m)?.[1] || 0);
  const now = Date.now(), prev = swapPrev;
  swapPrev = { at: now, pags };
  return prev && now > prev.at ? ((pags - prev.pags) * 4096) / 2 ** 20 / ((now - prev.at) / 1000) : 0;
}
function leerSenales() {
  const m = meminfo(), p = psi('/proc/pressure/memory');
  const total = m.MemTotal, disponible = m.MemAvailable;
  return { total, disponibleB: disponible, s: { disponible: (disponible / total) * 100, psiSome10: p.some10, psiSome60: p.some60, psiFull10: p.full10, swapIn: Math.round(swapIn() * 10) / 10 } as Senales };
}

// ---------- estado, registro y ejecución ----------

type Entrada = { at: number; tipo: Accion['tipo'] | 'nivel' | 'error'; id?: string; nombre?: string; texto: string };
const REG_FILE = path.join(DATA, 'gestor.json');
let registro: Entrada[] = (() => { try { return JSON.parse(fs.readFileSync(REG_FILE, 'utf8')).registro || []; } catch { return []; } })();
const anotar = (e: Omit<Entrada, 'at'>) => {
  registro.push({ at: Date.now(), ...e });
  registro = registro.slice(-150);
  try { fs.writeFileSync(REG_FILE, JSON.stringify({ registro })); } catch { /* sin disco: se queda en memoria */ }
};

/** null hasta la primera lectura: así un reinicio no parte de un nivel inventado. */
let suave: Suave | null = null;
let ultimas: Senales | null = null;
let ultimaDescongelacion = 0;
/** Las que ha congelado el gestor: id → desde cuándo y por qué. */
const congeladas = new Map<string, { desde: number; motivo: string }>();

/** En un Mac está siempre apagado: no se puede congelar una sesión entera, y macOS ya comprime y reparte su memoria. */
export const config = () => ({ activo: !MAC && (CFG.gestor?.activo ?? true), modo: (CFG.gestor?.modo || 'equilibrado') as Modo });
export function setConfig(p: { activo?: boolean; modo?: Modo }) {
  const c = { ...config(), ...(typeof p.activo === 'boolean' ? { activo: p.activo } : {}), ...(p.modo && p.modo in UMBRALES ? { modo: p.modo } : {}) };
  saveCfg({ gestor: c });
  if (!c.activo) soltarTodo('Gestor apagado: suelto las sesiones que tenía congeladas.');
  return c;
}

/** Si el gestor pide frenar las sesiones nuevas (el monitor lo junta con su freno por %). */
export function frenoGestor(): string | null {
  if (!config().activo) return null;
  if (suave?.nivel === 'critico') return 'El gestor de memoria ve la máquina al límite: las sesiones nuevas se crean en pausa hasta que haya aire.';
  if (suave?.nivel === 'tenso') return 'El gestor de memoria ve la memoria justa: las sesiones nuevas se crean en pausa hasta que se recupere.';
  return null;
}

export function estadoGestor() {
  return {
    ...config(), nivel: suave?.nivel ?? 'normal', senales: ultimas,
    congeladas: [...congeladas.entries()].map(([id, c]) => ({ id, nombre: S.sessions.get(id)?.row.name || id.slice(0, 8), ...c })),
    registro: registro.slice(-40).reverse(),
  };
}

/** Descongela una sesión (al escribirle, al pulsar «Descongelar» o al cerrarla). */
export function descongelar(id: string, porque: string) {
  const dir = scopes().get(id.slice(0, 8));
  if (dir) try { congelarScope(dir, false); } catch { /* ya no existe */ }
  const s = S.sessions.get(id);
  if (congeladas.delete(id)) anotar({ tipo: 'descongelar', id, nombre: s?.row.name, texto: porque });
  if (s?.congelada) { s.congelada = null; S.changed(); }
}

S.bus.on('descongelada', (id: string, porque: string) => {
  if (congeladas.delete(id)) anotar({ tipo: 'descongelar', id, nombre: S.sessions.get(id)?.row.name, texto: porque });
});

function soltarTodo(porque: string) {
  for (const id of [...congeladas.keys()]) descongelar(id, porque);
}

async function vuelta() {
  const cfg = config();
  const { total, disponibleB, s } = leerSenales();
  ultimas = s;
  const inst = nivelDe(s, cfg.modo);
  const antes = suave?.nivel ?? null;
  suave = suave ? suavizar(suave, inst) : { nivel: inst, candidato: inst, racha: 0 };
  if (antes && suave.nivel !== antes) anotar({ tipo: 'nivel', texto: `${NOMBRE[antes]} → ${NOMBRE[suave.nivel]} (${Math.round(s.disponible)} % disponible, presión ${s.psiSome10.toFixed(0)} %, swap leído ${s.swapIn} MB/s)` });
  if (!cfg.activo) return;

  const dirs = scopes();
  const now = Date.now();
  // Lo que se ha cerrado o descongelado por otro lado deja de contar como congelado.
  for (const id of [...congeladas.keys()]) {
    const ses = S.sessions.get(id), dir = dirs.get(id.slice(0, 8));
    if (!ses?.alive || !dir || !estadoScope(dir).congelado) { congeladas.delete(id); if (ses?.congelada) { ses.congelada = null; S.changed(); } }
  }
  const lista: SesionG[] = [...S.sessions.values()].filter((x) => x.alive && !x.row.archived).map((x) => {
    const dir = dirs.get(x.id.slice(0, 8));
    const e = dir ? estadoScope(dir) : null;
    const c = congeladas.get(x.id);
    return {
      id: x.id, nombre: x.row.name, estado: x.status, viva: x.alive && !!dir, hija: !!x.row.parent_id,
      vistaHace: now - (x.row.seen_at || 0),
      quietaHace: x.status === 'idle' ? now - (S.reposoDesde(x) || now) : 0,
      ocupada: x.pending.size > 0 || x.bgTasks > 0 || x.queue.length > 0, fijada: !!x.row.pinned,
      congelada: !!c, congeladaHace: c ? now - c.desde : 0, mem: e ? e.ram + e.swap : 0,
    };
  });

  for (const a of decidir(suave.nivel, lista, { total, disponible: disponibleB, modo: cfg.modo, desdeDescongelar: now - ultimaDescongelacion })) {
    const ses = S.sessions.get(a.id), dir = dirs.get(a.id.slice(0, 8));
    if (!ses || !dir) continue;
    if (a.tipo === 'descongelar' && S.brake.hard) continue; // con parada o pánico puestos, nada se suelta solo
    try {
      if (a.tipo === 'dormir') {
        if (ses.status !== 'idle' || ses.pending.size || ses.bgTasks || ses.queue.length) continue; // ha cambiado mientras decidía
        await S.sleepSession(ses);
        anotar({ tipo: 'dormir', id: a.id, nombre: a.nombre, texto: `Dormida: ${a.motivo}.` });
      } else if (a.tipo === 'congelar') {
        congelarScope(dir, true);
        recortarScope(dir, estadoScope(dir).ram * 0.5); // lo congelado no lo necesita ya: que el sistema se lo lleve al swap
        const motivo = `Congelada: ${a.motivo}.`;
        congeladas.set(a.id, { desde: now, motivo });
        ses.congelada = { desde: now, motivo };
        S.changed();
        anotar({ tipo: 'congelar', id: a.id, nombre: a.nombre, texto: motivo });
        S.bus.emit('gestor', `«${a.nombre}» congelada para dar aire a la máquina. Seguirá sola cuando haya memoria.`);
      } else {
        descongelar(a.id, `Descongelada: ${a.motivo}.`);
        ultimaDescongelacion = now;
      }
    } catch (e: any) {
      anotar({ tipo: 'error', id: a.id, nombre: a.nombre, texto: `No he podido ${a.tipo === 'dormir' ? 'dormirla' : a.tipo === 'congelar' ? 'congelarla' : 'descongelarla'}: ${e.message}` });
    }
  }
}
const NOMBRE: Record<Nivel, string> = { holgado: 'Holgado', normal: 'Normal', tenso: 'Tenso', critico: 'Crítico' };

export function iniciarGestor() {
  if (MAC) return;
  // Si el servidor se reinició con sesiones congeladas, no sé por qué lo estaban: las suelto y vuelvo a decidir.
  for (const [, dir] of scopes()) {
    try { if (estadoScope(dir).congelado) congelarScope(dir, false); } catch { /* nada */ }
  }
  let enCurso = false;
  setInterval(async () => {
    if (enCurso) return;
    enCurso = true;
    try { await vuelta(); } catch (e: any) { console.error('gestor', e.message); } finally { enCurso = false; }
  }, 30e3);
}
