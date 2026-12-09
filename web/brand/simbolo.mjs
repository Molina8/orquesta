// Genera el símbolo de Orquesta (molinete de 12 brazos alrededor de un anillo) como SVG.
// Uso: node brand/simbolo.mjs  → escribe public/logo.svg y brand/simbolo-*.svg
import fs from 'node:fs';
const C = { orange: '#F29A12', amber: '#F7B219', light: '#C4C9CF', dark: '#7E8C8E', white: '#F4F4F2' };
const R = 520, r = 140, ring = 34, W = 38, dot = 44;
const P = (rad, deg) => { const a = (deg * Math.PI) / 180; return [rad * Math.cos(a), rad * Math.sin(a)].map((v) => +v.toFixed(1)); };
const seq = ['light', 'amber', 'orange', 'light', 'white', 'dark'];
let arms = '', dots = '', inner = '';
for (let i = 0; i < 12; i++) {
  const th = -90 + i * 30, col = seq[i % 6];
  const p0 = P(r, th - 32), c1 = P(r + 170, th - 32), c2 = P(R - 190, th), p3 = P(R, th);
  const d = `M${p0} C${c1} ${c2} ${p3}`.replace(/,/g, ' ').replace(/(\d) (-?\d)/g, '$1,$2');
  arms += `<path d="${d}" stroke="${C[col]}"/>`;
  if (col === 'dark') arms += `<path d="${d}" stroke="${C.orange}" pathLength="100" stroke-dasharray="42 100"/>`;
  dots += `<circle cx="${p3[0]}" cy="${p3[1]}" r="${dot}" fill="${C[col]}"/>`;
}
for (const th of [-101, -11, 79, 169]) {
  const a = P(r + 40, th + 3), b = P(r + 80, th - 1), c = P(r + 118, th - 2);
  inner += `<path d="M${a} Q${b} ${c}" stroke="${C.dark}"/>`;
}
const body = `<g fill="none" stroke-width="${W}" stroke-linecap="round">${inner}${arms}</g>${dots}<circle r="${r - ring / 2 + 9}" fill="none" stroke="${C.orange}" stroke-width="${ring}"/>`;
const svg = (vb, extra = '', inside = body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${extra}${inside}</svg>\n`;
fs.writeFileSync(new URL('../public/logo.svg', import.meta.url), svg('-600 -600 1200 1200'));
// Icono de app: fondo oscuro de la app, símbolo dentro de la zona segura (para iconos «maskable»).
const bg = '<rect x="-600" y="-600" width="1200" height="1200" fill="#14161B"/>';
fs.writeFileSync(new URL('./icono-app.svg', import.meta.url), svg('-600 -600 1200 1200', bg, `<g transform="scale(.72)">${body}</g>`));
// Favicon: algo más grande y sin fondo; con rect redondeado para que se vea en pestañas claras.
fs.writeFileSync(new URL('../public/icon.svg', import.meta.url), svg('-600 -600 1200 1200', '<rect x="-600" y="-600" width="1200" height="1200" rx="260" fill="#14161B"/>', `<g transform="scale(.86)">${body}</g>`));
console.log('ok');
