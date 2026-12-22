import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const base = { nombre: 'Timbal', rol: 'Mantenimiento', proyectos: ['p1'] };

test('batutas: se guardan con escritura por defecto, forma y color válidos y orden', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  assert.equal(b.mode, 'acceptEdits');
  assert.ok(B.FORMAS.includes(b.forma));
  assert.ok(B.COLORES.includes(b.color));
  assert.deepEqual(B.batuta(b.id)!.proyectos, ['p1']);
  const c = B.guardarBatuta({ ...b, nombre: 'Timbal 2', forma: 'piano', color: 'menta', mode: 'default' });
  assert.equal(c.id, b.id);
  assert.equal(B.batuta(b.id)!.forma, 'piano');
  assert.equal(B.batuta(b.id)!.mode, 'default');
});

test('batutas: sin nombre o sin proyecto no se guardan; forma, color y permisos raros se corrigen', async () => {
  const B = await import('../src/batutas.ts');
  assert.throws(() => B.guardarBatuta({ ...base, nombre: '  ' }), /nombre/i);
  assert.throws(() => B.guardarBatuta({ ...base, proyectos: [] }), /proyecto/i);
  const b = B.guardarBatuta({ ...base, forma: 'tuba', color: 'fucsia', mode: 'bypassPermissions' });
  assert.equal(b.forma, 'timbal');
  assert.equal(b.color, 'ambar');
  assert.equal(b.mode, 'acceptEdits');
});

test('batutas: un encargo tuyo usa el modelo por defecto; una tarea programada, el suyo', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base, agent: 'claude', model: 'opus', effort: 'high', model_programado: 'sonnet', effort_programado: 'medium' });
  const tuyo = B.opcionesDeTrabajo(b, { encargo: 'Revisa los logs' });
  assert.equal(tuyo.model, 'opus');
  assert.equal(tuyo.effort, 'high');
  assert.equal(tuyo.batutaId, b.id);
  assert.equal(tuyo.projectId, 'p1');
  assert.equal(tuyo.mode, 'acceptEdits');
  const prog = B.opcionesDeTrabajo(b, { encargo: 'Ensayo', nombre: 'Ensayo', programada: true });
  assert.equal(prog.model, 'sonnet');
  assert.equal(prog.effort, 'medium');
  assert.match(prog.name!, /^Ensayo · /);
  // Sin modelo propio para las programadas, usa el de siempre.
  const c = B.guardarBatuta({ ...base, model: 'opus' });
  assert.equal(B.opcionesDeTrabajo(c, { encargo: 'x', programada: true }).model, 'opus');
});

test('batutas: las instrucciones llevan su identidad, sus proyectos, su cuaderno y la norma de privacidad', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base, instrucciones: 'Mantienes el n8n.' });
  B.apuntar(b.id, 'Buscar duplicado va por teléfono');
  B.guardarSkill(b.id, { nombre: 'revisar-n8n', descripcion: 'Revisar los flujos', contenido: 'x' });
  const t = B.instruccionesDeBatuta(b, [{ name: 'leads', path: '/home/x/leads' }]);
  assert.match(t, /revisar-n8n: Revisar los flujos/);
  assert.match(t, /Timbal/);
  assert.match(t, /Mantenimiento/);
  assert.match(t, /Mantienes el n8n\./);
  assert.match(t, /\/home\/x\/leads/);
  assert.match(t, /Buscar duplicado va por teléfono/);
  assert.match(t, /cuaderno_apuntar/);
  assert.match(t, /datos personales/i);
});

test('batutas: el cuaderno apunta, lista y olvida notas, recortadas y con tope', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  const n = B.apuntar(b.id, '  Primera nota  ');
  assert.equal(n.texto, 'Primera nota');
  assert.throws(() => B.apuntar(b.id, '   '), /vacía/i);
  assert.equal(B.apuntar(b.id, 'x'.repeat(2000)).texto.length, B.MAX_NOTA);
  assert.equal(B.notas(b.id).length, 2);
  B.olvidar(b.id, n.id);
  assert.equal(B.notas(b.id).length, 1);
  for (let i = 0; i < B.MAX_NOTAS + 5; i++) B.apuntar(b.id, `nota ${i}`);
  assert.equal(B.notas(b.id).length, B.MAX_NOTAS);
  assert.equal(B.notas(b.id).at(-1)!.texto, `nota ${B.MAX_NOTAS + 4}`);
});

test('batutas: skills propias en su carpeta, con nombre seguro', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  B.guardarSkill(b.id, { nombre: 'n8n-flujos', descripcion: 'Revisar flujos de n8n', contenido: 'Pasos…' });
  const f = path.join(B.carpetaBatuta(b.id), '.claude', 'skills', 'n8n-flujos', 'SKILL.md');
  assert.match(fs.readFileSync(f, 'utf8'), /^---\nname: n8n-flujos\ndescription: Revisar flujos de n8n\n---\n\nPasos…/);
  assert.deepEqual(B.skills(b.id), [{ nombre: 'n8n-flujos', descripcion: 'Revisar flujos de n8n', contenido: 'Pasos…' }]);
  assert.throws(() => B.guardarSkill(b.id, { nombre: '../fuera', descripcion: 'x', contenido: 'x' }), /nombre/i);
  assert.throws(() => B.guardarSkill(b.id, { nombre: 'Con Espacios', descripcion: 'x', contenido: 'x' }), /nombre/i);
  B.borrarSkill(b.id, 'n8n-flujos');
  assert.deepEqual(B.skills(b.id), []);
});

test('batutas: tareas programadas; tocan a su hora, una vez al día y sin recuperar las muy atrasadas', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  assert.throws(() => B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'x', days: '', time: '08:00' }), /día/i);
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'Comprueba todo', days: '1,2,3,4,5', time: '08:00' });
  assert.equal(B.tareas(b.id).length, 1);
  const lunes = (h: number, m = 0) => new Date(2035, 11, 3, h, m); // 3-12-2035 es lunes (en el futuro: la rutina ya existía)
  assert.equal(B.toca(t, lunes(7, 59)), false);
  assert.equal(B.toca(t, lunes(8, 0)), true);
  assert.equal(B.toca({ ...t, last_run: lunes(8, 0).getTime() }, lunes(9)), false);
  assert.equal(B.toca(t, lunes(11)), false, 'con más de 2 horas de retraso (servidor apagado) ya no se recupera');
  assert.equal(B.toca(t, new Date(2035, 11, 2, 9)), false); // domingo
  assert.equal(B.toca({ ...t, enabled: 0 }, lunes(8)), false);
  // Cambiada de las 8 a las 9 después de hacerse: a las 9 le toca otra vez.
  assert.equal(B.toca({ ...t, time: '09:00', last_run: lunes(8, 0).getTime() }, lunes(9)), true);
});

test('rutinas: creada, cambiada de hora o reactivada pasada su hora, espera a la próxima vez', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  const lunes = (h: number, m = 0) => new Date(2035, 11, 3, h, m);
  const t = { ...B.guardarTarea({ batuta_id: b.id, nombre: 'Instagram', encargo: 'x', days: '0,1,2,3,4,5,6', time: '11:00' }), desde: lunes(11, 30).getTime() };
  assert.equal(B.toca(t, lunes(11, 31)), false, 'se creó después de las 11:00: hoy no');
  assert.equal(B.toca(t, new Date(2035, 11, 4, 11, 0)), true, 'mañana sí');
  // Cambiar el encargo no mueve el «desde»; cambiar la hora o reactivarla, sí.
  const f = B.guardarTarea({ batuta_id: b.id, nombre: 'Otra', encargo: 'x', days: '1', time: '11:00' });
  const antes = f.desde!;
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(B.guardarTarea({ ...f, encargo: 'y' }).desde, antes);
  assert.ok(B.guardarTarea({ ...f, time: '12:00' }).desde! > antes);
  const pausada = B.guardarTarea({ ...f, enabled: 0 });
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(B.guardarTarea({ ...pausada, enabled: 1 }).desde! > pausada.desde!);
});

test('rutinas: proxima dice cuándo toca, saltando la de hoy si ya pasó', async () => {
  const B = await import('../src/batutas.ts');
  const t = (o: object) => ({ days: '1,3,5', time: '09:00', enabled: 1, ...o });
  const lunes = (h: number) => new Date(2035, 11, 3, h);
  assert.equal(B.proxima(t({}), lunes(8))!.getTime(), lunes(9).getTime());
  assert.equal(B.proxima(t({}), lunes(10))!.getTime(), new Date(2035, 11, 5, 9).getTime());
  assert.equal(B.proxima(t({ enabled: 0 }), lunes(8)), null);
});

test('batutas: borrar una batuta quita su cuaderno, sus tareas y su carpeta', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  B.apuntar(b.id, 'algo');
  B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'x', days: '1', time: '08:00' });
  B.guardarSkill(b.id, { nombre: 'una', descripcion: 'd', contenido: 'c' });
  B.borrarBatuta(b.id);
  assert.equal(B.batuta(b.id), undefined);
  assert.equal(B.notas(b.id).length, 0);
  assert.equal(B.tareas(b.id).length, 0);
  assert.ok(!fs.existsSync(B.carpetaBatuta(b.id)));
});

test('instrucciones: una sesión de batuta añade su papel a las convenciones', async () => {
  const { componerInstrucciones } = await import('../src/instrucciones.ts');
  const t = componerInstrucciones({ role: null, padre: null, rama: null, batuta: 'ERES TIMBAL' }, { convenciones: 'C', reparto: 'R', directora: 'D' });
  assert.ok(t.includes('C'));
  assert.ok(t.includes('ERES TIMBAL'));
});

test('batutas: el programador lanza la tarea que toca con el modelo de las programadas y la marca hecha', async () => {
  const B = await import('../src/batutas.ts');
  const { tickBatutas } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Campana', model: 'opus', model_programado: 'haiku' });
  const t = B.guardarTarea({ batuta_id: b.id, nombre: 'Ensayo', encargo: 'Comprueba', days: '1', time: '08:00' });
  const tarde = B.guardarTarea({ batuta_id: b.id, nombre: 'Copia', encargo: 'Copia', days: '1', time: '03:00' });
  const lanzadas: any[] = [];
  const lunes8 = new Date(2035, 11, 3, 8, 1);
  await tickBatutas(lunes8, async (o) => { lanzadas.push(o); return { id: 'ses-1' }; });
  const mias = lanzadas.filter((o) => o.batutaId === b.id);
  assert.equal(mias.length, 1);
  assert.equal(mias[0].model, 'haiku');
  assert.ok(mias[0].prompt.startsWith('Comprueba'));
  assert.match(mias[0].prompt, /Estado: OK/);
  assert.equal(mias[0].rutina, t.id);
  const hecha = B.tareas(b.id).find((x) => x.id === t.id)!;
  assert.equal(hecha.last_session, 'ses-1');
  // La de las 03:00 iba con más de 2 horas de retraso: ni se lanza ni figura como hecha.
  assert.equal(B.tareas(b.id).find((x) => x.id === tarde.id)!.last_run, null);
  lanzadas.length = 0;
  await tickBatutas(new Date(2035, 11, 3, 8, 2), async (o) => { lanzadas.push(o); return { id: 'ses-2' }; });
  assert.equal(lanzadas.filter((o) => o.batutaId === b.id).length, 0);
});

test('rutinas: si no se puede lanzar, se avisa al usuario', async () => {
  const B = await import('../src/batutas.ts');
  const { tickBatutas } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Gong' });
  B.guardarTarea({ batuta_id: b.id, nombre: 'Rota', encargo: 'x', days: '4', time: '08:00' });
  const fallos: string[] = [];
  await tickBatutas(new Date(2035, 11, 6, 8, 0), async () => { throw new Error('No hay proyecto'); }, (bt, t, e) => { if (bt.id === b.id) fallos.push(`${bt.nombre}/${t.nombre}: ${e}`); });
  assert.deepEqual(fallos, ['Gong/Rota: No hay proyecto']);
});

test('batutas: si cambia código, lo hace en su propia rama y carpeta, con pull request y sin fusionar sin validación', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Corchea' });
  const t = B.instruccionesDeBatuta(b, [{ name: 'leads', path: '/home/x/leads' }]);
  assert.match(t, /git -C \/home\/x\/leads worktree add /);
  assert.match(t, /-b batuta\/corchea\//);
  assert.match(t, /gh pr create/);
  assert.match(t, /--label/, "la PR de la batuta lleva la etiqueta de versión");
  assert.match(t, /no la fusiones/i);
  assert.match(t, /cuaderno_apuntar/);
});

test('batutas: sus trabajos reciben los secretos generales y los de sus proyectos; manda el principal', async () => {
  const B = await import('../src/batutas.ts');
  const V = await import('../src/boveda.ts');
  const ids = [
    V.guardar({ nombre: 'N8N_TOKEN', valor: 'global', proyecto: null }).id,
    V.guardar({ nombre: 'N8N_TOKEN', valor: 'del-secundario', proyecto: 'sec' }).id,
    V.guardar({ nombre: 'N8N_TOKEN', valor: 'del-principal', proyecto: 'pri' }).id,
    V.guardar({ nombre: 'CRM_KEY', valor: 'crm', proyecto: 'sec' }).id,
    V.guardar({ nombre: 'AJENO', valor: 'x', proyecto: 'otro' }).id,
  ];
  const b = B.guardarBatuta({ nombre: 'Llaves', proyectos: ['pri', 'sec'] });
  const env = B.entornoDeBatuta(b);
  assert.equal(env.N8N_TOKEN, 'del-principal');
  assert.equal(env.CRM_KEY, 'crm');
  assert.equal(env.AJENO, undefined);
  for (const id of ids) V.borrar(id);
});

test('batutas: se colocan en la lista (orden, grupo y fijada) sin tocar el resto', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Colocar', instrucciones: 'no cambiar' });
  B.colocar(b.id, { sort: 5, grupo: '  Clientes  ', fijada: true });
  let g = B.batuta(b.id)!;
  assert.equal(g.sort, 5); assert.equal(g.grupo, 'Clientes'); assert.equal(g.fijada, 1); assert.equal(g.instrucciones, 'no cambiar');
  B.colocar(b.id, { grupo: '', fijada: false });
  g = B.batuta(b.id)!;
  assert.equal(g.grupo, null); assert.equal(g.fijada, 0); assert.equal(g.sort, 5);
  // Guardar los ajustes no la saca de su sitio.
  B.guardarBatuta({ ...g, nombre: 'Colocada' });
  assert.equal(B.batuta(b.id)!.sort, 5);
});

test('batutas: el chat se abre una vez y se reutiliza; si ya no existe, se abre otro', async () => {
  const B = await import('../src/batutas.ts');
  const { chatDe } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Charla', model: 'opus', model_programado: 'haiku' });
  const creadas: any[] = [];
  const vivas = new Set<string>();
  const deps = { crear: async (o: any) => { const id = `chat-${creadas.length}`; creadas.push(o); vivas.add(id); return { id }; }, existe: (id: string) => vivas.has(id) };
  const a = await chatDe(b.id, deps);
  assert.equal(a, 'chat-0');
  assert.equal(creadas[0].model, 'opus');
  assert.equal(creadas[0].name, 'Charla');
  assert.equal(creadas[0].prompt, undefined);
  assert.equal(creadas[0].rutina, undefined);
  assert.equal(B.batuta(b.id)!.chat_id, 'chat-0');
  assert.equal(await chatDe(b.id, deps), 'chat-0');
  vivas.clear();
  assert.equal(await chatDe(b.id, deps), 'chat-1');
});

test('batutas: las rutinas se marcan con su tarea', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base });
  const o = B.opcionesDeTrabajo(b, { encargo: 'x', nombre: 'Ensayo', programada: true, rutina: 't123' });
  assert.equal(o.rutina, 't123');
});

test('batutas: en su chat, lo que exige cambiar código lo delega en sesiones hijas; las rutinas lo siguen haciendo ellas', async () => {
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Delega' });
  const proyectos = [{ name: 'leads', path: '/home/x/leads' }, { name: 'web', path: '/home/x/web' }];
  const chat = B.instruccionesDeBatuta(b, proyectos, { chat: true });
  assert.match(chat, /crear_sesion/);
  assert.match(chat, /no lo hagas tú/i);
  assert.match(chat, /rama_propia/);
  assert.match(chat, /carpeta/);
  assert.match(chat, /\/home\/x\/web/, 'sabe en qué carpetas puede lanzarlas');
  assert.match(chat, /\[Orquesta\]/, 'sabe que le llega un aviso cuando una hija termina o la necesita');
  assert.match(chat, /pull request/i, 'cuenta al usuario la PR si la hay');
  assert.match(chat, /conversación|consultas/i, 'lo que no toca código lo sigue haciendo ella');
  assert.doesNotMatch(chat, /worktree add/, 'el chat no se hace su propia rama: delega');
  const rutina = B.instruccionesDeBatuta(b, proyectos);
  assert.match(rutina, /worktree add/);
  assert.doesNotMatch(rutina, /no lo hagas tú/i);
});

test('batutas: sus hijas solo van a carpetas de sus proyectos y quedan en el proyecto que contiene la carpeta', async () => {
  const B = await import('../src/batutas.ts');
  const ps = [{ id: 'p1', name: 'leads', path: '/home/x/leads' }, { id: 'p2', name: 'web', path: '/home/x/web' }, { id: 'p3', name: 'web-admin', path: '/home/x/web/admin' }];
  assert.equal(B.proyectoDeHija('/home/x/leads', ps).id, 'p1');
  assert.equal(B.proyectoDeHija('/home/x/web/src', ps).id, 'p2');
  assert.equal(B.proyectoDeHija('/home/x/web/admin/x', ps).id, 'p3', 'gana el proyecto más concreto');
  assert.throws(() => B.proyectoDeHija('/home/x/otro', ps), /tus proyectos/);
  assert.throws(() => B.proyectoDeHija('/home/x/webs', ps), /tus proyectos/, 'no vale una carpeta que solo empieza igual');
});

test('batutas: se distingue su chat de sus rutinas y de las hijas que lanza', async () => {
  const B = await import('../src/batutas.ts');
  assert.equal(B.esChatDeBatuta({ batuta_id: 'b1', batuta_rutina: null, parent_id: null }), true);
  assert.equal(B.esChatDeBatuta({ batuta_id: 'b1', batuta_rutina: 't1', parent_id: null }), false);
  assert.equal(B.esChatDeBatuta({ batuta_id: null, batuta_rutina: null, parent_id: 'chat' }), false);
  assert.equal(B.esChatDeBatuta({ batuta_id: null, batuta_rutina: null, parent_id: null }), false);
});

test('diasDe: entiende días en español, abreviados, números y atajos', async () => {
  const B = await import('../src/batutas.ts');
  assert.equal(B.diasDe(['lunes', 'Miércoles', 'vie']), '1,3,5');
  assert.equal(B.diasDe('lunes, miércoles y viernes'), '1,3,5');
  assert.equal(B.diasDe('L,X,V'), '1,3,5');
  assert.equal(B.diasDe([0, 6]), '0,6');
  assert.equal(B.diasDe('laborables'), '1,2,3,4,5');
  assert.equal(B.diasDe('todos los días'), '0,1,2,3,4,5,6');
  assert.equal(B.diasDe('fin de semana'), '0,6');
  assert.equal(B.diasDe('domingo'), '0');
  assert.equal(B.diasDe('nunca'), '');
});

test('batutas: su chat se sabe desfasado si cambian sus herramientas o instrucciones, no por cada nota del cuaderno', async () => {
  const S = await import('../src/sessions.ts');
  const B = await import('../src/batutas.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Huella' });
  const row: any = {
    id: 'huella-chat', project_id: null, parent_id: null, name: 'Huella', cwd: '/tmp', token: 't-huella', tmux_name: 'x', created_at: 1,
    transcript_path: null, status: 'idle', model: null, mode: null, statusline: null, last_activity: 1, seen_at: 1, stopped_at: null,
    effort: null, archived: 0, sort: 0, batuta_id: b.id,
  };
  const s = new S.Session(row);
  assert.equal(S.desfasada(s), true, 'arrancado antes de que existiera la huella: desfasado');
  S.apuntarHuella(s);
  assert.equal(S.desfasada(s), false);
  B.apuntar(b.id, 'Una nota nueva');
  assert.equal(S.desfasada(s), false, 'las notas las lee con cuaderno_leer: no hace falta relanzar');
  B.guardarSkill(b.id, { nombre: 'nueva', descripcion: 'Una skill nueva', contenido: 'x' });
  assert.equal(S.desfasada(s), true, 'una skill nueva sí: así la carga');
  S.apuntarHuella(s);
  B.guardarBatuta({ ...b, instrucciones: 'Otras instrucciones' });
  assert.equal(S.desfasada(s), true);
  const normal = new S.Session({ ...row, id: 'huella-normal', token: 't-huella-n', batuta_id: null });
  assert.equal(S.desfasada(normal), false, 'solo se relanzan solas las batutas');
});

test('batutas: cambiar sus permisos llega a su chat, sus rutinas y sus hijas; en plan se quedan como están', async () => {
  const { db } = await import('../src/db.ts');
  const B = await import('../src/batutas.ts');
  const S = await import('../src/sessions.ts');
  const { cambiarPermisos } = await import('../src/batutas-trabajo.ts');
  const b = B.guardarBatuta({ ...base, nombre: 'Permisos', mode: 'acceptEdits' });
  const mk = (id: string, o: any) => { const s = new S.Session({ id, name: id, cwd: '/', status: 'ended', mode: 'acceptEdits', agent: null, parent_id: null, batuta_id: null, batuta_rutina: null, ...o } as any); S.sessions.set(id, s); return s; };
  const chat = mk('pm-chat', { batuta_id: b.id }), rutina = mk('pm-rutina', { batuta_id: b.id, batuta_rutina: 't' });
  const hija = mk('pm-hija', { parent_id: 'pm-chat' }), plan = mk('pm-plan', { parent_id: 'pm-chat', mode: 'plan' }), ajena = mk('pm-ajena', {});
  // Viva y con un permiso en pantalla: no se le mandan teclas ahora (elegirían una opción del diálogo), se deja apuntado.
  const viva = mk('pm-viva', { batuta_id: b.id, batuta_rutina: 't', status: 'needs_you' });
  viva.alive = true; viva.pending.set('r', { view: { reqId: 'r' }, payload: {} });
  try {
    assert.equal(cambiarPermisos(b.id, 'auto').mode, 'auto');
    assert.equal(B.batuta(b.id)!.mode, 'auto', 'las próximas rutinas ya nacen así');
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([chat, rutina, hija, plan, ajena].map((s) => s.row.mode), ['auto', 'auto', 'auto', 'plan', 'acceptEdits']);
    assert.equal(viva.row.mode, 'acceptEdits');
    assert.equal(viva.modoLuego, 'auto');
    assert.throws(() => cambiarPermisos(b.id, 'bypassPermissions'), /permisos/i);
    assert.throws(() => cambiarPermisos('nadie', 'auto'), /ya no existe/);
  } finally { for (const id of [...S.sessions.keys()]) if (id.startsWith('pm-')) S.sessions.delete(id); void db; }
});
