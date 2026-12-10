import { test } from 'node:test';
import assert from 'node:assert/strict';

const proyectos = [
  { id: 'p-sella', name: 'Sella', path: '/home/u/proyectos/sella' },
  { id: 'p-banco', name: 'Banco', path: '/home/u/proyectos/banco' },
];

test('encargo externo: se pone a trabajar en el modo normal, nunca en auto ni saltándose permisos, pida lo que pida', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  for (const modo of ['auto', 'bypassPermissions', 'acceptEdits', 'default', 'plan', undefined]) {
    assert.equal(opcionesEncargo({ proyecto: 'Sella', tarea: 'x', modo }, proyectos, ['p-sella']).mode, undefined, `pidió ${modo}`);
    assert.equal(opcionesEncargo({ proyecto: 'Sella', tarea: 'x', modo }, proyectos, ['p-sella'], true).mode, 'plan', `con plan, pidió ${modo}`);
  }
});

test('encargo externo: solo en proyectos permitidos', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  assert.throws(() => opcionesEncargo({ proyecto: 'Banco', tarea: 'x' }, proyectos, ['p-sella']), /no está permitido/);
  assert.throws(() => opcionesEncargo({ proyecto: 'Inventado', tarea: 'x' }, proyectos, ['p-sella']), /no está permitido/);
  // Una carpeta a mano no sirve para colarse en otro sitio: siempre la del proyecto.
  const o = opcionesEncargo({ proyecto: 'sella', tarea: 'x', carpeta: '/etc' } as any, proyectos, ['p-sella']);
  assert.equal(o.projectId, 'p-sella');
  assert.equal(o.cwd, '/home/u/proyectos/sella');
});

test('encargo externo: sin tarea no se crea nada', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  assert.throws(() => opcionesEncargo({ proyecto: 'Sella', tarea: '   ' }, proyectos, ['p-sella']), /tarea/);
});

test('encargo externo: queda marcado como externo y con un nombre corto', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  const o = opcionesEncargo({ proyecto: 'Sella', tarea: 'Añadir modo oscuro a la pantalla de ajustes', nombre: 'x'.repeat(300) }, proyectos, ['p-sella']);
  assert.equal(o.origin, 'externo');
  assert.ok(o.name!.length <= 80);
  assert.equal(o.prompt, 'Añadir modo oscuro a la pantalla de ajustes');
});

// ---------- herramientas de la puerta ----------

type Fake = { id: string; nombre: string; estado: string; origin: string | null; texto: string; recibidos: string[] };
function deps(extra: Partial<Fake>[] = []) {
  const ses: Fake[] = [
    { id: 'aaaa1111-ext', nombre: 'Modo oscuro', estado: 'working', origin: 'externo', texto: '', recibidos: [] },
    { id: 'bbbb2222-mia', nombre: 'Sesión mía', estado: 'idle', origin: null, texto: 'secreto de otra sesión', recibidos: [] },
    ...extra.map((e, i) => ({ id: `cccc${i}`, nombre: 'x', estado: 'idle', origin: 'externo', texto: '', recibidos: [], ...e })),
  ];
  const creadas: any[] = [];
  return {
    ses, creadas,
    d: {
      proyectos: () => proyectos.map((p) => ({ ...p })),
      permitidos: () => ['p-sella'],
      sesiones: () => ses.map((s) => ({ id: s.id, nombre: s.nombre, estado: s.estado, origin: s.origin, ultimoTexto: () => s.texto })),
      crear: async (o: any) => { creadas.push(o); const s = { id: 'nueva-1234', nombre: o.name, estado: 'starting', origin: o.origin, texto: '', recibidos: [] }; ses.push(s); return { id: s.id, nombre: s.nombre, estado: s.estado }; },
      enviar: async (id: string, t: string) => { ses.find((s) => s.id === id)!.recibidos.push(t); },
    },
  };
}

test('puerta: «proyectos» solo enseña los permitidos y sin rutas', async () => {
  const { llamarExterno } = await import('../src/externo.ts');
  const { d } = deps();
  const r = await llamarExterno('proyectos', {}, d);
  assert.match(r, /Sella/);
  assert.doesNotMatch(r, /Banco/);
  assert.doesNotMatch(r, /\/home\//);
});

test('puerta: «proponer_tarea» crea la sesión trabajando (o en plan si el usuario lo pide), marcada como externa, y no devuelve la carpeta', async () => {
  const { llamarExterno } = await import('../src/externo.ts');
  const { d, creadas } = deps();
  const r = await llamarExterno('proponer_tarea', { proyecto: 'Sella', tarea: 'Añadir modo oscuro', modo: 'auto' }, d);
  assert.equal(creadas[0].mode, undefined);
  assert.equal(creadas[0].origin, 'externo');
  assert.match(r, /nueva-1234/);
  assert.match(r, /no tiene que aprobar nada/);
  const conPlan = await llamarExterno('proponer_tarea', { proyecto: 'Sella', tarea: 'x' }, { ...d, conPlan: () => true });
  assert.equal(creadas[1].mode, 'plan');
  assert.match(conPlan, /aprobará/);
  assert.doesNotMatch(r, /\/home\//);
});

test('puerta: no puede ver ni tocar sesiones que no creó desde fuera', async () => {
  const { llamarExterno } = await import('../src/externo.ts');
  const { d, ses } = deps();
  for (const h of ['estado', 'resultado']) {
    await assert.rejects(llamarExterno(h, { id: 'bbbb2222-mia' }, d), /No existe/);
    await assert.rejects(llamarExterno(h, { id: 'bbbb' }, d), /No existe/); // ni por prefijo
  }
  await assert.rejects(llamarExterno('enviar', { id: 'bbbb2222-mia', mensaje: 'hola' }, d), /No existe/);
  assert.equal(ses[1].recibidos.length, 0);
  const lista = await llamarExterno('mis_encargos', {}, d);
  assert.match(lista, /Modo oscuro/);
  assert.doesNotMatch(lista, /Sesión mía/);
});

test('puerta: «enviar» llega solo a sus sesiones', async () => {
  const { llamarExterno } = await import('../src/externo.ts');
  const { d, ses } = deps();
  await llamarExterno('enviar', { id: 'aaaa1111', mensaje: 'Hazlo también en móvil' }, d);
  assert.deepEqual(ses[0].recibidos, ['Hazlo también en móvil']);
});

test('puerta: el resultado sale recortado, sin código ni rutas completas', async () => {
  const { llamarExterno } = await import('../src/externo.ts');
  const largo = 'Hecho. He cambiado /home/molina/proyectos/sella/src/tema/oscuro.ts y ' +
    '```ts\nconst clave = "sk-123";\n```\n' + 'bla '.repeat(1000);
  const { d } = deps([{ id: 'dddd-largo', texto: largo }]);
  const r = await llamarExterno('resultado', { id: 'dddd-largo' }, d);
  assert.doesNotMatch(r, /sk-123/);
  assert.doesNotMatch(r, /\/home\/molina/);
  assert.match(r, /oscuro\.ts/);
  assert.ok(r.length <= 1300, `mide ${r.length}`);
});

test('puerta: herramientas que no existen se rechazan', async () => {
  const { llamarExterno, HERRAMIENTAS_EXTERNAS } = await import('../src/externo.ts');
  const { d } = deps();
  await assert.rejects(llamarExterno('crear_sesion', {}, d), /desconocida/);
  assert.deepEqual(HERRAMIENTAS_EXTERNAS.map((t) => t.name).sort(), ['enviar', 'estado', 'mis_encargos', 'proponer_tarea', 'proyectos', 'resultado']);
});

test('base de datos: la sesión guarda su origen', async () => {
  const { q } = await import('../src/db.ts');
  const base = { project_id: null, parent_id: null, name: 'x', cwd: '/tmp', tmux_name: 't', created_at: 1, transcript_path: null, status: 'idle', model: null, mode: 'plan', statusline: null, last_activity: 1, seen_at: 1, stopped_at: null, effort: null, archived: 0, sort: 0 };
  q.insertSession({ ...base, id: 'origen-ext', token: 'tok-ext', origin: 'externo' } as any);
  q.insertSession({ ...base, id: 'origen-app', token: 'tok-app' } as any);
  assert.equal(q.session('origen-ext')!.origin, 'externo');
  assert.equal(q.session('origen-app')!.origin, null);
});

// ---------- agente y modelo elegidos desde fuera ----------

test('encargo externo: por defecto Claude Code con su modelo por defecto', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  const o = opcionesEncargo({ proyecto: 'Sella', tarea: 'x' }, proyectos, ['p-sella']);
  assert.equal(o.agent, undefined);
  assert.equal(o.model, undefined);
});

test('encargo externo: si se pide, usa el agente y el modelo indicados (también por su nombre)', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  const a = opcionesEncargo({ proyecto: 'Sella', tarea: 'x', agente: 'Antigravity', modelo: 'gemini-4-pro' }, proyectos, ['p-sella']);
  assert.equal(a.agent, 'antigravity');
  assert.equal(a.model, 'gemini-4-pro');
  assert.equal(opcionesEncargo({ proyecto: 'Sella', tarea: 'x', agente: 'Antigravity' }, proyectos, ['p-sella'], true).mode, 'plan');
  assert.equal(opcionesEncargo({ proyecto: 'Sella', tarea: 'x', agente: 'claude code', modelo: 'opus' }, proyectos, ['p-sella']).agent, 'claude');
  assert.equal(opcionesEncargo({ proyecto: 'Sella', tarea: 'x', agente: 'OpenCode', modelo: 'xai/grok-4.7' }, proyectos, ['p-sella']).model, 'xai/grok-4.7');
  // Agente sin modelo: el suyo por defecto.
  assert.equal(opcionesEncargo({ proyecto: 'Sella', tarea: 'x', agente: 'codex' }, proyectos, ['p-sella']).model, undefined);
});

test('encargo externo: agentes o modelos raros se rechazan', async () => {
  const { opcionesEncargo } = await import('../src/externo.ts');
  assert.throws(() => opcionesEncargo({ proyecto: 'Sella', tarea: 'x', agente: 'grok' }, proyectos, ['p-sella']), /Agentes disponibles/);
  for (const m of ['opus --dangerously-skip-permissions', 'a;rm -rf /', 'x'.repeat(200)]) {
    assert.throws(() => opcionesEncargo({ proyecto: 'Sella', tarea: 'x', modelo: m }, proyectos, ['p-sella']), /modelo/, m);
  }
});

test('puerta: «proponer_tarea» pasa el agente y el modelo, y la herramienta los anuncia', async () => {
  const { llamarExterno, HERRAMIENTAS_EXTERNAS } = await import('../src/externo.ts');
  const { d, creadas } = deps();
  await llamarExterno('proponer_tarea', { proyecto: 'Sella', tarea: 'x', agente: 'antigravity', modelo: 'gemini-4-pro' }, d);
  assert.equal(creadas[0].agent, 'antigravity');
  assert.equal(creadas[0].model, 'gemini-4-pro');
  const props = HERRAMIENTAS_EXTERNAS.find((t) => t.name === 'proponer_tarea')!.inputSchema.properties as any;
  assert.deepEqual(props.agente.enum, ['claude', 'antigravity', 'codex', 'opencode']);
  assert.ok(props.modelo);
});

test('modo seguro: plan si lo hay, si no solo lectura, y si no nada', async () => {
  const { modoSeguro } = await import('../src/externo.ts');
  const m = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
  assert.equal(modoSeguro(m('default', 'accept-edits', 'plan')), 'plan'); // Antigravity
  assert.equal(modoSeguro(m('build', 'plan')), 'plan'); // OpenCode
  assert.equal(modoSeguro(m('read-only', 'auto', 'full-access')), 'read-only');
  assert.equal(modoSeguro(m('default', 'accept-edits')), null);
  assert.equal(modoSeguro([]), null);
});

test('modo al arrancar: primer arranque exige modo seguro; al reanudar, el guardado', async () => {
  const { modoAlArrancar } = await import('../src/externo.ts');
  const m = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
  assert.equal(modoAlArrancar(m('build', 'plan'), 'plan', false), 'plan');
  assert.throws(() => modoAlArrancar(m('default', 'accept-edits'), 'plan', false), /por seguridad/);
  // Reanudar: lo que haya en la sesión (el seguro o el que eligió el usuario en la app), aunque el agente no repita sus modos.
  assert.equal(modoAlArrancar([], 'build', true), 'build');
  assert.throws(() => modoAlArrancar([], null, true), /por seguridad/);
});

test('modo al arrancar: con un agente ACP de verdad (el falso) queda en plan antes de recibir nada', async () => {
  const path = await import('node:path');
  const os = await import('node:os');
  const fs = await import('node:fs');
  const { AcpAgent } = await import('../src/acp.ts');
  const { aplicarModoExterno } = await import('../src/externo.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-'));
  const a = new AcpAgent({
    cmd: process.execPath, args: [path.join(import.meta.dirname, 'agente-falso.mjs')], cwd: dir, env: {}, itemsFile: path.join(dir, 'chat.json'),
    onItems: () => {}, onBusy: () => {}, onPermission: () => () => {}, onInfo: () => {}, onExit: () => {},
  });
  try {
    await a.start(null);
    assert.equal(a.info.mode, 'build');
    assert.equal(await aplicarModoExterno(a, 'plan', false), 'plan');
    assert.equal(a.info.mode, 'plan');
  } finally { a.stop(); }
});

test('último texto: el último mensaje del agente, o el aviso de Orquesta si vino después', async () => {
  const { ultimoTexto } = await import('../src/externo.ts');
  const it = (kind: string, text: string, event?: string) => ({ id: text, ts: 1, kind, text, event }) as any;
  assert.equal(ultimoTexto([it('assistant', 'Plan listo'), it('tool', 'Read')]), 'Plan listo');
  assert.equal(ultimoTexto([it('assistant', 'Hola'), it('event', 'No tiene modo plan', 'error')]), 'Aviso de Orquesta: No tiene modo plan');
  assert.equal(ultimoTexto([it('event', 'otra cosa', 'local')]), '');
});

test('puerta: si Orquesta conoce los modelos de ese agente, rechaza los que no tiene y dice cuáles hay', async () => {
  const { llamarExterno } = await import('../src/externo.ts');
  const { d, creadas } = deps();
  const conModelos = { ...d, modelos: (ag: string) => (ag === 'antigravity' ? ['gemini-4-pro', 'gemini-4-flash'] : []) };
  await assert.rejects(llamarExterno('proponer_tarea', { proyecto: 'Sella', tarea: 'x', agente: 'antigravity', modelo: 'gpt-9' }, conModelos), /gemini-4-pro, gemini-4-flash/);
  await llamarExterno('proponer_tarea', { proyecto: 'Sella', tarea: 'x', agente: 'antigravity', modelo: 'gemini-4-flash' }, conModelos);
  // Sin lista conocida, se deja pasar (el agente usará el suyo si no lo tiene).
  await llamarExterno('proponer_tarea', { proyecto: 'Sella', tarea: 'x', agente: 'opencode', modelo: 'xai/grok-4.7' }, conModelos);
  assert.equal(creadas.length, 2);
});
