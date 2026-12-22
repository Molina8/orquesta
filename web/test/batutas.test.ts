import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoBatuta, ordenTrabajos } from '../src/batutas-util.ts';
import { munecoSvg } from '../src/munecos.ts';
import type { Session } from '../src/store.ts';

const ses = (o: Partial<Session>): Session => ({
  id: 'x', projectId: null, parentId: null, name: 'n', cwd: '/', status: 'idle', alive: true, createdAt: 0, lastActivity: 1, seenAt: 5,
  stoppedAt: null, mode: null, model: null, bgTasks: 0, sort: 0, statusline: {}, pending: [], batutaId: 'b1', ...o,
} as Session);

test('estadoBatuta: sin trabajos, en reposo', () => {
  assert.deepEqual(estadoBatuta([], {}), { estado: 'reposo', aviso: 0 });
});

test('estadoBatuta: lo que te necesita manda, con cuántos', () => {
  const r = estadoBatuta([ses({ id: 'a', status: 'needs_you' }), ses({ id: 'b', status: 'working' }), ses({ id: 'c', status: 'needs_you' })], {});
  assert.deepEqual(r, { estado: 'necesita', aviso: 2 });
});

test('estadoBatuta: trabajando, luego falló, luego listo por revisar', () => {
  assert.equal(estadoBatuta([ses({ status: 'working' })], {}).estado, 'trabaja');
  assert.equal(estadoBatuta([ses({ status: 'queued' })], {}).estado, 'trabaja');
  const fallo = ses({ id: 'f', lastActivity: 9 });
  assert.equal(estadoBatuta([fallo, ses({ id: 'v', lastActivity: 2 })], { f: [{ id: '1', ts: 1, kind: 'event', event: 'error', text: 'x' }] as any }).estado, 'falla');
  assert.equal(estadoBatuta([ses({ stoppedAt: 10, seenAt: 5 })], {}).estado, 'listo');
  assert.equal(estadoBatuta([ses({ stoppedAt: 4, seenAt: 5 })], {}).estado, 'reposo');
});

test('ordenTrabajos: los de la batuta, lo último primero', () => {
  const l = ordenTrabajos([ses({ id: 'a', lastActivity: 1 }), ses({ id: 'z', batutaId: null }), ses({ id: 'b', lastActivity: 3 })], 'b1');
  assert.deepEqual(l.map((s) => s.id), ['b', 'a']);
});

test('munecoSvg: cada estado tiene su pose y el globo solo sale si te necesita', () => {
  const n = munecoSvg({ forma: 'campana', color: 'azul', estado: 'necesita', s: 40, aviso: 3 });
  assert.match(n, /class="mu necesita"/);
  assert.match(n, /--s:40px/);
  assert.match(n, /mu-aviso">3</);
  assert.doesNotMatch(munecoSvg({ forma: 'campana', color: 'azul', estado: 'trabaja', aviso: 3 }), /mu-aviso/);
  assert.match(munecoSvg({ forma: 'piano', color: 'menta', estado: 'trabaja' }), /class="notas"/);
  // Forma o color desconocidos no rompen: usan los de por defecto.
  assert.match(munecoSvg({ forma: 'tuba' as any, color: 'fucsia' as any, estado: 'reposo' }), /<svg/);
  // Ids únicos para que dos muñecos en la misma página no compartan degradado.
  const a = munecoSvg({ forma: 'timbal', color: 'ambar', estado: 'reposo' }), b = munecoSvg({ forma: 'timbal', color: 'ambar', estado: 'reposo' });
  assert.notEqual(a.match(/id="(mu\w+)g"/)![1], b.match(/id="(mu\w+)g"/)![1]);
});

import { seccionesLista, ordenEntre } from '../src/batutas-util.ts';

test('seccionesLista: fijadas arriba, luego sin grupo y los grupos por nombre; cada una en su orden', () => {
  const b = (nombre: string, sort: number, o: { grupo?: string | null; fijada?: number } = {}) => ({ id: nombre, nombre, sort, grupo: o.grupo ?? null, fijada: o.fijada ?? 0 });
  const s = seccionesLista([b('c', 3), b('a', 1), b('f', 9, { fijada: 1, grupo: 'Clientes' }), b('x', 2, { grupo: 'Servidores' }), b('y', 1, { grupo: 'Clientes' }), b('z', 0, { fijada: 1 })]);
  assert.deepEqual(s.fijadas.map((x) => x.id), ['z', 'f']);
  assert.deepEqual(s.sueltas.map((x) => x.id), ['a', 'c']);
  assert.deepEqual(s.grupos.map((g) => [g.nombre, g.batutas.map((x) => x.id)]), [['Clientes', ['y']], ['Servidores', ['x']]]);
});

test('ordenEntre: un número entre los vecinos, o más allá si es el primero o el último', () => {
  assert.equal(ordenEntre(10, 20), 15);
  assert.equal(ordenEntre(undefined, 20), 19);
  assert.equal(ordenEntre(10, undefined), 11);
  assert.ok(ordenEntre(undefined, undefined) > 0);
});

import { hijasEnMarcha, trabajosDeBatuta } from '../src/batutas-util.ts';

test('hijasEnMarcha: las hijas del chat que siguen en marcha o tienen algo para ti, lo urgente primero', () => {
  const h = (id: string, o: Partial<Session>) => ses({ id, parentId: 'chat', batutaId: null, ...o });
  const l = hijasEnMarcha([
    h('trabaja', { status: 'working', lastActivity: 9 }),
    h('reposo', { status: 'idle', stoppedAt: 2, seenAt: 5 }),
    h('cerrada', { status: 'ended' }),
    h('necesita', { status: 'needs_you', lastActivity: 1 }),
    h('lista', { status: 'idle', stoppedAt: 10, seenAt: 5 }),
    h('cola', { status: 'queued' }),
    ses({ id: 'ajena', parentId: 'otro', status: 'working' }),
    h('fallo-visto', { lastActivity: 3, seenAt: 5 }),
    h('fallo', { lastActivity: 8, seenAt: 5 }),
  ], 'chat', { 'fallo-visto': [{ id: '1', ts: 1, kind: 'event', event: 'error', text: 'x' }], fallo: [{ id: '1', ts: 1, kind: 'event', event: 'error', text: 'x' }] } as any);
  assert.deepEqual(l.map((x) => [x.s.id, x.ind]), [['necesita', 'needs'], ['fallo', 'fail'], ['trabaja', 'working'], ['cola', 'queued'], ['lista', 'done']]);
});

test('trabajosDeBatuta: el muñeco cuenta también lo que hacen las hijas que lanzó desde su chat', () => {
  const chat = ses({ id: 'chat', status: 'idle' });
  const hija = ses({ id: 'h', parentId: 'chat', batutaId: null, status: 'needs_you' });
  const t = trabajosDeBatuta([chat, hija, ses({ id: 'z', batutaId: null, parentId: null, status: 'needs_you' })], 'b1');
  assert.deepEqual(t.map((s) => s.id).sort(), ['chat', 'h']);
  assert.equal(estadoBatuta(t, {}).estado, 'necesita');
});

import { abrirAlLado, autoAbrirEncargos, encargosBatuta, panelPara } from '../src/batutas-util.ts';

test('encargosBatuta: por estado, como la pestaña Estado; las terminadas, en gris un día y luego fuera', () => {
  const ahora = 100 * 3600e3;
  const h = (id: string, o: Partial<Session>) => ses({ id, parentId: 'chat', batutaId: null, lastActivity: ahora - 60e3, ...o });
  const g = encargosBatuta([
    h('trabaja', { status: 'working' }),
    h('necesita', { status: 'needs_you' }),
    h('lista', { status: 'idle', stoppedAt: ahora - 10, seenAt: ahora - 100 }),
    h('cerrada-hoy', { status: 'ended', lastActivity: ahora - 3 * 3600e3 }),
    h('vista-hoy', { status: 'idle', stoppedAt: ahora - 200, seenAt: ahora - 100 }),
    h('cerrada-vieja', { status: 'ended', lastActivity: ahora - 25 * 3600e3 }),
    ses({ id: 'ajena', parentId: 'otro', status: 'working' }),
  ], 'chat', {}, ahora);
  assert.deepEqual(g.map((x) => [x.titulo, x.hijas.map((y) => y.s.id)]), [
    ['Te necesita', ['necesita']], ['Trabajando', ['trabaja']], ['Por revisar', ['lista']], ['Terminadas', ['vista-hoy', 'cerrada-hoy']],
  ]);
});

test('autoAbrirEncargos: solo la primera vez que hay hijas, y nunca en el móvil', () => {
  assert.equal(autoAbrirEncargos({ hijas: 1, decidido: false, movil: false }), true);
  assert.equal(autoAbrirEncargos({ hijas: 0, decidido: false, movil: false }), false);
  assert.equal(autoAbrirEncargos({ hijas: 2, decidido: true, movil: false }), false, 'después recuerda lo que eligió');
  assert.equal(autoAbrirEncargos({ hijas: 2, decidido: false, movil: true }), false);
});

test('abrirAlLado: la hija entra en la vista dividida junto al chat, sin repetirse y como mucho tres', () => {
  assert.deepEqual(abrirAlLado([], 'h1'), ['h1']);
  assert.deepEqual(abrirAlLado(['h1'], 'h1'), ['h1']);
  assert.deepEqual(abrirAlLado(['a', 'b', 'c'], 'h1'), ['b', 'c', 'h1']);
});

test('panelPara: el panel de encargos solo existe en el chat de una batuta', () => {
  assert.equal(panelPara('encargos', ses({ batutaId: 'b1' })), 'encargos');
  assert.equal(panelPara('encargos', ses({ batutaId: 'b1', rutina: 't1' })), null);
  assert.equal(panelPara('encargos', ses({ batutaId: null })), null);
  assert.equal(panelPara('cambios', ses({ batutaId: null })), 'cambios');
  assert.equal(panelPara(null, ses({})), null);
});

test('proximaRutina: la próxima vez que toca, con texto corto', async () => {
  const { proximaRutina } = await import('../src/batutas-util.ts');
  const mie10 = new Date(2026, 11, 9, 10, 0); // miércoles 9-dic-2026, 10:00
  const t = (o: any) => ({ days: '1,3,5', time: '09:00', enabled: 1, last_run: null, ...o });
  assert.equal(proximaRutina(t({}), mie10)?.texto, 'vie 09:00');
  assert.equal(proximaRutina(t({ time: '11:30' }), mie10)?.texto, 'hoy 11:30');
  assert.equal(proximaRutina(t({ days: '4' }), mie10)?.texto, 'mañana 09:00');
  // Se hizo a las 8 y luego se cambió a las 11:30: hoy le toca otra vez.
  assert.equal(proximaRutina(t({ time: '11:30', last_run: new Date(2026, 11, 9, 8).getTime() }), mie10)?.texto, 'hoy 11:30');
  assert.equal(proximaRutina(t({ days: '3' }), mie10)?.texto, 'mié 09:00');
  assert.equal(proximaRutina(t({ enabled: 0 }), mie10), null);
});

test('diasCortos: días de una rutina en corto', async () => {
  const { diasCortos } = await import('../src/batutas-util.ts');
  assert.equal(diasCortos('1,3,5'), 'lun, mié, vie');
  assert.equal(diasCortos('1,2,3,4,5'), 'laborables');
  assert.equal(diasCortos('0,1,2,3,4,5,6'), 'cada día');
  assert.equal(diasCortos('0,6'), 'fin de semana');
  assert.equal(diasCortos('0,1'), 'lun, dom');
});

test('rutinasProgramadas: las de todas las batutas, por próxima vez y las pausadas al final', async () => {
  const { rutinasProgramadas } = await import('../src/batutas-util.ts');
  const t = (id: string, o: object) => ({ id, days: '1,3,5', time: '09:00', enabled: 1, last_run: null, ...o });
  const bs = [{ id: 'a', tareas: [t('vie', {}), t('pausada', { enabled: 0 })] }, { id: 'b', tareas: [t('hoy', { time: '11:30' })] }, { id: 'c', tareas: [] }];
  assert.deepEqual(rutinasProgramadas(bs, new Date(2026, 11, 9, 10)).map((x) => [x.b.id, x.t.id]), [['b', 'hoy'], ['a', 'vie'], ['a', 'pausada']]);
});

test('puntoBatuta: el mismo circulito que las sesiones, con lo más urgente de su chat, sus encargos y sus rutinas', async () => {
  const { puntoBatuta } = await import('../src/batutas-util.ts');
  const error = { f: [{ id: '1', ts: 1, kind: 'event', event: 'error', text: 'x' }] } as any;
  assert.equal(puntoBatuta([], {}), null);
  assert.equal(puntoBatuta([ses({ stoppedAt: 4, seenAt: 5 })], {}), null, 'en reposo y visto: sin punto');
  assert.equal(puntoBatuta([ses({ status: 'working' }), ses({ status: 'needs_you' })], {}), 'pregunta');
  assert.equal(puntoBatuta([ses({ status: 'starting' }), ses({ stoppedAt: 10, seenAt: 5 })], {}), 'trabaja');
  assert.equal(puntoBatuta([ses({ status: 'queued' })], {}), 'cola', 'en pausa no es trabajando');
  assert.equal(puntoBatuta([ses({ stoppedAt: 10, seenAt: 5 })], {}), 'listo');
  assert.equal(puntoBatuta([ses({ id: 'f' })], error), 'falla');
});

test('atencionBatuta: todo lo que espera en sus rutinas e hijas, lo más antiguo primero y sin lo del propio chat', async () => {
  const { atencionBatuta } = await import('../src/batutas-util.ts');
  const p = (reqId: string, at: number) => ({ reqId, kind: 'permission', tool: 'Bash', input: {}, suggestions: [], at }) as any;
  const l = atencionBatuta([
    ses({ id: 'chat', pending: [p('propio', 1)] }),
    ses({ id: 'rutina', rutina: 't1', status: 'needs_you', pending: [p('r2', 20), p('r3', 30)] }),
    ses({ id: 'hija', batutaId: null, parentId: 'chat', status: 'needs_you', pending: [p('h1', 10)] }),
    ses({ id: 'terminal', rutina: 't2', status: 'needs_you', lastActivity: 25 }),
    ses({ id: 'cerrada', rutina: 't2', status: 'ended' }),
    ses({ id: 'ajena', batutaId: 'b2', status: 'needs_you', pending: [p('x', 5)] }),
  ], 'b1', 'chat');
  assert.deepEqual(l.map((x) => [x.s.id, x.p?.reqId ?? null]), [['hija', 'h1'], ['rutina', 'r2'], ['terminal', null], ['rutina', 'r3']]);
});

test('rutinasSuperadas: las que esperan pero ya tienen una vez más reciente de la misma rutina', async () => {
  const { rutinasSuperadas } = await import('../src/batutas-util.ts');
  const r = (id: string, createdAt: number, o: Partial<Session> = {}) => ses({ id, rutina: 't1', status: 'needs_you', createdAt, ...o });
  const l = rutinasSuperadas([r('lun', 1), r('mar', 2, { status: 'idle' }), r('mie', 3), r('blog', 1, { rutina: 't2' }), r('otra', 1, { batutaId: 'b2' })], 'b1');
  assert.deepEqual(l.map((s) => s.id), ['lun']);
});

test('rutaDeVuelta: de una rutina o una hija se vuelve al chat de su batuta, no a la lista', async () => {
  const { rutaDeVuelta } = await import('../src/batutas-util.ts');
  const chat = ses({ id: 'chat' }), rutina = ses({ id: 'r', rutina: 't1' }), hija = ses({ id: 'h', batutaId: null, parentId: 'chat' });
  const nieta = ses({ id: 'n', batutaId: null, parentId: 'r' }), suelta = ses({ id: 's', batutaId: null });
  const todas = [rutina, chat, hija, nieta, suelta];
  assert.equal(rutaDeVuelta(chat, todas), '');
  assert.equal(rutaDeVuelta(rutina, todas), 's/chat');
  assert.equal(rutaDeVuelta(hija, todas), 's/chat');
  assert.equal(rutaDeVuelta(nieta, todas), 's/r');
  assert.equal(rutaDeVuelta(suelta, todas), '');
  assert.equal(rutaDeVuelta(rutina, todas, '#/rutinas'), 'rutinas', 'si venías de Rutinas, vuelves allí');
  assert.equal(rutaDeVuelta(rutina, todas, '#/b/b1'), 'b/b1');
  assert.equal(rutaDeVuelta(rutina, [rutina]), '', 'sin chat todavía');
});

test('lineaEspera: con una cosa dice cuál; con varias, cuántas', async () => {
  const { lineaEspera } = await import('../src/batutas-util.ts');
  const e = (t: string | null) => ({ titular: t });
  assert.equal(lineaEspera([]), '');
  assert.equal(lineaEspera([e('Abrir la pull request')]), 'Te espera: abrir la pull request');
  assert.equal(lineaEspera([e(null)]), 'Te espera en su terminal');
  assert.equal(lineaEspera([e('URL de la tienda'), e('b')]), '2 cosas te esperan');
  assert.equal(lineaEspera([e('URL de la tienda')]), 'Te espera: URL de la tienda', 'las siglas no se tocan');
});

test('puedeIrEnAuto: se ofrece donde pregunta por todo, no en plan, en Auto ni en encargos de fuera', async () => {
  const { puedeIrEnAuto } = await import('../src/util.ts');
  assert.deepEqual([null, 'manual', 'default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'].map((mode) => puedeIrEnAuto({ mode })), [true, true, true, true, false, false, false]);
  assert.equal(puedeIrEnAuto({ mode: 'acceptEdits', origin: 'externo' }), false);
});
