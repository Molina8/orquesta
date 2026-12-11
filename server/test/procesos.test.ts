import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreMcp, clasificar, repartoMemoria, informe, type ProcCrudo } from '../src/procesos.ts';

const P = (pid: number, ppid: number, comm: string, args: string, extra: Partial<ProcCrudo> = {}): ProcCrudo =>
  ({ pid, ppid, comm, args, uid: 1000, estado: 'S', ram: 10 * 2 ** 20, swap: 0, cpu: 0, contenedor: false, ...extra });

test('nombreMcp: saca el nombre del servidor MCP de su línea de órdenes', () => {
  assert.equal(nombreMcp('/home/u/.local/node/bin/node /home/u/.npm/_npx/af75/node_modules/.bin/rea mcp'), 'rea');
  assert.equal(nombreMcp('node /home/u/.npm/_npx/98/node_modules/.bin/playwright-mcp --headless --browser chromium'), 'playwright');
  assert.equal(nombreMcp('npm exec @playwright/mcp@latest --headless --browser chromium'), 'playwright');
  assert.equal(nombreMcp('sh -c playwright-mcp --headless'), 'playwright');
  assert.equal(nombreMcp('npm exec firebase-tools@latest mcp'), 'firebase', 'el paquete y su programa son el mismo MCP');
  assert.equal(nombreMcp('node /x/node_modules/.bin/firebase mcp'), 'firebase');
  assert.equal(nombreMcp('npx -y @upstash/context7-mcp'), 'context7');
  assert.equal(nombreMcp('uvx mcp-server-fetch'), 'fetch');
  assert.equal(nombreMcp('node server/index.js'), null);
});

test('clasificar: reconoce agentes, MCP, navegadores, vídeo, desarrollo, Orquesta y sistema', () => {
  const c = (comm: string, args: string, extra: Partial<ProcCrudo> = {}) => clasificar(P(1, 0, comm, args, extra), 1000);
  assert.deepEqual(c('claude', '/home/u/.local/bin/claude --session-id x --name Hola'), { tipo: 'agente', nombre: 'Claude Code' });
  assert.deepEqual(c('2.1.337', '/home/u/.local/share/claude/versions/2.1.337 --print --sdk-url https://x'), { tipo: 'agente', nombre: 'Claude Code (remoto)' });
  assert.deepEqual(c('codex', '/usr/bin/codex acp'), { tipo: 'agente', nombre: 'Codex' });
  assert.deepEqual(c('MainThread', 'node /x/.bin/rea mcp'), { tipo: 'mcp', nombre: 'rea' });
  assert.deepEqual(c('chrome', '/home/u/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome --type=renderer'), { tipo: 'navegador', nombre: 'Chrome de Playwright' });
  assert.deepEqual(c('chrome-headless', '/home/u/.cache/hyperframes/chrome/chrome-headless-shell --type=gpu-process'), { tipo: 'navegador', nombre: 'Chrome de HyperFrames' });
  assert.deepEqual(c('ffmpeg', 'ffmpeg -i a.mp4 b.mp4'), { tipo: 'video', nombre: 'ffmpeg' });
  assert.deepEqual(c('node', '/usr/bin/node /p/node_modules/astro/bin/astro.mjs dev --port 4321'), { tipo: 'dev', nombre: 'Astro' });
  assert.deepEqual(c('MainThread', 'node /p/node_modules/.pnpm/vite@7/node_modules/vite/bin/vite.js'), { tipo: 'dev', nombre: 'Vite' });
  assert.deepEqual(c('node', '/usr/bin/node --import tsx /home/u/orquesta/server/src/index.ts'), { tipo: 'orquesta', nombre: 'Servidor de Orquesta' });
  assert.deepEqual(c('python', '/home/u/.orquesta/voz/bin/python /home/u/orquesta/server/voz.py'), { tipo: 'orquesta', nombre: 'Voz (dictado)' });
  assert.deepEqual(c('dockerd', '/usr/bin/dockerd -H fd://', { uid: 0 }), { tipo: 'contenedor', nombre: 'Docker' });
  assert.deepEqual(c('uvicorn', '/usr/local/bin/python3 /usr/local/bin/uvicorn app.main:app', { uid: 0, contenedor: true }), { tipo: 'contenedor', nombre: 'uvicorn' });
  assert.deepEqual(c('systemd-journal', '/usr/lib/systemd/systemd-journald', { uid: 0 }), { tipo: 'sistema', nombre: 'systemd-journal' });
  assert.deepEqual(c('kswapd0', '', { uid: 0 }), { tipo: 'sistema', nombre: 'Núcleo de Linux' });
  assert.deepEqual(c('node', 'node server/index.js'), { tipo: 'otro', nombre: 'node · index.js' });
  assert.deepEqual(c('htop', 'htop'), { tipo: 'otro', nombre: 'htop' });
});

test('repartoMemoria: separa programas, caché que se libera sola, núcleo y libre', () => {
  const k = 1024;
  const m = repartoMemoria({
    MemTotal: 16000 * k, MemFree: 1000 * k, MemAvailable: 6000 * k, AnonPages: 8000 * k, Shmem: 500 * k,
    Buffers: 100 * k, Cached: 4500 * k, SReclaimable: 400 * k, SwapTotal: 12000 * k, SwapFree: 7000 * k,
  });
  assert.equal(m.total, 16000 * k);
  assert.equal(m.programas, 8000 * k);
  assert.equal(m.compartida, 500 * k);
  assert.equal(m.cache, (100 + 4500 - 500 + 400) * k);
  assert.equal(m.libre, 1000 * k);
  assert.equal(m.nucleo, (16000 - 1000 - 8000 - 500 - 4500) * k);
  assert.equal(m.swap, 5000 * k);
  assert.equal(m.enUso, 63, 'el mismo % que la gráfica: todo menos lo disponible');
});

test('informe: atribuye cada proceso a su sesión y agrupa por tipo y por sesión', () => {
  const MB = 2 ** 20;
  const procs = [
    P(1, 0, 'systemd', '/sbin/init', { uid: 0, ram: 5 * MB }),
    P(10, 1, 'tmux: server', 'tmux', { ram: 2 * MB }),
    P(100, 10, 'bash', 'bash', { ram: 1 * MB }),                           // panel de la sesión A
    P(101, 100, 'claude', '/x/claude --session-id a', { ram: 200 * MB, cpu: 3 }),
    P(102, 101, 'MainThread', 'node /x/.bin/rea mcp', { ram: 50 * MB, swap: 30 * MB }),
    P(103, 101, 'ffmpeg', 'ffmpeg -i x', { ram: 300 * MB, cpu: 450 }),
    P(200, 10, 'bash', 'bash', { ram: 1 * MB }),                           // panel de la sesión B
    P(201, 200, 'claude', '/x/claude --session-id b', { ram: 180 * MB }),
    P(202, 201, 'MainThread', 'node /x/.bin/rea mcp', { ram: 40 * MB, swap: 20 * MB }),
    P(210, 201, 'npm exec @playw', 'npm exec @playwright/mcp@latest --headless', { ram: 20 * MB }), // una copia = tres procesos
    P(211, 210, 'sh', 'sh -c playwright-mcp --headless', { ram: 1 * MB }),
    P(212, 211, 'node', 'node /x/.bin/playwright-mcp --headless', { ram: 30 * MB }),
    P(300, 1, 'claude', '/x/claude -p --output-format stream-json', { ram: 60 * MB, estado: 'T' }), // fuera de Orquesta
    P(301, 300, 'MainThread', 'node /x/.bin/rea mcp', { ram: 30 * MB, estado: 'T' }),
  ];
  const r = informe(procs, {
    uid: 1000, cores: 12,
    raices: [{ pid: 100, id: 'a', nombre: 'Sesión A' }, { pid: 200, id: 'b', nombre: 'Sesión B' }],
    cwd: (pid) => (pid === 300 ? '/home/u/instagram' : null), home: '/home/u',
  });

  const rea = r.tipos.find((t) => t.tipo === 'mcp' && t.nombre === 'rea')!;
  assert.equal(rea.n, 3, 'tres procesos de rea');
  assert.equal(rea.copias, 3, 'y tres copias');
  const pw = r.tipos.find((t) => t.nombre === 'playwright')!;
  assert.equal(pw.n, 3);
  assert.equal(pw.copias, 1, 'npm exec → sh → node es una sola copia');
  assert.equal(rea.ram, 120 * MB);
  assert.equal(rea.swap, 50 * MB);
  assert.equal(rea.sesiones, 3, 'una por cada sesión (dos de Orquesta y una de fuera)');

  const a = r.sesiones.find((s) => s.id === 'a')!;
  assert.equal(a.nombre, 'Sesión A');
  assert.equal(a.ram, (1 + 200 + 50 + 300) * MB);
  assert.equal(a.cpu, 453);
  assert.deepEqual(a.partes.map((p) => p.nombre), ['ffmpeg', 'Claude Code', 'rea', 'bash'], 'ordenadas por lo que gastan');

  const fuera = r.sesiones.find((s) => s.nombre.includes('instagram'))!;
  assert.equal(fuera.id, null);
  assert.equal(fuera.ram, 90 * MB);
  assert.match(fuera.nombre, /^Claude Code fuera de Orquesta · ~\/instagram$/);

  const resto = r.sesiones.find((s) => s.nombre === 'Fuera de las sesiones')!;
  assert.equal(resto.ram, 7 * MB, 'systemd y tmux');

  const ff = r.procesos.find((p) => p.pid === 103)!;
  assert.equal(ff.sesion, 'Sesión A');
  assert.equal(ff.tipo, 'video');

  assert.ok(r.pistas.some((p) => /rea/.test(p) && /3 copias/.test(p)), 'avisa de las copias repetidas de un MCP');
  assert.ok(r.pistas.some((p) => /congelad/.test(p)), 'avisa de los procesos congelados');
  assert.ok(r.pistas.some((p) => /ffmpeg/.test(p) && /4,5 núcleos/.test(p)), 'avisa de quien se come la CPU');
});
