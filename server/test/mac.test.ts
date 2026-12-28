import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { leerPs, leerMemoria, leerLsofCwd, leerLsofPuertos, nivelPresion } from '../src/mac.ts';
import { repartoMemoria } from '../src/procesos.ts';

const enMac = { skip: process.platform !== 'darwin' && 'solo en un Mac' };
const MB = 2 ** 20;

test('leerPs: junta las dos listas de ps, con rutas con espacios, y reconoce a Claude Code por su ejecutable', () => {
  const nombres = [
    '    1 /sbin/launchd',
    '  501 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '  777 /Users/ana/.local/share/claude/versions/2.1.358',
    '  778 claude',
    '  900 node',
  ].join('\n');
  const datos = [
    '    1     0     0 Ss    12345    1:02.50 Mon Dec 28 08:01:02 2026     /sbin/launchd',
    '  501     1   501 S    204800  123:45.60 Mon Dec 28 09:10:11 2026     /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --type=renderer',
    '  777   900   501 S+   307200    0:09.99 Mon Dec 28 10:00:00 2026     /Users/ana/.local/share/claude/versions/2.1.358 --resume abc',
    '  778   900   501 T    102400    0:00.10 Sun Dec  6 10:00:00 2026     claude --session-id x',
    '  900     1   501 S      1024    0:00.00 Mon Dec 28 10:00:00 2026     node --import tsx /Users/ana/orquesta/server/src/index.ts',
    '  999     1   501 Z         0    0:00.00 Mon Dec 28 10:00:00 2026     (nada)',
  ].join('\n');
  const l = new Map(leerPs(nombres, datos).map((p) => [p.pid, p]));
  assert.equal(l.size, 6, 'uno que ha acabado entre las dos listas no rompe nada');
  assert.deepEqual({ ...l.get(501)!, desde: 0 }, { pid: 501, ppid: 1, uid: 501, estado: 'S', rss: 200 * MB, cpu: 7425.6, desde: 0, comm: 'Google Chrome', args: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --type=renderer' });
  assert.equal(l.get(777)!.comm, 'claude', 'su ejecutable se llama como la versión');
  assert.equal(l.get(778)!.comm, 'claude');
  assert.equal(l.get(778)!.estado, 'T', 'detenido');
  assert.equal(l.get(1)!.cpu, 62.5);
  assert.equal(l.get(778)!.desde, new Date(2026, 11, 6, 10, 0, 0).getTime());
});

test('leerMemoria: lo usado es lo que cuenta el Monitor de Actividad, y el reparto suma el total', () => {
  const vm = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10000.
Pages active:                            300000.
Pages inactive:                          290000.
Pages speculative:                         5000.
Pages throttled:                              0.
Pages wired down:                        100000.
Pages purgeable:                          20000.
"Translation faults":                 123456789.
File-backed pages:                       200000.
Anonymous pages:                         395000.
Pages stored in compressor:              300000.
Pages occupied by compressor:            120000.
Swapins:                                      0.`;
  const m = leerMemoria(16 * 2 ** 30, vm, 'total = 2048.00M  used = 1023.25M  free = 1024.75M  (encrypted)');
  const usado = (395000 - 20000 + 100000 + 120000) * 16384;
  assert.equal(m.MemTotal - m.MemAvailable, usado);
  assert.equal(m.SwapTotal - m.SwapFree, 1023.25 * MB);
  const r = repartoMemoria(m);
  assert.equal(r.programas + r.compartida + r.nucleo + r.cache + r.libre, r.total);
  assert.equal(r.enUso, Math.round((usado / (16 * 2 ** 30)) * 100));
});

test('nivelPresion: en un Mac manda la presión que dice el sistema, no el porcentaje', () => {
  assert.equal(nivelPresion(1), 'libre');
  assert.equal(nivelPresion(2), 'freno');
  assert.equal(nivelPresion(4), 'parada');
  assert.equal(nivelPresion(NaN), 'libre', 'si no se puede leer, no se frena a nadie');
});

test('lsof: carpeta de cada proceso y puertos que escuchan solo en esta máquina o en todas', () => {
  assert.deepEqual([...leerLsofCwd('p12\nfcwd\nn/Users/ana/proyectos/mi tienda\np13\nfcwd\nn/\n')], [[12, '/Users/ana/proyectos/mi tienda'], [13, '/']]);
  assert.deepEqual(leerLsofPuertos('p40\ncnode\nf20\nn127.0.0.1:5173\nf21\nn[::1]:5173\np41\ncPython\nf3\nn*:8000\np42\ncnode\nf9\nn192.168.1.30:3000\n'), [
    { pid: 40, proc: 'node', host: '127.0.0.1', port: 5173 }, { pid: 40, proc: 'node', host: '::1', port: 5173 },
    { pid: 41, proc: 'Python', host: '*', port: 8000 }, { pid: 42, proc: 'node', host: '192.168.1.30', port: 3000 },
  ]);
});

test('en un Mac de verdad: memoria, procesos, carpeta y puertos', enMac, async () => {
  const { procesosMac, memoriaMac, carpetasMac, presionMac } = await import('../src/mac.ts');
  const { systemStats } = await import('../src/system.ts');
  const { listPorts } = await import('../src/preview.ts');
  const { procesosAhora } = await import('../src/procesos.ts');
  const m = memoriaMac();
  assert.equal(m.MemTotal, os.totalmem());
  assert.ok(m.MemAvailable > 0 && m.MemAvailable < m.MemTotal, JSON.stringify(m));
  assert.ok(['libre', 'freno', 'parada'].includes(presionMac()));
  const st = systemStats();
  assert.ok(st.ram > 0 && st.ram < 100 && st.cpu >= 0 && st.cpu <= 100, JSON.stringify(st));

  const dir = fs.realpathSync(process.env.ORQ_DATA!);
  const hijo = spawn('sleep', ['30'], { cwd: dir });
  const srv = http.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const yo = (await procesosMac()).find((p) => p.pid === process.pid)!, el = (await procesosMac()).find((p) => p.pid === hijo.pid)!;
    assert.ok(yo.rss > 10 * MB && yo.cpu > 0 && Math.abs(yo.desde - (Date.now() - process.uptime() * 1000)) < 5000, JSON.stringify(yo));
    assert.deepEqual([el.ppid, el.comm, el.args], [process.pid, 'sleep', 'sleep 30']);
    assert.equal((await carpetasMac([hijo.pid!])).get(hijo.pid!), dir);
    const puerto = (srv.address() as { port: number }).port, p = (await listPorts()).find((x) => x.port === puerto)!;
    assert.equal(p.pid, process.pid); assert.equal(p.cwd, fs.realpathSync(process.cwd()));
    const inf = await procesosAhora([{ pid: hijo.pid!, id: 'x', nombre: 'Prueba' }]);
    assert.ok(inf.sesiones.some((s) => s.nombre === 'Prueba') && inf.memoria.enUso > 0);
  } finally { hijo.kill(); srv.close(); }
});

test('en un Mac de verdad: se abre una terminal aunque npm deje su ayudante sin permiso de ejecución', enMac, async () => {
  const { prepararTerminal, AYUDANTE_PTY } = await import('../src/mac.ts');
  fs.chmodSync(AYUDANTE_PTY, 0o644);
  prepararTerminal();
  const pty = await import('node-pty');
  const salida = await new Promise<string>((ok) => { let t = ''; const p = pty.spawn('/bin/echo', ['hola'], {}); p.onData((d) => { t += d; }); p.onExit(() => ok(t)); });
  assert.match(salida, /hola/);
});
