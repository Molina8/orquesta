import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { carpetaProyectos } from '../src/config.ts';

test('los proyectos van a ~/proyectos en un servidor y a ~/Projects en un Mac', () => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-'));
  assert.equal(carpetaProyectos(casa, 'linux'), path.join(casa, 'proyectos'));
  assert.equal(carpetaProyectos(casa, 'darwin'), path.join(casa, 'Projects'));
  fs.mkdirSync(path.join(casa, 'projects')); // con el nombre que ya tenga
  assert.equal(carpetaProyectos(casa, 'darwin'), path.join(casa, 'projects'));
  fs.rmSync(casa, { recursive: true });
});
