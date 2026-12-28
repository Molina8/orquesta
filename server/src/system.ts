// Recursos del servidor: CPU, RAM y carga, para la píldora de uso.
import fs from 'node:fs';
import os from 'node:os';
import { MAC, memoriaMac } from './mac.ts';

let prev = readCpu();
function readCpu() {
  if (MAC) return os.cpus().reduce((a, { times: t }) => ({ idle: a.idle + t.idle, total: a.total + t.idle + t.user + t.sys + t.nice + t.irq }), { idle: 0, total: 0 });
  const parts = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = parts[3] + (parts[4] || 0);
  return { idle, total: parts.reduce((a, b) => a + b, 0) };
}
/** Temperatura de la CPU en °C (k10temp en AMD, coretemp en Intel), si el sistema la expone. */
let tempFile: string | null | undefined;
function cpuTemp(): number | null {
  if (MAC) return null; // macOS no la da sin ser administrador
  if (tempFile === undefined) {
    tempFile = null;
    try {
      for (const h of fs.readdirSync('/sys/class/hwmon')) {
        const name = fs.readFileSync(`/sys/class/hwmon/${h}/name`, 'utf8').trim();
        if (['k10temp', 'coretemp', 'zenpower', 'cpu_thermal'].includes(name)) { tempFile = `/sys/class/hwmon/${h}/temp1_input`; break; }
      }
    } catch { /* sin sensores */ }
  }
  if (!tempFile) return null;
  try { return Math.round(Number(fs.readFileSync(tempFile, 'utf8')) / 1000); } catch { return null; }
}

export function systemStats() {
  const cur = readCpu();
  const dt = cur.total - prev.total, di = cur.idle - prev.idle;
  prev = cur;
  const mem = MAC ? memoriaMac() : Object.fromEntries(fs.readFileSync('/proc/meminfo', 'utf8').split('\n').filter(Boolean)
    .map((l) => { const [k, v] = l.split(':'); return [k, parseInt(v) * 1024]; }));
  const total = mem.MemTotal, avail = mem.MemAvailable;
  return {
    cpu: dt > 0 ? Math.round((1 - di / dt) * 100) : 0,
    ram: Math.round((1 - avail / total) * 100),
    ramUsed: total - avail, ramTotal: total,
    load: os.loadavg()[0], cores: os.cpus().length, uptime: os.uptime(),
    swapUsed: (mem.SwapTotal || 0) - (mem.SwapFree || 0), swapTotal: mem.SwapTotal || 0,
    temp: cpuTemp(),
  };
}
