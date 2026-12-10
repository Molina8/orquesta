// Muñecos de las batutas (bots): formas musicales propias en SVG, con relieve suave (degradado, brillo y contorno, sin filtros: bordes limpios a cualquier tamaño). Quietos, cada estado se reconoce
// por su pose; al pasar el ratón se animan (las animaciones están en styles.css, bajo «Batutas»).
export type Forma = 'timbal' | 'corchea' | 'piano' | 'campana' | 'triangulo';
export type Color = 'ambar' | 'lila' | 'menta' | 'azul' | 'coral';
export type Estado = 'reposo' | 'trabaja' | 'necesita' | 'listo' | 'falla';

export const PALETAS: Record<Color, string[]> = {
  ambar: ['#FFD9A0', '#F5A524', '#B96708'],
  lila: ['#E0D2FF', '#9D7CF5', '#5E3CC4'],
  menta: ['#C6F7DC', '#3FD28A', '#178A52'],
  azul: ['#C9DCFF', '#5B8DEF', '#2853B5'],
  coral: ['#FFCFC6', '#F2735F', '#B33D2A'],
};

// Cuerpo de cada forma (viewBox 0 0 100 100) y dónde van los ojos.
type DefForma = { cuerpo: string; ojos: number[][]; extra?: string; detras?: (osc: string) => string };
export const FORMAS: Record<Forma, DefForma> = {
  timbal: { cuerpo: '<ellipse cx="50" cy="58" rx="38" ry="31"/>', ojos: [[40, 56], [60, 56]], extra: '' },
  corchea: {
    cuerpo: '<ellipse cx="46" cy="63" rx="34" ry="27"/>',
    ojos: [[36, 61], [55, 61]],
    detras: (osc: string) => `<path d="M71 54 C72 40 72 26 74 12 C86 18 90 28 82 38" fill="none" stroke="${osc}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  piano: {
    cuerpo: '<rect x="14" y="24" width="72" height="62" rx="22"/>',
    ojos: [[40, 50], [60, 50]],
    extra: '<g opacity=".28" fill="#000"><rect x="31" y="74" width="7" height="8" rx="2"/><rect x="46.5" y="74" width="7" height="8" rx="2"/><rect x="62" y="74" width="7" height="8" rx="2"/></g>',
  },
  campana: {
    cuerpo: '<path d="M50 13 C31 13 25 33 25 51 C25 63 20 69 15.5 75 C12 79.5 14 84 19.5 84 L80.5 84 C86 84 88 79.5 84.5 75 C80 69 75 63 75 51 C75 33 69 13 50 13 Z"/>',
    ojos: [[41, 49], [59, 49]],
    detras: (osc: string) => `<circle cx="50" cy="87" r="6.5" fill="${osc}"/>`,
  },
  triangulo: {
    cuerpo: '<path d="M50 14 C56 14 60 18 63 24 L86 70 C90 80 84 88 74 88 L26 88 C16 88 10 80 14 70 L37 24 C40 18 44 14 50 14 Z"/>',
    ojos: [[42, 64], [58, 64]],
  },
};

const OJO: Record<string, string> = {
  normal: '<rect x="-3.6" y="-5.6" width="7.2" height="11.2" rx="3.6" fill="#16171B"/><circle cx="-1.2" cy="-2.8" r="1.3" fill="#fff" opacity=".9"/>',
  abajo: '<rect x="-3.6" y="-3.6" width="7.2" height="8" rx="3.6" fill="#16171B" transform="translate(1.5 2.5)"/>',
  feliz: '<path d="M-4.6 1.6 Q0 -4.4 4.6 1.6" fill="none" stroke="#16171B" stroke-width="2.6" stroke-linecap="round"/>',
  x: '<path d="M-3.4 -3.4 L3.4 3.4 M3.4 -3.4 L-3.4 3.4" stroke="#16171B" stroke-width="2.4" stroke-linecap="round"/>',
};
const OJO_DE: Record<Estado, string> = { reposo: 'normal', trabaja: 'abajo', necesita: 'normal', listo: 'feliz', falla: 'x' };

let n = 0;
/** HTML de un muñeco. s: tamaño en px; aviso: número en el globo (solo si te necesita). */
export function munecoSvg({ forma = 'timbal', color = 'ambar', estado = 'reposo', s = 56, aviso = 0 }: { forma?: string; color?: string; estado?: Estado; s?: number; aviso?: number }) {
  const f = FORMAS[forma as Forma] || FORMAS.timbal, [cl, cb, co] = PALETAS[color as Color] || PALETAS.ambar, id = `mu${++n}`;
  const ojo = OJO[OJO_DE[estado]];
  const [[x1, y1], [x2, y2]] = f.ojos;
  const mejillas = estado === 'listo' || estado === 'necesita'
    ? `<ellipse cx="${x1 - 7}" cy="${y1 + 9}" rx="4.5" ry="2.6" fill="#FF7A9A" opacity=".35"/><ellipse cx="${x2 + 7}" cy="${y2 + 9}" rx="4.5" ry="2.6" fill="#FF7A9A" opacity=".35"/>` : '';
  const boca = estado === 'necesita' ? `<ellipse cx="${(x1 + x2) / 2}" cy="${y1 + 11}" rx="2.4" ry="2.8" fill="#16171B"/>` : '';
  const notas = estado === 'trabaja'
    ? `<g class="notas" fill="currentColor" stroke="currentColor">${[0, 1].map((i) => `<g class="nota n${i}" transform="translate(${80 + i * 8} ${30 - i * 6})"><g class="nota-in"><ellipse rx="3.4" ry="2.6" transform="rotate(-20)" stroke="none"/><path d="M3 -1 V-12" stroke-width="1.6" fill="none"/></g></g>`).join('')}</g>` : '';
  const svg = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <radialGradient id="${id}g" cx="34%" cy="28%" r="80%"><stop offset="0" stop-color="${cl}"/><stop offset=".55" stop-color="${cb}"/><stop offset="1" stop-color="${co}"/></radialGradient>
      <radialGradient id="${id}h" cx="32%" cy="22%" r="42%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse class="sombra" cx="50" cy="95" rx="27" ry="3.4" fill="#000" opacity=".22"/>
    <g class="cuerpo">
      ${f.detras ? f.detras(co) : ''}
      <g fill="url(#${id}g)" stroke="${co}" stroke-opacity=".55" stroke-width="1.6" stroke-linejoin="round">${f.cuerpo}</g>
      <g fill="url(#${id}h)">${f.cuerpo}</g>
      ${f.extra || ''}${mejillas}
      <g class="mirada"><g transform="translate(${x1} ${y1})"><g class="ojo">${ojo}</g></g><g transform="translate(${x2} ${y2})"><g class="ojo">${ojo}</g></g></g>
      ${boca}
    </g>${notas}
  </svg>`;
  return `<span class="mu ${estado}" style="--s:${s}px">${svg}${aviso && estado === 'necesita' ? `<b class="mu-aviso">${aviso}</b>` : ''}</span>`;
}

