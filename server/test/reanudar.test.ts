import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialogoDeArranque, menuAbierto } from '../src/tmux.ts';

// Pantalla real al reanudar una sesión vieja: Claude Code pregunta por la carpeta de adjuntos (--add-dir).
// Escape aquí no cierra un menú: cierra Claude Code entero («esc to exit»).
const ADD_DIR = `
────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Adding a new directory:
 /home/molina/.orquesta/adjuntos
 This session hasn't worked here before. Is this a directory you created or one you trust?
 Claude Code'll be able to read, edit, and execute files here. Its skills, commands, and agents load and can run commands, and so can the git settings of its
 repository. Your answer holds for this session. Starting Claude Code in this directory and trusting it there lasts, and covers its whole repository or
 everything below it.
 Security guide
 ❯ No, start without it
   Yes, add it
 enter to confirm · esc to exit
`;

test('el diálogo de arranque (añadir carpeta) se reconoce y no se toma por un menú que cerrar con Escape', () => {
  assert.equal(dialogoDeArranque(ADD_DIR), true);
  assert.equal(menuAbierto(ADD_DIR), false);
  assert.equal(dialogoDeArranque('  Select model\n  ❯ 1. Opus\n    2. Sonnet\n\n  Enter to confirm · Esc to exit\n'), false);
});

test('una sesión reanudada cuenta su reposo desde que arrancó, no desde su último turno de hace días', async () => {
  const { reposoDesde } = await import('../src/sessions.ts');
  const ahora = Date.now();
  const haceDias = ahora - 31 * 3600e3;
  assert.equal(reposoDesde({ row: { stopped_at: haceDias, last_activity: haceDias }, arrancadaEn: ahora }), ahora);
  // Sin reanudar, sigue contando desde su último turno.
  assert.equal(reposoDesde({ row: { stopped_at: haceDias, last_activity: ahora }, arrancadaEn: 0 }), haceDias);
});
