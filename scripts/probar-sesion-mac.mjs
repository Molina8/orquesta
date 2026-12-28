// Parte de probar-instalar-mac.sh: entra en el motor recién instalado, abre una sesión de Claude Code (sin cuenta: basta con que
// salga su pantalla) y una shell, y comprueba que lo que llega por la terminal se ve bien.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
const casa = homedir() + '/.orquesta', U = 'http://127.0.0.1:18110';
const { WebSocket } = createRequire(casa + '/motor/server/x.js')('ws');
const password = JSON.parse(fs.readFileSync(casa + '/config.json', 'utf8')).password;
const post = async (ruta, cuerpo, token) => {
  const r = await fetch(U + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(cuerpo) });
  const j = await r.json(); if (!r.ok) throw Error(`${ruta}: ${JSON.stringify(j)}`); return j;
};
const { token } = await post('/api/dispositivos', { password, nombre: 'Prueba' });
/** Lo que sale por la terminal hasta que cumple `ya`, sin colores ni movimientos del cursor. */
const terminal = (q, escribir, ya) => new Promise((ok, ko) => {
  const ws = new WebSocket(`${U.replace('http', 'ws')}/pty?cols=120&rows=40&${q}`, { headers: { Authorization: 'Bearer ' + token } });
  let t = '';
  const limpio = () => t.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?>]*[A-Za-z]/g, ' ').replace(/ {2,}/g, ' ');
  const fin = setTimeout(() => { ws.terminate(); ko(Error(`No sale lo esperado en la terminal (${q}):\n${limpio()}`)); }, 25e3);
  ws.on('open', () => escribir && setTimeout(() => ws.send(escribir), 1500));
  ws.on('message', (d) => { t += d; if (ya(limpio())) { clearTimeout(fin); ws.close(); ok(limpio()); } });
  ws.on('error', ko);
});
await terminal('', "printf 'le%sn\\n' 'ó'\r", (t) => t.includes('león'));
console.log('✓ una shell, con sus tildes');
const s = await post('/api/sessions', { projectId: '__chats', name: 'Prueba' }, token).catch(async () => { const d = fs.mkdtempSync(homedir() + '/proyectos/prueba-'); return post('/api/sessions', { cwd: d, name: 'Prueba' }, token); });
const pantalla = await terminal('session=' + s.id, '', (t) => /claude|theme|login|trust/i.test(t) && /[─╭│✻❯█▛]/.test(t));
console.log('✓ una sesión de Claude Code en tmux:', pantalla.trim().replace(/\s+/g, ' ').slice(0, 200));
