import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

test('bóveda: guarda cifrado y los listados nunca llevan el valor', async () => {
  const { DATA } = await import('../src/config.ts');
  const B = await import('../src/boveda.ts');
  const m = B.guardar({ nombre: 'STRIPE_SECRET_KEY', valor: 'valor-SUPERSECRETO', proyecto: 'p1', nota: 'pagos' });
  assert.equal(m.nombre, 'STRIPE_SECRET_KEY');
  assert.ok(!JSON.stringify(B.listar()).includes('SUPERSECRETO'));
  assert.ok(!fs.readFileSync(path.join(DATA, 'boveda.json'), 'utf8').includes('SUPERSECRETO'), 'en disco va cifrado');
  assert.equal((fs.statSync(path.join(DATA, 'boveda.json')).mode & 0o777), 0o600);
  assert.equal((fs.statSync(path.join(DATA, 'boveda.key')).mode & 0o777), 0o600);
  assert.equal(B.leer('STRIPE_SECRET_KEY', 'p1'), 'valor-SUPERSECRETO');
  assert.equal(B.leer('STRIPE_SECRET_KEY', 'otro'), null, 'un secreto de proyecto no se ve desde otro');
  B.borrar(m.id);
  assert.equal(B.leer('STRIPE_SECRET_KEY', 'p1'), null);
});

test('bóveda: entorno de un proyecto = globales + los suyos (los suyos mandan); guardar otra vez reemplaza', async () => {
  const B = await import('../src/boveda.ts');
  B.guardar({ nombre: 'N8N_TOKEN', valor: 'global-1', proyecto: null });
  B.guardar({ nombre: 'N8N_TOKEN', valor: 'del-proyecto', proyecto: 'p2' });
  B.guardar({ nombre: 'SOLO_GLOBAL', valor: 'g', proyecto: null });
  B.guardar({ nombre: 'SOLO_GLOBAL', valor: 'g2', proyecto: null });
  assert.deepEqual(B.entorno('p2'), { N8N_TOKEN: 'del-proyecto', SOLO_GLOBAL: 'g2' });
  assert.deepEqual(B.entorno('p3'), { N8N_TOKEN: 'global-1', SOLO_GLOBAL: 'g2' });
  assert.equal(B.listar().filter((x) => x.nombre === 'SOLO_GLOBAL').length, 1);
});

test('bóveda: rechaza nombres que no sirven de variable de entorno y valores vacíos', async () => {
  const B = await import('../src/boveda.ts');
  assert.throws(() => B.guardar({ nombre: 'con espacio', valor: 'x', proyecto: null }));
  assert.throws(() => B.guardar({ nombre: '1EMPIEZA', valor: 'x', proyecto: null }));
  assert.throws(() => B.guardar({ nombre: 'VACIO', valor: '', proyecto: null }));
});

test('bóveda: tapar() cambia los valores guardados por ••••', async () => {
  const B = await import('../src/boveda.ts');
  B.guardar({ nombre: 'TAPAME', valor: 'tok-abcdef123456', proyecto: null });
  assert.equal(B.tapar('token=tok-abcdef123456 fin'), 'token=•••• (TAPAME) fin');
});

test('bóveda: no tapa lo que ya está a la vista en un proyecto, y arregla los nombres que se guardaron tapados', async () => {
  const B = await import('../src/boveda.ts'), P = await import('../src/projects.ts');
  const d = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orq-vista-')), 'web-mercado'); fs.mkdirSync(d);
  B.guardar({ nombre: 'FTP_USUARIO', valor: 'mercado', proyecto: null }); B.guardar({ nombre: 'FTP_CLAVE', valor: 'clave-larga-9', proyecto: null });
  assert.equal(B.tapar('web-mercado'), 'web-•••• (FTP_USUARIO)');
  const p = await P.createProject({ path: d });
  assert.equal(B.tapar('web-mercado clave-larga-9'), 'web-mercado •••• (FTP_CLAVE)');
  P.updateProject(p.id, { name: 'web-•••• (FTP_USUARIO)' }); P.repararNombres();
  assert.equal(P.listProjects().find((x) => x.id === p.id)!.name, 'web-mercado');
});

test('.env: escribe, reemplaza, entrecomilla y lo mete en .gitignore', async () => {
  const B = await import('../src/boveda.ts');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-env-'));
  execFileSync('git', ['init', '-q', d]);
  fs.writeFileSync(path.join(d, '.env'), 'OTRA=1\nCLAVE=vieja\n');
  B.escribirEnv(d, 'CLAVE', 'nueva con "espacios"');
  B.escribirEnv(d, 'NUEVA', 'simple');
  assert.equal(fs.readFileSync(path.join(d, '.env'), 'utf8'), 'OTRA=1\nCLAVE="nueva con \\"espacios\\""\nNUEVA=simple\n');
  assert.equal(fs.statSync(path.join(d, '.env')).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(path.join(d, '.gitignore'), 'utf8'), /^\.env$/m);
  B.escribirEnv(d, 'NUEVA', 'otra');
  assert.equal(fs.readFileSync(path.join(d, '.gitignore'), 'utf8').match(/^\.env$/gm)!.length, 1, 'no repite la línea');
});

test('pedir_secreto: la tarjeta no lleva el valor, el agente tampoco lo recibe y acaba en .env y en la bóveda', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/boveda.ts');
  const { pedirSecreto, TOOLS } = await import('../src/mcp.ts');
  assert.ok(TOOLS.some((t) => t.name === 'pedir_secreto'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-proy-'));
  const s = new S.Session({ id: 'sec-1', project_id: 'proyA', parent_id: null, name: 'x', cwd, token: 't-sec-1', tmux_name: 'x', created_at: 1, transcript_path: null, status: 'working', last_activity: 1, agent: 'claude' } as any);
  const prom = pedirSecreto(s, { nombre: 'OPENAI_API_KEY', motivo: 'Para el resumen' });
  const p = [...s.pending.values()][0].view;
  assert.equal(p.kind, 'secreto');
  assert.equal(p.input.nombre, 'OPENAI_API_KEY');
  assert.equal(s.status, 'needs_you');
  S.decide(s, p.reqId, { behavior: 'allow', valor: 'sk-proj-NOLOVEAS', ambito: 'proyecto', env: true } as any);
  const txt = await prom;
  assert.ok(!txt.includes('NOLOVEAS'));
  assert.match(txt, /OPENAI_API_KEY/);
  assert.match(fs.readFileSync(path.join(cwd, '.env'), 'utf8'), /OPENAI_API_KEY=sk-proj-NOLOVEAS/);
  assert.equal(B.leer('OPENAI_API_KEY', 'proyA'), 'sk-proj-NOLOVEAS');
  assert.equal(s.pending.size, 0);
});

test('pedir_secreto: si el usuario no lo da, el agente se entera y no se guarda nada', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/boveda.ts');
  const { pedirSecreto } = await import('../src/mcp.ts');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-proy-'));
  const s = new S.Session({ id: 'sec-2', project_id: null, parent_id: null, name: 'x', cwd, token: 't-sec-2', tmux_name: 'x', created_at: 1, transcript_path: null, status: 'working', last_activity: 1, agent: 'claude' } as any);
  const prom = pedirSecreto(s, { nombre: 'NO_DADO', motivo: 'x' });
  S.decide(s, [...s.pending.keys()][0], { behavior: 'deny' });
  assert.match(await prom, /no ha querido/i);
  assert.equal(B.leer('NO_DADO', null), null);
  assert.ok(!fs.existsSync(path.join(cwd, '.env')));
});

test('pedir_secreto: con nombre inválido falla sin preguntar', async () => {
  const S = await import('../src/sessions.ts');
  const { pedirSecreto } = await import('../src/mcp.ts');
  const s = new S.Session({ id: 'sec-3', project_id: null, parent_id: null, name: 'x', cwd: '/tmp', token: 't-sec-3', tmux_name: 'x', created_at: 1, transcript_path: null, status: 'working', last_activity: 1, agent: 'claude' } as any);
  await assert.rejects(pedirSecreto(s, { nombre: 'mal nombre', motivo: 'x' }));
  assert.equal(s.pending.size, 0);
});

test('pedir_secreto: si ya está en la bóveda, se puede usar el guardado sin escribirlo otra vez', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/boveda.ts');
  const { pedirSecreto } = await import('../src/mcp.ts');
  B.guardar({ nombre: 'YA_ESTABA', valor: 'valor-de-antes', proyecto: null });
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-proy-'));
  const s = new S.Session({ id: 'sec-4', project_id: 'proyB', parent_id: null, name: 'x', cwd, token: 't-sec-4', tmux_name: 'x', created_at: 1, transcript_path: null, status: 'working', last_activity: 1, agent: 'claude' } as any);
  const prom = pedirSecreto(s, { nombre: 'YA_ESTABA', motivo: 'x' });
  const p = [...s.pending.values()][0].view;
  assert.equal(p.input.guardado, true);
  S.decide(s, p.reqId, { behavior: 'allow', usar: true } as any);
  assert.ok(!(await prom).includes('valor-de-antes'));
  assert.match(fs.readFileSync(path.join(cwd, '.env'), 'utf8'), /YA_ESTABA=valor-de-antes/);
});
