import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialogoDePermiso, menuAbierto, teclasPara } from '../src/tmux.ts';

// Pantalla real de una batuta tras actualizar Orquesta: el gancho HTTP se cortó y Claude Code volvió a su diálogo.
const BASH = `
● Buscar fuentes de LaTeX y LaTeX en el equipo                                          │
  ⎿  $ fc-list | grep -i latin; which pdflatex                                          │
                                                                                        │
❯ asdasd                                                                                │
                                                                                        │
────────────────────────────────────────────────────────────────────────────────────────│
 Bash command                                                                           │
 Buscar fuentes de LaTeX y LaTeX en el equipo                                           │
                                                                                        │
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌│
 │ fc-list | grep -i -E 'latin ?modern|lmroman|cmu|computer modern|tex gyre|EB          │
 │  Garamond' | head; which pdflatex xelatex lualatex                                   │
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌│
                                                                                        │
 Do you want to proceed?                                                                │
 ❯ 1. Yes                                                                               │
   2. Yes, and don’t ask again for: fc-list                                             │
   3. Yes, and switch to auto mode · auto mode handles these prompts for you            │
   4. No                                                                                │
                                                                                        │
 tab to amend · ctrl+x r to report unwanted prompt · esc to cancel                      │
──────────────────────────────────────────────────────────────────────────── Fiscalito ─│
`;

test('reconoce el diálogo de permiso de Claude Code en la pantalla', () => {
  const d = dialogoDePermiso(BASH)!;
  assert.ok(d);
  assert.equal(d.tool, 'Bash');
  assert.equal(d.titulo, 'Buscar fuentes de LaTeX y LaTeX en el equipo');
  assert.match(d.detalle, /fc-list .*\n.*Garamond/);
  assert.deepEqual(d.opciones, ['Yes', 'Yes, and don’t ask again for: fc-list', 'Yes, and switch to auto mode · auto mode handles these prompts for you', 'No']);
  assert.equal(d.cursor, 0);
  assert.equal(d.siempre, 1);
  assert.equal(d.no, 3);
});

test('sin diálogo (trabajando o esperando mensaje) no hay nada que recuperar', () => {
  assert.equal(dialogoDePermiso('● Hecho\n\n❯ \n────\n ⏵⏵ accept edits on (shift+tab to cycle)\n'), null);
  assert.equal(dialogoDePermiso('✻ Pensando… (esc to interrupt)\n'), null);
});

test('diálogo de edición sin opción de «no volver a preguntar»', () => {
  const d = dialogoDePermiso(`
────────────────────
 Edit file
 asesor/facturas.py
 ╌╌╌╌╌╌╌╌╌╌
  1 - viejo
  1 + nuevo
 ╌╌╌╌╌╌╌╌╌╌
 Do you want to make this edit to facturas.py?
 ❯ 1. Yes
   2. No
`)!;
  assert.equal(d.tool, 'Edit');
  assert.equal(d.titulo, 'Do you want to make this edit to facturas.py?');
  assert.equal(d.siempre, -1);
  assert.equal(d.no, 1);
});

// Pantalla real de Sellia (diciembre de 2026): confirmación extra de Claude Code al pegar la URL de vuelta de un
// inicio de sesión OAuth de un MCP. Opciones sin número y con «No» primero (y marcado): no se reconocía y la sesión
// se quedaba parada sin tarjeta, con los mensajes apilándose en la caja de Claude.
const OAUTH = `
❯ hola

────────────────────────────────────────────────────────────────────────────────────────
 Tool use
 resend — Complete Authentication Tool: (MCP)
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌                        No changes this session
 callback_url:
   │ http://localhost:60557/callback?code=CODIGO-DE-PRUEBA&state=ESTADO-DE-PRUEBA
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 About the resend — Complete Authentication Tool:
 │ Complete an in-progress OAuth flow for the "resend" MCP server by submitting the
 │ callback URL. Call \`mcp__resend__authenticate\` first to start the flow and get…
 (ctrl+o to expand description)

 │ Claude submitted this URL. Approve only if you started this sign-in and just copied
 │ it from your own browser. A URL from anywhere else can connect this server to
 │ someone else's account.

 Do you want to proceed?
 ❯ No
   Yes

 tab to amend · ctrl+x r to report unwanted prompt · esc to cancel
─────────────────────────────────────────────────────────────────────────────────── Sellia ─
`;

test('reconoce el diálogo sin números y con «No» primero (confirmación de inicio de sesión OAuth)', () => {
  const d = dialogoDePermiso(OAUTH)!;
  assert.ok(d);
  assert.equal(d.tool, 'resend');
  assert.deepEqual(d.opciones, ['No', 'Yes']);
  assert.equal(d.cursor, 0);
  assert.equal(d.no, 0);
  assert.equal(d.si, 1);
  assert.equal(d.siempre, -1);
  // El aviso de seguridad tiene que llegar a la tarjeta: es lo que hay que leer antes de aprobar.
  assert.match(d.detalle, /Approve only if you started this sign-in/);
  assert.match(d.detalle, /callback\?code=CODIGO-DE-PRUEBA/);
  // Aprobar = bajar a «Yes» y pulsar Enter.
  assert.deepEqual(teclasPara(d.cursor, d.si), ['Down', 'Enter']);
  assert.equal(menuAbierto(OAUTH), false);
});

test('en el diálogo numerado de siempre, «sí» es la primera opción', () => {
  assert.equal(dialogoDePermiso(BASH)!.si, 0);
});

test('teclas: baja o sube desde el cursor hasta la opción y pulsa Enter', () => {
  assert.deepEqual(teclasPara(0, 3), ['Down', 'Down', 'Down', 'Enter']);
  assert.deepEqual(teclasPara(2, 0), ['Up', 'Up', 'Enter']);
  assert.deepEqual(teclasPara(0, 0), ['Enter']);
});

// Pantalla real de una sesión que ejecutó /chrome: el menú se queda abierto y se come lo que se pegue después.
const CHROME = `
❯ /chrome
▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔
  Claude in Chrome
  Let Claude use your Chrome browser: open sites, fill forms, take screenshots, and read console logs and network requests.

  Status:      ◯ not enabled in this session
  Extension:   ⚠ not detected
  By default:  ◯ off

  ❯ Install Chrome extension
    Manage permissions (needs extension)
    Reconnect extension (needs extension)
    Turn on by default

  ℹ Once installed, exit, then run claude --chrome (add --resume to continue this session).

  Learn more: https://code.claude.com/docs/en/chrome

  ↑/↓ to navigate · enter to select · esc to close
`;

const LIBRE = `
● ¿Cuál es el dominio exacto de la web?
✻ Churned for 20s · done 20:01
────────────────────────────────────────────────────────────────────────────── Berganza ─
❯ 
────────────────────────────────────────────────────────────────────────────────────────
  Orquesta · Opus 5.5 · contexto 18%
  ⏵⏵ auto mode on (shift+tab to cycle) · ← 3 agents
`;

const TRABAJANDO = `
* Bloviating… (10s · ↓ 915 tokens · thought for 1s)
────────────────────────────────────────────────────────────────────────────────────────
❯ 
────────────────────────────────────────────────────────────────────────────────────────
  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt
`;

test('reconoce un menú de Claude Code abierto que taparía el mensaje', () => {
  assert.equal(menuAbierto(CHROME), true);
  assert.equal(menuAbierto('  Select model\n  ❯ 1. Opus\n    2. Sonnet\n\n  Enter to confirm · Esc to exit\n'), true);
});

test('no confunde con un menú la sesión libre, la que trabaja ni un permiso pendiente', () => {
  assert.equal(menuAbierto(LIBRE), false);
  assert.equal(menuAbierto(TRABAJANDO), false);
  assert.equal(menuAbierto(BASH), false); // el permiso se trata aparte: Escape lo denegaría
});
