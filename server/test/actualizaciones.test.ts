import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer } from '../src/actualizaciones.ts';

test('isNewer compara versiones semánticas', () => {
  assert.equal(isNewer('1.3.1', '1.3.0'), true);
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('2.0.0', '1.99.99'), true);
  assert.equal(isNewer('1.3.0', '1.3.0'), false);
  assert.equal(isNewer('1.2.9', '1.3.0'), false);
  assert.equal(isNewer('v1.4.0', '1.3.0'), true);
});

test('planActualizacion: solo con el repositorio limpio y en main, y con los pasos de siempre', async () => {
  const { planActualizacion } = await import('../src/actualizaciones.ts');
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs'); const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(process.env.ORQ_DATA!, 'repo-'));
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' });
  git('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(dir, 'a'), '1'); git('add', '.'); git('commit', '-qm', 'x');
  const plan = planActualizacion(dir, false);
  for (const paso of ['pull --ff-only', 'server && npm install', 'web && npm install && npm run build', 'systemctl --user restart orquesta']) assert.ok(plan.includes(paso), paso);
  const mac = planActualizacion(dir, true);
  assert.ok(mac.endsWith('launchctl kickstart -k gui/$(id -u)/app.orquesta.motor') && !mac.includes('systemctl'), mac);
  fs.writeFileSync(path.join(dir, 'nuevo-sin-seguir'), '');
  assert.doesNotThrow(() => planActualizacion(dir), 'los archivos sin seguir no molestan');
  fs.writeFileSync(path.join(dir, 'a'), '2');
  assert.throws(() => planActualizacion(dir), /cambios sin guardar/);
  git('checkout', '-q', '.'); git('checkout', '-qb', 'otra');
  assert.throws(() => planActualizacion(dir), /rama main/);
});

test('busca versión nueva cada hora: al publicar al fusionar una PR, el aviso no tarda medio día', async () => {
  const { CADA } = await import('../src/actualizaciones.ts');
  assert.ok(CADA <= 3600e3, `cada ${CADA / 3600e3} h`);
});

test('planActualizacion: los package-lock.json que toca npm no bloquean la actualización, y se reponen antes del pull', async () => {
  const { planActualizacion } = await import('../src/actualizaciones.ts');
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs'); const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(process.env.ORQ_DATA!, 'repo-'));
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  for (const d of ['server', 'web']) { fs.mkdirSync(path.join(dir, d)); fs.writeFileSync(path.join(dir, d, 'package-lock.json'), '{"version":"1.0.0"}'); }
  git('add', '.'); git('commit', '-qm', 'x');
  for (const d of ['server', 'web']) fs.writeFileSync(path.join(dir, d, 'package-lock.json'), '{"version":"1.1.0"}');
  const plan = planActualizacion(dir);
  assert.ok(plan.indexOf('checkout -- server/package-lock.json web/package-lock.json') < plan.indexOf('pull --ff-only'), plan);
});
