// Arranca un motor de Orquesta de verdad, aislado del que pueda estar en marcha: otra carpeta de datos, otro HOME,
// otros puertos y otro tmux. Para probar las rutas y los WebSocket tal como los ve una app.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const puertoLibre = () => new Promise<number>((ok, ko) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }).on('error', ko);
});

export type Motor = { url: string; ws: string; clave: string; datos: string; parar: () => Promise<void> };

export async function arrancarMotor(env: Record<string, string> = {}): Promise<Motor> {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'orquesta-motor-'));
  const datos = path.join(casa, 'datos');
  const [port, vista, puerta] = [await puertoLibre(), await puertoLibre(), await puertoLibre()];
  const raiz = path.resolve(import.meta.dirname, '..');
  const { TMUX: _t, TMUX_PANE: _p, XDG_RUNTIME_DIR: _x, XDG_DATA_HOME: _d, ...resto } = process.env;
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', path.join(raiz, 'src', 'index.ts')], {
    cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...resto, HOME: casa, TMUX_TMPDIR: casa, ORQ_DATA: datos, ORQ_PROYECTOS: path.join(casa, 'proyectos'), ORQ_CLAUDE_PROYECTOS: path.join(casa, 'claude'),
      ORQ_CLAUDE: '/bin/false', ORQ_PORT: String(port), ORQ_PREVIEW_PORT: String(vista), ORQ_PUERTA_PORT: String(puerta), ORQ_NOMBRE: 'motor-de-prueba', ...env },
  });
  let salida = '';
  await new Promise<void>((ok, ko) => {
    const t = setTimeout(() => ko(new Error('El motor no arranca:\n' + salida)), 30e3);
    const leer = (d: Buffer) => { salida += d; if (salida.includes('Orquesta en http')) { clearTimeout(t); ok(); } };
    p.stdout.on('data', leer); p.stderr.on('data', leer);
    p.on('exit', (c) => { clearTimeout(t); ko(new Error(`El motor se ha cerrado (${c}):\n${salida}`)); });
  });
  return {
    url: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}`, datos,
    clave: JSON.parse(fs.readFileSync(path.join(datos, 'config.json'), 'utf8')).password,
    parar: async () => {
      const fin = new Promise((r) => p.once('exit', r));
      p.kill('SIGKILL'); await fin;
      fs.rmSync(casa, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}
