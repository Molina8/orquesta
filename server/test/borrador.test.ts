import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { textoEnCurso, colaEnCurso, coserBorrador, yaEscrito } from '../src/tmux.ts';

// Capturas reales de Claude Code 2.1 (tmux de 160 columnas) a mitad de respuesta.
const pantalla = (f: string) => fs.readFileSync(path.join(import.meta.dirname, 'pantallas', f), 'utf8');
const SEP = '─'.repeat(160);
const caja = `${SEP}\n❯ \n${SEP}\n  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt\n`;

test('lee el texto que Claude Code está escribiendo, sin los cortes de línea de la terminal', () => {
  const t = textoEnCurso(pantalla('escribiendo.txt'))!;
  assert.ok(t.startsWith('La viola\n\nLa viola es el miembro intermedio de la familia del violín.'));
  const parrafos = t.split('\n\n');
  // El primer párrafo ocupa dos líneas en la terminal y aquí es una sola.
  assert.match(parrafos[1], /^La viola es el miembro.*fue menos conocida que sus hermanos\./);
  assert.ok(!parrafos[1].includes('\n'));
  assert.ok(t.endsWith('una sinfonía con viola solista, y compositores'), t.slice(-80));
  // No se cuela nada del turno anterior ni de la caja de escribir.
  assert.ok(!t.includes('violín es uno de los instrumentos'));
  assert.ok(!t.includes('auto mode'));
});

test('con una herramienta en marcha no hay texto en curso', () => {
  assert.equal(textoEnCurso(pantalla('herramienta.txt')), null);
  const s = `❯ haz algo\n\n● Bash(ls -la)\n  ⎿  Running…\n\n${caja}`;
  assert.equal(textoEnCurso(s), null);
});

test('si la herramienta llega tras el texto (con el punto apagado por el parpadeo), se queda solo el texto', () => {
  const s = `❯ haz algo\n\n● Voy a mirar la carpeta.\n\n  Listing files in the working directory\n  ⎿  $ ls -la\n\n✻ Skedaddling… (7s)\n\n${caja}`;
  assert.equal(textoEnCurso(s), 'Voy a mirar la carpeta.');
});

test('une la continuación de una viñeta y respeta los saltos reales', () => {
  const largo = '  - Siglo XVIII: Antonio Vivaldi publica Las cuatro estaciones (1725), y Johann Sebastian Bach compone sus sonatas y partitas para violín solo, entre ellas la';
  assert.ok(largo.length <= 160 && largo.length + 1 + 'célebre'.length > 160);
  const s = `❯ cuéntame\n\n● Hitos:\n\n${largo}\n    célebre Chacona.\n  - Siglo XIX: Paganini.\n\n${caja}`;
  assert.equal(textoEnCurso(s), 'Hitos:\n\n- Siglo XVIII: Antonio Vivaldi publica Las cuatro estaciones (1725), y Johann Sebastian Bach compone sus sonatas y partitas para violín solo, entre ellas la célebre Chacona.\n- Siglo XIX: Paganini.');
});

test('tolera el borde derecho de un panel dividido', () => {
  const s = `❯ hola   │\n\n● Hola, ¿qué tal?   │\n\n${'─'.repeat(70)} Fiscalito ─│\n❯    │\n`;
  assert.equal(textoEnCurso(s), 'Hola, ¿qué tal?');
});

test('cuando el principio ya no cabe en pantalla, cose lo nuevo detrás de lo que ya tenía', () => {
  assert.equal(coserBorrador('Uno.\n\nDos tres.', 'Uno.\n\nDos tres cuatro.'), 'Uno.\n\nDos tres cuatro.');
  assert.equal(coserBorrador('Uno.\n\nDos tres.\n\nCuatro', null, 'Dos tres.\n\nCuatro cinco.'), 'Uno.\n\nDos tres.\n\nCuatro cinco.');
  // Sin nada en común no se inventa nada: se queda lo que había.
  assert.equal(coserBorrador('Uno.', null, 'Otra cosa.'), 'Uno.');
});

test('no repite lo que ya llegó al transcript (aunque allí lleve markdown)', () => {
  assert.ok(yaEscrito('La viola\n\nLa viola es el miembro intermedio', ['## La viola\n\nLa **viola** es el miembro intermedio de la familia']));
  assert.ok(!yaEscrito('La viola es el miembro', ['Otra respuesta anterior']));
});

// Claude Code 2.1 con el panel de cambios abierto: la conversación ocupa 88 columnas y a la derecha hay otra cosa.
const izq = (t: string) => (t + ' '.repeat(88)).slice(0, 88) + '│';
const conPanel = [
  izq('❯ ¿cuánto pago?'), izq(''),
  izq('● Las cuentas del trimestre:') + 'notas.md (untracked)', izq('') + '─'.repeat(40),
  izq('  ┌──────────────┬─────────┐') + 'New file not yet staged.',
  izq('  │              │ Importe │') + 'Run `git add :/notas.md` to see line counts.',
  izq('  ├──────────────┼─────────┤'),
  izq('  │ Factura      │ 3.000 € │') + '─'.repeat(40),
  izq('  ├──────────────┼─────────┤'),
  izq('  │ − Gastos     │ −200 €  │'),
  izq('  └──────────────┴─────────┘'), izq(''),
  izq('  La cuota funciona igual: los 300 € te ahorran unos 100 € de IRPF, y todo el resto lo') + 'otro.txt (untracked)',
  izq('  pagas en la renta.'), izq(''),
  '─'.repeat(140) + ' Fiscalito ─', '❯ ', '─'.repeat(160),
].join('\n');

test('con el panel lateral abierto lee solo la conversación y rehace las tablas', () => {
  assert.equal(textoEnCurso(conPanel),
    'Las cuentas del trimestre:\n\n| | Importe |\n| --- | --- |\n| Factura | 3.000 € |\n| − Gastos | −200 € |\n\nLa cuota funciona igual: los 300 € te ahorran unos 100 € de IRPF, y todo el resto lo pagas en la renta.');
});

test('une aunque Claude corte un poco antes del borde, sin juntar viñetas ni avisos', () => {
  // 154 columnas + « menos» = 160: cabría justo, pero Claude Code ya la había cortado.
  const primera = ('● Por eso comprar cosas que necesitas sale casi a mitad de precio, pero comprar solo para pagar menos impuestos ' + 'te deja '.repeat(6)).slice(0, 151) + 'con';
  assert.equal([...primera].length, 154);
  const s = [
    '❯ dime', '', primera, '  menos dinero.', '  - Una viñeta corta', '  - Otra viñeta',
    ' '.repeat(110) + '✔ Update installed · /restart to apply',
    '', '─'.repeat(160), '❯ ', '─'.repeat(160),
  ].join('\n');
  const t = textoEnCurso(s)!;
  assert.ok(t.endsWith('con menos dinero.\n- Una viñeta corta\n- Otra viñeta'), t);
  assert.ok(!t.includes('Update installed'));
});

// Con una respuesta más alta que la pantalla, lo de arriba se va yendo. Si arriba queda media tabla, la cola no puede
// inventarse una cabecera: el texto ya leído no debe cambiar al bajar la pantalla (la web lo volvería a escribir).
test('al desplazarse la pantalla, lo ya leído no cambia aunque arriba quede media tabla', () => {
  const sc = pantalla('tabla-larga.txt');
  const entero = textoEnCurso(sc)!;
  assert.match(entero, /\| --- \|/);
  const ls = sc.split('\n');
  for (let k = 2; k < ls.length - 4; k++) {
    const cola = colaEnCurso(ls.slice(k).join('\n'));
    assert.equal(coserBorrador(entero, null, cola), entero, `desplazada ${k} líneas: «${ls[k].slice(0, 40)}»`);
  }
});

test('lo que llega por la cola se añade detrás de lo que ya había, también tras una tabla', () => {
  const sc = pantalla('tabla-larga.txt');
  const entero = textoEnCurso(sc)!;
  const ls = sc.split('\n');
  const antes = entero.slice(0, entero.lastIndexOf('\n| Relación'));
  for (const k of [10, 20, 30]) assert.equal(coserBorrador(antes, null, colaEnCurso(ls.slice(k).join('\n'))), entero, `desplazada ${k}`);
});

test('una cola que contradice lo ya leído no lo cambia', () => {
  const antes = 'Primer párrafo largo con bastante texto.\n\nSegundo párrafo que ya se ha leído entero y bien.';
  assert.equal(coserBorrador(antes, null, 'Segundo párrafo que ya se ha leído entero y bien.\n\nY sigue.'), antes + '\n\nY sigue.');
  const leido = antes + '\n\nTercer párrafo, también leído.';
  assert.equal(coserBorrador(leido, null, 'Segundo párrafo que ya se ha leído entero y bien.\n| --- |\n\nTercer párrafo, también leído.'), leido);
});

test('la línea resumen de herramientas de Claude Code («Reading 1 file…», «Read 1 file») no es texto', () => {
  // Si se colaba, el borrador ya no coincidía con el mensaje guardado: no se retiraba y la frase se volvía a escribir.
  assert.equal(textoEnCurso(pantalla('resumen-leyendo.txt')), 'Voy a leer el archivo nota.txt.');
  assert.equal(textoEnCurso(pantalla('resumen-leido.txt')), 'Voy a leer el archivo nota.txt.');
  for (const r of ['Searched for 2 patterns, read 3 files (ctrl+o to expand)', 'Reading src/app.ts', 'Listed 1 directory', 'Running 1 command…']) {
    assert.equal(textoEnCurso(`❯ haz algo\n\n● Miro.\n\n  ${r}\n\n${caja}`), 'Miro.', r);
  }
  // Un párrafo de verdad que empieza igual sigue siendo texto.
  assert.equal(textoEnCurso(`❯ haz algo\n\n● Miro.\n\n  Read the docs before changing anything.\n\n${caja}`), 'Miro.\n\nRead the docs before changing anything.');
});
