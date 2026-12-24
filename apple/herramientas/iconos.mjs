#!/usr/bin/env node
// Escribe Paquetes/OrquestaUI/…/Trazos.swift: los iconos de la web (web/src/icons.tsx, de Lucide) como trazos SVG, para que las dos apps enseñen los mismos.
//   (una vez) cd web && npm ci
//   node apple/herramientas/iconos.mjs
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.resolve(import.meta.dirname, '../..');
const lucide = path.join(RAIZ, 'web/node_modules/lucide-react');
const fuente = fs.readFileSync(path.join(RAIZ, 'web/src/icons.tsx'), 'utf8');
const mapa = (nombre) => Object.fromEntries([...fuente.match(new RegExp(`const ${nombre}: Record<string, LucideIcon> = \\{([\\s\\S]*?)\\n\\};`))[1].replace(/\/\/.*/g, '').matchAll(/(\w+): (\w+)/g)].map((m) => [m[1], m[2]]));
const usados = { ...mapa('PROJ'), ...mapa('I') }; // el mismo orden de preferencia que <Icon>

// Cada componente con sus trazos. Se busca por identidad porque muchos nombres son alias de otro.
const nombres = await import(path.join(lucide, 'dist/esm/lucide-react.mjs')), trazos = new Map();
for (const f of fs.readdirSync(path.join(lucide, 'dist/esm/icons')).filter((f) => f.endsWith('.mjs'))) {
  const m = await import(path.join(lucide, 'dist/esm/icons', f));
  if (m.__iconData) trazos.set(m.default, m.__iconData.node);
}
const redonda = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
const FORMAS = {
  // Al unir varios, una «m» del principio contaría desde donde acabó el anterior: se pasa a absoluta (y lo que la sigue, a «l»).
  path: (a) => a.d.replace(/^m\s*(-?[\d.]+)[\s,]*(-?[\d.]+)\s*(?=(.?))/, (_, x, y, sigue) => `M${x} ${y}${/[-\d.]/.test(sigue) ? 'l' : ''}`),
  circle: ({ cx, cy, r }) => redonda(+cx, +cy, +r, +r),
  ellipse: ({ cx, cy, rx, ry }) => redonda(+cx, +cy, +rx, +ry),
  line: ({ x1, y1, x2, y2 }) => `M${x1} ${y1}L${x2} ${y2}`,
  polyline: ({ points }) => 'M' + points, polygon: ({ points }) => `M${points}z`,
  rect({ x = 0, y = 0, width: w, height: h, rx, ry }) {
    const r = +(rx ?? ry ?? 0);
    return r ? `M${+x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z` : `M${x} ${y}h${w}v${h}h${-w}z`;
  },
};
const filas = [];
for (const [n, componente] of Object.entries(usados).sort(([a], [b]) => (a < b ? -1 : 1))) {
  const nodo = trazos.get(nombres[componente]);
  if (!nodo) throw new Error(`Lucide no tiene ${componente} (${n})`);
  filas.push(`    "${n}": "${nodo.map(([t, a]) => FORMAS[t](a)).join('')}",`);
}
const version = JSON.parse(fs.readFileSync(path.join(lucide, 'package.json'), 'utf8')).version;
fs.writeFileSync(path.join(RAIZ, 'apple/Paquetes/OrquestaUI/Sources/OrquestaUI/Trazos.swift'),
  `// Lo escribe apple/herramientas/iconos.mjs: no lo cambies a mano.\n// Iconos de Lucide ${version} (https://lucide.dev), licencia ISC, © Lucide Contributors. Caja de 24 × 24, sin relleno.\n\nlet trazosIconos: [String: String] = [\n${filas.join('\n')}\n]\n`);
console.log(`${filas.length} iconos`);
