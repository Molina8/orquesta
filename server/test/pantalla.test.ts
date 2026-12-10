import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialogoDePermiso, teclasPara } from '../src/tmux.ts';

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

test('teclas: baja o sube desde el cursor hasta la opción y pulsa Enter', () => {
  assert.deepEqual(teclasPara(0, 3), ['Down', 'Down', 'Down', 'Enter']);
  assert.deepEqual(teclasPara(2, 0), ['Up', 'Up', 'Enter']);
  assert.deepEqual(teclasPara(0, 0), ['Enter']);
});
