// Vista avanzada del monitor: qué programas se comen la RAM y la CPU de verdad, de quién son y qué llama la atención.
// Solo se calcula cuando alguien abre esa vista (no en cada tic del monitor): lee /proc entero, unos 20-40 ms.
import fs from 'node:fs';
import os from 'node:os';
import { HOME } from './config.ts';
import { MAC, carpetasMac, memoriaMac, procesosMac } from './mac.ts';

export type Tipo = 'agente' | 'mcp' | 'navegador' | 'video' | 'dev' | 'orquesta' | 'contenedor' | 'sistema' | 'otro';
/** Un proceso tal cual sale de /proc. ram = memoria propia (RssAnon), swap = lo suyo echado a disco, cpu = % de un núcleo. */
export type ProcCrudo = { pid: number; ppid: number; comm: string; args: string; uid: number; estado: string; ram: number; swap: number; cpu: number; contenedor: boolean };
export type Raiz = { pid: number; id: string; nombre: string };
type Suma = { n: number; ram: number; swap: number; cpu: number };
/** n = procesos; copias = los que no cuelgan de otro del mismo grupo (npm exec → sh → node es una copia). */
export type Grupo = Suma & { tipo: Tipo; nombre: string; copias: number };

// ---------- quién es cada proceso ----------

const base = (t: string) => t.split('/').pop() || t;
/** El nombre de un servidor MCP a partir de su línea de órdenes (rea, playwright, context7…), o null si no lo es. */
export function nombreMcp(args: string): string | null {
  const toks = args.split(/\s+/).filter(Boolean);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.startsWith('-')) continue;
    if (t === 'mcp' && i > 0) return limpiarMcp(toks[i - 1]);
    if (/mcp/i.test(t)) return limpiarMcp(t);
  }
  return null;
}
function limpiarMcp(t: string) {
  let s = t.replace(/(.)@[^/@]+$/, '$1'); // sin @latest ni @1.2.3
  let scope = '';
  const m = s.match(/^@([^/]+)\/(.+)$/);
  if (m) { scope = m[1]; s = m[2]; }
  s = base(s).replace(/^mcp[-_]server[-_]|^mcp[-_]|[-_]mcp[-_]server$|[-_]mcp$|^mcp$/i, '');
  s ||= scope || t;
  return ALIAS_MCP[s] || s;
}

/** Paquetes cuyo programa se llama de otra forma: `npm exec firebase-tools mcp` acaba lanzando `firebase mcp`. */
const ALIAS_MCP: Record<string, string> = { 'firebase-tools': 'firebase' };

const DEV: Record<string, string> = { astro: 'Astro', vite: 'Vite', next: 'Next.js', nuxt: 'Nuxt', webpack: 'webpack', remotion: 'Remotion', esbuild: 'esbuild' };
const INTERPRETES = /^(node|python[\d.]*|bun|deno|ruby|java|perl|php)$/;

/** De qué tipo es un proceso y con qué nombre se reconoce. */
export function clasificar(p: ProcCrudo, uidPropio: number): { tipo: Tipo; nombre: string } {
  const { comm, args } = p;
  const exe = base(args.split(/\s+/)[0] || '');
  if (!args) return { tipo: 'sistema', nombre: 'Núcleo de Linux' }; // hilos del núcleo: sin línea de órdenes
  // Agentes
  if (comm === 'claude' || exe === 'claude') return { tipo: 'agente', nombre: 'Claude Code' };
  if (/\/claude\/versions\/\d/.test(args.split(/\s+/)[0])) return { tipo: 'agente', nombre: args.includes('--sdk-url') ? 'Claude Code (remoto)' : 'Claude Code' };
  if (comm === 'codex' || exe === 'codex') return { tipo: 'agente', nombre: 'Codex' };
  if (/antigravity|gemini/i.test(exe)) return { tipo: 'agente', nombre: 'Antigravity' };
  if (comm === 'opencode' || exe === 'opencode') return { tipo: 'agente', nombre: 'OpenCode' };
  // Navegadores (antes que MCP: el Chrome de Playwright lleva «mcp» en su carpeta de datos)
  if (/^(chrome|chromium|headless_shell|firefox|msedge)/.test(comm) || /^(chrome|chromium|headless_shell|firefox)/.test(exe)) {
    const nombre = /ms-playwright/.test(args) ? 'Chrome de Playwright' : /hyperframes/.test(args) ? 'Chrome de HyperFrames'
      : /puppeteer/.test(args) ? 'Chrome de Puppeteer' : /remotion/.test(args) ? 'Chrome de Remotion' : /firefox/.test(comm + exe) ? 'Firefox' : 'Chrome';
    return { tipo: 'navegador', nombre };
  }
  // Vídeo
  if (comm === 'ffmpeg' || comm === 'ffprobe') return { tipo: 'video', nombre: comm };
  if (/\bremotion\b.*\brender\b/.test(args)) return { tipo: 'video', nombre: 'Remotion (render)' };
  if (/\bhyperframes\b.*\brender\b/.test(args)) return { tipo: 'video', nombre: 'HyperFrames (render)' };
  // Orquesta
  if (/orquesta/i.test(args) && /server\/src\/index\.ts/.test(args)) return { tipo: 'orquesta', nombre: 'Servidor de Orquesta' };
  if (/orquesta/i.test(args) && /voz\.py/.test(args)) return { tipo: 'orquesta', nombre: 'Voz (dictado)' };
  if (comm.startsWith('tmux')) return { tipo: 'orquesta', nombre: 'tmux' };
  // Servidores MCP
  const mcp = nombreMcp(args);
  if (mcp) return { tipo: 'mcp', nombre: mcp };
  // Servidores de desarrollo
  const dev = args.match(/node_modules\/(astro|vite|next|nuxt|webpack|remotion)\/|\.bin\/(astro|vite|next|nuxt|webpack|remotion)\b/);
  if (dev) return { tipo: 'dev', nombre: DEV[dev[1] || dev[2]] };
  if (comm === 'esbuild') return { tipo: 'dev', nombre: 'esbuild' };
  // Docker y lo que corre dentro
  if (/^(dockerd|containerd|containerd-shim|docker-proxy|runc)/.test(comm)) return { tipo: 'contenedor', nombre: 'Docker' };
  if (p.contenedor) return { tipo: 'contenedor', nombre: comm };
  if (p.uid !== uidPropio) return { tipo: 'sistema', nombre: comm };
  if (INTERPRETES.test(comm)) {
    const script = args.split(/\s+/).slice(1).find((t) => !t.startsWith('-') && /[./]/.test(t));
    return { tipo: 'otro', nombre: script ? `${comm} · ${base(script)}` : comm };
  }
  return { tipo: 'otro', nombre: comm };
}

// ---------- reparto de la memoria ----------

/** De dónde sale el % de la gráfica: programas, memoria compartida, núcleo, caché (que el sistema suelta sola) y libre. En bytes. */
export function repartoMemoria(m: Record<string, number>) {
  const total = m.MemTotal || 0, libre = m.MemFree || 0;
  const programas = m.AnonPages || 0, compartida = m.Shmem || 0;
  const cache = Math.max(0, (m.Buffers || 0) + (m.Cached || 0) - compartida + (m.SReclaimable || 0));
  return {
    total, libre, programas, compartida, cache,
    nucleo: Math.max(0, total - libre - programas - compartida - cache),
    swap: (m.SwapTotal || 0) - (m.SwapFree || 0), swapTotal: m.SwapTotal || 0,
    enUso: total ? Math.round((1 - (m.MemAvailable || 0) / total) * 100) : 0,
  };
}

// ---------- el informe ----------

const FUERA = 'Fuera de las sesiones';
const tam = (b: number) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1).replace('.', ',')} GB` : `${Math.round(b / 2 ** 20)} MB`);
const nucleos = (cpu: number) => (cpu / 100).toFixed(1).replace('.', ',');
const peso = (x: { ram: number; swap: number }) => x.ram + x.swap;
const sumar = (a: Suma, p: { ram: number; swap: number; cpu: number }) => { a.n++; a.ram += p.ram; a.swap += p.swap; a.cpu += p.cpu; };
const cero = (): Suma => ({ n: 0, ram: 0, swap: 0, cpu: 0 });

type Ctx = { uid: number; cores: number; raices: Raiz[]; cwd: (pid: number) => string | null; home: string; usuario?: (uid: number) => string };

export function informe(procs: ProcCrudo[], ctx: Ctx) {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const raices = new Map(ctx.raices.map((r) => [r.pid, r]));
  const tipoDe = new Map(procs.map((p) => [p.pid, clasificar(p, ctx.uid)]));
  // Dueño: la sesión de Orquesta de la que cuelga, el Claude Code de fuera más alto del que cuelga, o nadie.
  const memo = new Map<number, { id: string | null; nombre: string }>();
  const dueno = (pid: number) => {
    if (memo.has(pid)) return memo.get(pid)!;
    let cur = byPid.get(pid), claudeFuera: ProcCrudo | null = null, r: { id: string | null; nombre: string } | null = null;
    const vistos = new Set<number>();
    while (cur && !vistos.has(cur.pid)) {
      vistos.add(cur.pid);
      const raiz = raices.get(cur.pid);
      if (raiz) { r = { id: raiz.id, nombre: raiz.nombre }; break; }
      const t = tipoDe.get(cur.pid)!;
      if (t.tipo === 'agente' && t.nombre.startsWith('Claude Code')) claudeFuera = cur;
      cur = byPid.get(cur.ppid);
    }
    if (!r && claudeFuera) {
      const cwd = ctx.cwd(claudeFuera.pid);
      r = { id: null, nombre: `Claude Code fuera de Orquesta${cwd ? ` · ${cwd.replace(ctx.home, '~')}` : ''}` };
    }
    r ||= { id: null, nombre: FUERA };
    memo.set(pid, r);
    return r;
  };

  const tipos = new Map<string, Grupo & { duenos: Set<string> }>();
  const sesiones = new Map<string, Suma & { id: string | null; nombre: string; partes: Map<string, Grupo> }>();
  for (const p of procs) {
    const t = tipoDe.get(p.pid)!, d = dueno(p.pid);
    const kt = `${t.tipo}\0${t.nombre}`;
    if (!tipos.has(kt)) tipos.set(kt, { ...t, ...cero(), copias: 0, duenos: new Set() });
    const g = tipos.get(kt)!; sumar(g, p); g.duenos.add(d.nombre);
    const padre = tipoDe.get(p.ppid);
    const copia = !padre || padre.tipo !== t.tipo || padre.nombre !== t.nombre;
    if (copia) g.copias++;
    if (!sesiones.has(d.nombre)) sesiones.set(d.nombre, { ...d, ...cero(), partes: new Map() });
    const s = sesiones.get(d.nombre)!; sumar(s, p);
    if (!s.partes.has(kt)) s.partes.set(kt, { ...t, ...cero(), copias: 0 });
    sumar(s.partes.get(kt)!, p); if (copia) s.partes.get(kt)!.copias++;
  }
  const porPeso = <T extends { ram: number; swap: number }>(a: T, b: T) => peso(b) - peso(a);
  const listaTipos = [...tipos.values()].map(({ duenos, ...g }) => ({ ...g, sesiones: duenos.size })).filter((g) => peso(g) || g.cpu).sort(porPeso);
  const listaSesiones = [...sesiones.values()].map((s) => ({ ...s, partes: [...s.partes.values()].filter((g) => peso(g) || g.cpu).sort(porPeso) })).sort(porPeso);

  const vista = (p: ProcCrudo) => ({
    pid: p.pid, ...tipoDe.get(p.pid)!, sesion: dueno(p.pid).nombre, estado: p.estado,
    ram: p.ram, swap: p.swap, cpu: p.cpu, args: p.args.slice(0, 400),
    usuario: p.uid === ctx.uid ? null : (ctx.usuario?.(p.uid) ?? (p.uid === 0 ? 'root' : String(p.uid))),
  });
  const top = new Set([...procs].sort(porPeso).slice(0, 60).concat([...procs].sort((a, b) => b.cpu - a.cpu).slice(0, 15).filter((p) => p.cpu > 0)));
  const procesos = [...top].sort(porPeso).map(vista);

  // Lo que llama la atención, dicho en claro.
  const pistas: string[] = [];
  const mcps = listaTipos.filter((g) => g.tipo === 'mcp');
  const repetidos = mcps.filter((g) => g.copias >= 3);
  if (repetidos.length) {
    const total = mcps.reduce((a, g) => a + peso(g), 0), n = mcps.reduce((a, g) => a + g.n, 0);
    pistas.push(`Los servidores MCP ocupan ${tam(total)} entre RAM y swap en ${n} procesos: ${repetidos.slice(0, 4).map((g) => `${g.nombre}, ${g.copias} copias (${tam(peso(g))})`).join('; ')}. Cada sesión de Claude abierta arranca los suyos aunque esté en reposo; dormir las sesiones en reposo los cierra.`);
  }
  const congelados = procs.filter((p) => p.estado === 'T');
  const pesoCongelados = congelados.reduce((a, p) => a + peso(p), 0);
  if (pesoCongelados >= 50 * 2 ** 20) {
    const de = [...new Set(congelados.map((p) => dueno(p.pid).nombre))];
    pistas.push(`${congelados.length} procesos congelados (detenidos sin cerrar, por Ctrl+Z o por el programa que los lanzó) retienen ${tam(pesoCongelados)}: ${de.slice(0, 3).join(', ')}.`);
  }
  for (const p of [...procs].filter((p) => p.cpu > 100).sort((a, b) => b.cpu - a.cpu).slice(0, 2)) {
    const t = tipoDe.get(p.pid)!, d = dueno(p.pid);
    pistas.push(`${t.nombre}${d.nombre !== FUERA ? ` (${d.nombre})` : ''} está usando ${nucleos(p.cpu)} núcleos de ${ctx.cores}.`);
  }
  return { tipos: listaTipos, sesiones: listaSesiones, procesos, pistas };
}

// ---------- lectura de /proc ----------

const TICK = 100, PAGE = 4096;
type Toma = { at: number; ticks: Map<number, { t: number; start: number }> };
/** En un Mac la memoria de cada proceso incluye lo que comparte con otros, y no se sabe cuánto tiene en el disco. */
async function leerMac(): ReturnType<typeof leerLinux> {
  const l = await procesosMac();
  return {
    procs: l.map((p) => ({ pid: p.pid, ppid: p.ppid, comm: p.comm, args: p.args, uid: p.uid, estado: p.estado, ram: p.rss, swap: 0, contenedor: false })),
    toma: { at: Date.now(), ticks: new Map(l.map((p) => [p.pid, { t: p.cpu * TICK, start: p.desde }])) },
  };
}
const leer = () => (MAC ? leerMac() : leerLinux());
async function leerLinux(): Promise<{ procs: Omit<ProcCrudo, 'cpu'>[]; toma: Toma }> {
  const procs: Omit<ProcCrudo, 'cpu'>[] = [];
  const ticks = new Map<number, { t: number; start: number }>();
  const propio = process.getuid?.() ?? 0;
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
      const close = st.lastIndexOf(')');
      const comm = st.slice(st.indexOf('(') + 1, close);
      const f = st.slice(close + 2).split(' ');
      const status = fs.readFileSync(`/proc/${d}/status`, 'utf8');
      const kb = (k: string) => Number(status.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] || 0) * 1024;
      const uid = Number(status.match(/^Uid:\s+(\d+)/m)?.[1] ?? -1);
      const args = fs.readFileSync(`/proc/${d}/cmdline`).toString('utf8').replace(/\0/g, ' ').trim();
      let contenedor = false;
      if (uid !== propio) { try { contenedor = /docker|containerd|libpod|kubepods/.test(fs.readFileSync(`/proc/${d}/cgroup`, 'utf8')); } catch { /* sin permiso */ } }
      const pid = Number(d);
      ticks.set(pid, { t: Number(f[11]) + Number(f[12]), start: Number(f[19]) });
      // Sin RssAnon (raro) se cae a RSS total, que cuenta también lo compartido.
      const ram = status.includes('RssAnon:') ? kb('RssAnon') : Number(f[21]) * PAGE;
      procs.push({ pid, ppid: Number(f[1]), comm, args, uid, estado: f[0], ram, swap: kb('VmSwap'), contenedor });
    } catch { /* el proceso acaba de terminar */ }
  }
  return { procs, toma: { at: Date.now(), ticks } };
}

let previa: Toma | null = null;
let ultimo: { at: number; r: ReturnType<typeof construir> } | null = null;
let usuarios: Map<number, string> | null = null;
const nombreUsuario = (uid: number) => {
  if (!usuarios) {
    usuarios = new Map();
    try { for (const l of fs.readFileSync('/etc/passwd', 'utf8').split('\n')) { const c = l.split(':'); if (c.length > 2) usuarios.set(Number(c[2]), c[0]); } } catch { /* sin /etc/passwd */ }
  }
  return usuarios.get(uid) ?? String(uid);
};

function construir(raices: Raiz[], procs: ProcCrudo[], carpetas?: Map<number, string>) {
  const mem = MAC ? memoriaMac() : Object.fromEntries(fs.readFileSync('/proc/meminfo', 'utf8').split('\n').filter(Boolean)
    .map((l) => { const [k, v] = l.split(':'); return [k, parseInt(v) * 1024]; }));
  const cores = os.cpus().length;
  const cwd = (pid: number) => { if (carpetas) return carpetas.get(pid) ?? null; try { return fs.readlinkSync(`/proc/${pid}/cwd`); } catch { return null; } };
  return { at: Date.now(), cores, memoria: repartoMemoria(mem), ...informe(procs, { uid: process.getuid?.() ?? 0, cores, raices, cwd, home: HOME, usuario: nombreUsuario }) };
}

/** El informe de ahora. La CPU sale de comparar con la lectura anterior; si no la hay (o es vieja), se toman dos seguidas. */
export async function procesosAhora(raices: Raiz[]) {
  if (ultimo && Date.now() - ultimo.at < 1500) return ultimo.r; // varias pantallas mirando a la vez
  if (!previa || Date.now() - previa.at > 15e3) { previa = (await leer()).toma; await new Promise((r) => setTimeout(r, 700)); }
  const { procs, toma } = await leer();
  const dt = (toma.at - previa.at) / 1000;
  const conCpu: ProcCrudo[] = procs.map((p) => {
    const a = toma.ticks.get(p.pid)!, b = previa!.ticks.get(p.pid);
    return { ...p, cpu: b && b.start === a.start && dt > 0 ? Math.round(Math.max(0, a.t - b.t) / TICK / dt * 100) : 0 };
  });
  previa = toma;
  const r = construir(raices, conCpu, MAC ? await carpetasMac(procs.filter((p) => p.comm === 'claude').map((p) => p.pid)) : undefined);
  ultimo = { at: Date.now(), r };
  return r;
}
