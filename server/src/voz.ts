// Notas de voz: transcripción local con faster-whisper (nada sale de la máquina).
// El proceso de Python se arranca al primer uso y se cierra tras unos minutos sin uso para liberar memoria.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { CACHE_DIR, CFG, DATA, ROOT } from './config.ts';

const PY = path.join(DATA, 'voz', 'bin', 'python');
const SCRIPT = path.join(ROOT, 'server', 'voz.py');
const IDLE_MS = 5 * 60_000;

let proc: ChildProcess | null = null;
let ready: Promise<void> | null = null;
let idle: NodeJS.Timeout | null = null;
let seq = 0;
const waiting = new Map<number, { ok: (t: string) => void; ko: (e: Error) => void }>();

export const voiceAvailable = () => fs.existsSync(PY);

function start() {
  if (ready) return ready;
  ready = new Promise<void>((ok, ko) => {
    const p = spawn('nice', ['-n', '10', PY, SCRIPT], {
      env: { ...process.env, ORQ_VOZ_MODELO: CFG.vozModelo || 'small', HF_HUB_DISABLE_TELEMETRY: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    proc = p;
    let err = '';
    p.stderr!.on('data', (d) => { err = (err + d).slice(-2000); });
    readline.createInterface({ input: p.stdout! }).on('line', (line) => {
      let m: any; try { m = JSON.parse(line); } catch { return; }
      if (m.ready) return ok();
      const w = waiting.get(m.id); if (!w) return;
      waiting.delete(m.id);
      m.error ? w.ko(new Error(m.error)) : w.ok(m.text || '');
    });
    p.on('exit', () => {
      const e = new Error(err.trim().split('\n').pop() || 'El transcriptor se ha cerrado');
      for (const w of waiting.values()) w.ko(e);
      waiting.clear(); proc = null; ready = null;
      ko(e);
    });
  });
  return ready;
}

/** Transcribe un audio (webm/mp4/wav…) y devuelve el texto. */
export async function transcribe(buf: Buffer, mime: string) {
  if (!voiceAvailable()) throw new Error('El dictado local no está instalado en el servidor');
  const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : 'webm';
  const file = path.join(CACHE_DIR, `voz-${Date.now()}-${process.pid}.${ext}`);
  await fsp.writeFile(file, buf);
  try {
    await start();
    if (idle) clearTimeout(idle);
    const id = ++seq;
    const text = await new Promise<string>((ok, ko) => {
      waiting.set(id, { ok, ko });
      proc!.stdin!.write(JSON.stringify({ id, file, lang: 'es' }) + '\n');
    });
    return text;
  } finally {
    fsp.rm(file, { force: true }).catch(() => {});
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => { if (!waiting.size) proc?.kill(); }, IDLE_MS);
  }
}
